import { jsonObject } from "../ledger/trendyol-json";
import {
  OrderTransitionError, orderTransitionBinding as binding, orderTransitionCaptureRef, orderTransitionCount as count,
  orderTransitionFiles as trendyolOrderCancelFiles, orderTransitionId as id, orderTransitionLimits as trendyolOrderCancelLimits,
  orderTransitionSha256 as sha256, readOrderTransitionDocument as readDocument, readOrderTransitionLines as readLines,
  readOrderTransitionPage as readPage, requireOrderTransitionRole as requireRole, stopOrderTransition as stop,
  type OrderTransitionDocument, type OrderTransitionDocuments, type OrderTransitionFailedStatus as FailedStatus,
  type OrderTransitionIssue as Issue, type OrderTransitionObject as JsonObject,
} from "./trendyol-order-transition";

export const trendyolOrderCancelRules = "MERIDIAN-TRENDYOL-ORDER-CANCEL-1";
export { trendyolOrderCancelFiles, trendyolOrderCancelLimits };
export type OrderCancelDocument = OrderTransitionDocument;
export type OrderCancelDocuments = OrderTransitionDocuments;
type Scope = { sellerId: string; orderNumber: string; originalPackageId: string; replacementPackageId: string; captureRef: string };

const base = { rules: trendyolOrderCancelRules, authorizesIntake: false, providerCompletenessProven: false,
  fulfillmentProven: false, refundProven: false } as const;

export function rejectedTrendyolOrderCancel(status: FailedStatus, issue: Issue) {
  return { ...base, status, counts: null, issue };
}

function scoped(body: JsonObject, document: "capture" | "control"): Scope {
  const at = { document };
  const captureRef = orderTransitionCaptureRef(body, document, trendyolOrderCancelRules);
  const originalPackageId = id(body.originalPackageId, at, "originalPackageId");
  const replacementPackageId = id(body.replacementPackageId, at, "replacementPackageId");
  if (originalPackageId === replacementPackageId) stop(at, "replacement_id_reused", "replacementPackageId");
  return { sellerId: id(body.sellerId, at, "sellerId"), orderNumber: id(body.orderNumber, at, "orderNumber"),
    originalPackageId, replacementPackageId, captureRef };
}

function readControls(body: JsonObject, scope: Scope) {
  const document = "control" as const;
  const expected = scoped(body, document);
  for (const field of ["sellerId", "orderNumber", "originalPackageId", "replacementPackageId", "captureRef"] as const) {
    if (expected[field] !== scope[field]) stop({ document }, "control_scope_mismatch", field);
  }
  const { lines, quantity } = trendyolOrderCancelLimits;
  const maxUnits = lines * quantity;
  const originalLineCount = count(body, "expectedOriginalLineCount", { document }, 1, lines);
  const replacementLineCount = count(body, "expectedReplacementLineCount", { document }, 1, lines);
  const originalUnitCount = count(body, "expectedOriginalUnitCount", { document }, 2, maxUnits);
  const remainingUnitCount = count(body, "expectedRemainingUnitCount", { document }, 1, maxUnits);
  const cancelledUnitCount = count(body, "expectedCancelledUnitCount", { document }, 1, maxUnits);
  if (!Array.isArray(body.expectedLines) || body.expectedLines.length !== originalLineCount) stop({ document }, "invalid_control_lines", "expectedLines");
  const byOriginal = new Map<string, { controlIndex: number; replacementLineId: string | null; original: number; remaining: number; cancelled: number }>();
  const replacementIds = new Set<string>();
  let originalTotal = 0, remainingTotal = 0, cancelledTotal = 0;
  for (const [controlIndex, value] of body.expectedLines.entries()) {
    const at = { document, lineIndex: controlIndex };
    const row = jsonObject(value);
    if (!row) stop(at, "invalid_control_line");
    const originalLineId = id(row.originalLineId, at, "originalLineId");
    if (byOriginal.has(originalLineId)) stop(at, "duplicate_control_original_line", "originalLineId");
    const original = count(row, "originalQuantity", at, 1, quantity);
    const remaining = count(row, "remainingQuantity", at, 0, quantity);
    const cancelled = count(row, "cancelledQuantity", at, 0, quantity);
    if (original !== remaining + cancelled) stop(at, "control_line_balance_mismatch", "originalQuantity");
    let replacementLineId: string | null = null;
    if (remaining > 0) {
      replacementLineId = id(row.replacementLineId, at, "replacementLineId");
      if (replacementIds.has(replacementLineId)) stop(at, "duplicate_control_replacement_line", "replacementLineId");
      replacementIds.add(replacementLineId);
    } else if (row.replacementLineId !== null) stop(at, "invalid_control_replacement_line", "replacementLineId");
    byOriginal.set(originalLineId, { controlIndex, replacementLineId, original, remaining, cancelled });
    originalTotal += original;
    remainingTotal += remaining;
    cancelledTotal += cancelled;
  }
  if (replacementIds.size !== replacementLineCount) stop({ document }, "control_replacement_count_mismatch", "expectedReplacementLineCount");
  if (originalTotal !== originalUnitCount || remainingTotal !== remainingUnitCount || cancelledTotal !== cancelledUnitCount) {
    stop({ document }, "control_unit_totals_mismatch");
  }
  return { byOriginal, counts: { originalLineCount, replacementLineCount, originalUnitCount, remainingUnitCount, cancelledUnitCount } };
}

