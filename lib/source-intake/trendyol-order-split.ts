import { jsonObject } from "../ledger/trendyol-json";
import {
  OrderTransitionError, orderTransitionBinding as binding, orderTransitionCaptureRef, orderTransitionCount as count,
  orderTransitionFiles as trendyolOrderSplitFiles, orderTransitionId as id, orderTransitionLimits as trendyolOrderSplitLimits,
  orderTransitionSha256 as sha256, readOrderTransitionDocument as readDocument, readOrderTransitionLines as readLines,
  readOrderTransitionPage as readPage, requireOrderTransitionRole as requireRole, stopOrderTransition as stop,
  type OrderTransitionDocument, type OrderTransitionDocuments, type OrderTransitionFailedStatus as FailedStatus,
  type OrderTransitionIssue as Issue, type OrderTransitionObject as JsonObject,
} from "./trendyol-order-transition";

export const trendyolOrderSplitRules = "MERIDIAN-TRENDYOL-ORDER-SPLIT-1";
export { trendyolOrderSplitFiles, trendyolOrderSplitLimits };
export type OrderSplitDocument = OrderTransitionDocument;
export type OrderSplitDocuments = OrderTransitionDocuments;
type Scope = { sellerId: string; orderNumber: string; originalPackageId: string; splitPackageIds: [string, string]; captureRef: string };
type Allocation = { packageId: string; lineId: string; quantity: number };
type PackageControl = { lineCount: number; unitCount: number; lineIds: Set<string>; allocatedUnits: number };

const base = { rules: trendyolOrderSplitRules, authorizesIntake: false, providerCompletenessProven: false,
  fulfillmentProven: false, refundProven: false } as const;

export function rejectedTrendyolOrderSplit(status: FailedStatus, issue: Issue) {
  return { ...base, status, counts: null, issue };
}

function scoped(body: JsonObject, document: "capture" | "control"): Scope {
  const at = { document };
  const captureRef = orderTransitionCaptureRef(body, document, trendyolOrderSplitRules);
  const originalPackageId = id(body.originalPackageId, at, "originalPackageId");
  if (!Array.isArray(body.splitPackageIds) || body.splitPackageIds.length !== 2) stop(at, "expected_two_split_ids", "splitPackageIds");
  const first = id(body.splitPackageIds[0], at, "splitPackageIds[0]");
  const second = id(body.splitPackageIds[1], at, "splitPackageIds[1]");
  if (new Set([originalPackageId, first, second]).size !== 3) stop(at, "split_package_id_reused", "splitPackageIds");
  return { sellerId: id(body.sellerId, at, "sellerId"), orderNumber: id(body.orderNumber, at, "orderNumber"),
    originalPackageId, splitPackageIds: [first, second], captureRef };
}

function readControls(body: JsonObject, scope: Scope) {
  const at = { document: "control" } as const;
  const expected = scoped(body, at.document);
  for (const field of ["sellerId", "orderNumber", "originalPackageId", "captureRef"] as const) {
    if (expected[field] !== scope[field]) stop(at, "control_scope_mismatch", field);
  }
  if (expected.splitPackageIds.some((id) => !scope.splitPackageIds.includes(id))) stop(at, "control_scope_mismatch", "splitPackageIds");
  const { lines, quantity } = trendyolOrderSplitLimits;
  const maxUnits = lines * quantity;
  const originalLineCount = count(body, "expectedOriginalLineCount", at, 1, lines);
  const originalUnitCount = count(body, "expectedOriginalUnitCount", at, 2, maxUnits);
  if (!Array.isArray(body.expectedPackages) || body.expectedPackages.length !== 2) stop(at, "invalid_control_packages", "expectedPackages");
  const packages = new Map<string, PackageControl>();
  for (const [index, entry] of body.expectedPackages.entries()) {
    const field = `expectedPackages[${index}]`;
    const row = jsonObject(entry);
    if (!row) stop(at, "invalid_control_package", field);
    const packageId = id(row.shipmentPackageId, at, `${field}.shipmentPackageId`);
    if (!scope.splitPackageIds.includes(packageId)) stop(at, "uncontrolled_split_package", `${field}.shipmentPackageId`);
    if (packages.has(packageId)) stop(at, "duplicate_control_package", `${field}.shipmentPackageId`);
    packages.set(packageId, { lineCount: count(row, "expectedLineCount", at, 1, lines), unitCount: count(row, "expectedUnitCount", at, 1, maxUnits),
      lineIds: new Set(), allocatedUnits: 0 });
  }

  if (!Array.isArray(body.expectedLines) || body.expectedLines.length !== originalLineCount) stop(at, "invalid_control_lines", "expectedLines");
  const byOriginal = new Map<string, { controlIndex: number; originalQuantity: number; allocations: Allocation[] }>();
  let controlledUnits = 0;
  for (const [controlIndex, entry] of body.expectedLines.entries()) {
    const pos = { ...at, lineIndex: controlIndex };
    const row = jsonObject(entry);
    if (!row) stop(pos, "invalid_control_line");
    const originalLineId = id(row.originalLineId, pos, "originalLineId");
    if (byOriginal.has(originalLineId)) stop(pos, "duplicate_control_original_line", "originalLineId");
    const originalQuantity = count(row, "originalQuantity", pos, 1, quantity);
    if (!Array.isArray(row.allocations) || row.allocations.length < 1 || row.allocations.length > 2) stop(pos, "invalid_line_allocations", "allocations");
    const usedPackages = new Set<string>();
    const allocations = row.allocations.map((item, index): Allocation => {
      const field = `allocations[${index}]`;
      const part = jsonObject(item);
      if (!part) stop(pos, "invalid_allocation", field);
      const packageId = id(part.shipmentPackageId, pos, `${field}.shipmentPackageId`);
      const control = packages.get(packageId);
      if (!control) stop(pos, "uncontrolled_split_package", `${field}.shipmentPackageId`);
      const lineId = id(part.lineId, pos, `${field}.lineId`);
      if (control.lineIds.has(lineId)) stop(pos, "duplicate_control_allocation", `${field}.lineId`);
      if (usedPackages.has(packageId)) stop(pos, "multiple_allocations_to_same_package", `${field}.shipmentPackageId`);
      const units = count(part, "quantity", pos, 1, quantity);
      control.lineIds.add(lineId);
      control.allocatedUnits += units;
      usedPackages.add(packageId);
      return { packageId, lineId, quantity: units };
    });
    if (allocations.reduce((sum, part) => sum + part.quantity, 0) !== originalQuantity) stop(pos, "control_line_balance_mismatch", "allocations");
    byOriginal.set(originalLineId, { controlIndex, originalQuantity, allocations });
    controlledUnits += originalQuantity;
  }
  if (controlledUnits !== originalUnitCount) stop(at, "control_original_total_mismatch", "expectedOriginalUnitCount");
  for (const control of packages.values()) {
    if (control.lineIds.size !== control.lineCount || control.allocatedUnits !== control.unitCount) {
      stop(at, "control_package_totals_mismatch", "expectedPackages");
    }
  }
  return { byOriginal, packages, originalLineCount, originalUnitCount };
}