/** Verify one original → retired + replacement transition and an independently stated line allocation. */
export function checkTrendyolOrderCancel(documents: OrderCancelDocuments) {
  try {
    const capture = readDocument(documents.capture, "capture");
    const scope = scoped(capture, "capture");
    const controls = readControls(readDocument(documents.control, "control"), scope);
    const before = readPage(documents.before, "before", binding(capture, "beforeSha256"), scope, [scope.originalPackageId]).get(scope.originalPackageId)!;
    const after = readPage(documents.after, "after", binding(capture, "afterSha256"), scope, [scope.originalPackageId, scope.replacementPackageId]);
    // Page shape and the distinct ID checks make these exact lookups total, regardless of row order.
    const retired = after.get(scope.originalPackageId)!;
    const replacement = after.get(scope.replacementPackageId)!;
    const lineage = { kind: "partial_cancellation" as const, original: requireRole(before, "Created"),
      retired: requireRole(retired, "Cancelled"), replacement: requireRole(replacement, "Created", { packageId: before.packageId, createdBy: "cancel" }) };
    const originalLines = readLines(before, scope);
    const replacementLines = readLines(replacement, scope);
    if (originalLines.length !== controls.counts.originalLineCount) stop(before.at, "original_line_count_mismatch", "lines");
    if (replacementLines.length !== controls.counts.replacementLineCount) stop(replacement.at, "replacement_line_count_mismatch", "lines");

    const byReplacement = new Map(replacementLines.map((line) => [line.lineId, line]));
    // Cancelled is a *package* status; retired.lines never supplies cancelled units. Cross-package
    // line identity comes only from explicit control pairs, not reused line IDs, product or quantity.
    const sourceRows = originalLines.map((line) => {
      const expected = controls.byOriginal.get(line.lineId);
      if (!expected) stop(line.at, "uncontrolled_original_line", "lineId");
      if (line.quantity !== expected.original) stop(line.at, "original_quantity_mismatch", "quantity");
      const retained = expected.replacementLineId === null ? null : byReplacement.get(expected.replacementLineId);
      if (retained === undefined) stop(replacement.at, "controlled_replacement_line_missing", "lines");
      if (retained && retained.quantity !== expected.remaining) stop(retained.at, "remaining_quantity_mismatch", "quantity");
      return { originalSource: line.source, replacementSource: retained?.source ?? null,
        controlSource: { document: trendyolOrderCancelFiles.control, controlIndex: expected.controlIndex },
        originalQuantity: line.quantity, remainingQuantity: retained?.quantity ?? 0, cancelledQuantity: expected.cancelled };
    });
    return { ...base, status: "synthetic_pass" as const, counts: controls.counts, lineage, sourceRows,
      evidenceSha256: sha256(JSON.stringify([trendyolOrderCancelRules, documents.capture, documents.before, documents.after, documents.control])) };
  } catch (error) {
    if (!(error instanceof OrderTransitionError)) throw error;
    return rejectedTrendyolOrderCancel(error.status, error.issue);
  }
}