/** Verify quantity conservation for one original package → exactly two explicitly linked split packages. */
export function checkTrendyolOrderSplit(documents: OrderSplitDocuments) {
  try {
    const capture = readDocument(documents.capture, "capture");
    const scope = scoped(capture, "capture");
    const controls = readControls(readDocument(documents.control, "control"), scope);
    const original = readPage(documents.before, "before", binding(capture, "beforeSha256"), scope, [scope.originalPackageId]).get(scope.originalPackageId)!;
    const after = readPage(documents.after, "after", binding(capture, "afterSha256"), scope, [scope.originalPackageId, ...scope.splitPackageIds]);
    const retired = after.get(scope.originalPackageId)!;
    const originalSource = requireRole(original, "Created");
    const retiredSource = requireRole(retired, "UnPacked");
    const originalLines = readLines(original, scope);
    if (originalLines.length !== controls.originalLineCount) stop(original.at, "original_line_count_mismatch", "lines");
    const children = new Map(scope.splitPackageIds.map((packageId) => {
      const pack = after.get(packageId)!;
      const source = requireRole(pack, "Created", { createdBy: "split", packageId: scope.originalPackageId });
      const lines = readLines(pack, scope);
      const expected = controls.packages.get(packageId)!;
      if (lines.length !== expected.lineCount) stop(pack.at, "split_line_count_mismatch", "lines");
      const summary = { ...source, lineCount: lines.length, unitCount: lines.reduce((sum, row) => sum + row.quantity, 0) };
      return [packageId, { at: pack.at, byLine: new Map(lines.map((line) => [line.lineId, line])), summary }] as const;
    }));

    // The retired record is status evidence only. Each exercised child line is an exact (packageId, lineId) allocation,
    // never an order-wide line-ID deduplication or a match by quantity/SKU. Unique full coverage + exact units proves the sums.
    const sourceRows = originalLines.map((line) => {
      const expected = controls.byOriginal.get(line.lineId);
      if (!expected) stop(line.at, "uncontrolled_original_line", "lineId");
      if (line.quantity !== expected.originalQuantity) stop(line.at, "original_quantity_mismatch", "quantity");
      const allocations = expected.allocations.map((part) => {
        const child = children.get(part.packageId)!;
        const observed = child.byLine.get(part.lineId);
        if (!observed) stop(child.at, "controlled_split_line_missing", "lines");
        if (observed.quantity !== part.quantity) stop(observed.at, "split_quantity_mismatch", "quantity");
        return { sourceRow: observed.source, quantity: observed.quantity };
      });
      return { originalSource: line.source, controlSource: { document: trendyolOrderSplitFiles.control, controlIndex: expected.controlIndex },
        originalQuantity: line.quantity, allocations };
    });
    const summaries = [...children.values()].map(({ summary }) => summary);
    const counts = { originalLineCount: controls.originalLineCount, originalUnitCount: controls.originalUnitCount,
      splitPackageCount: summaries.length, splitLineCount: summaries.reduce((sum, child) => sum + child.lineCount, 0),
      distributedUnitCount: summaries.reduce((sum, child) => sum + child.unitCount, 0) };
    return { ...base, status: "synthetic_pass" as const, counts, lineage: { kind: "package_split" as const,
      original: originalSource, retired: retiredSource, children: summaries }, sourceRows,
      evidenceSha256: sha256(JSON.stringify([trendyolOrderSplitRules, documents.capture, documents.before, documents.after, documents.control])) };
  } catch (error) {
    if (!(error instanceof OrderTransitionError)) throw error;
    return rejectedTrendyolOrderSplit(error.status, error.issue);
  }
}
