import { createHash } from "node:crypto";
import { jsonObject, readTrendyolJson, TrendyolJsonError } from "../ledger/trendyol-json";
import { saleDate } from "./trendyol-sale-row";
import { checkTrendyolSalePages, type SalePagesDocument, type SalePagesDocuments } from "./trendyol-sale-pages";

export const trendyolSaleRereadRules = "MERIDIAN-TRENDYOL-SALE-REREAD-1";
export const trendyolSaleRereadFile = "comparison.json";
export const trendyolSaleRereadMaxBytes = 4_096;
export type RereadCut = "before" | "after";
export type SaleRereadDocuments = { comparison: string } & Record<RereadCut, SalePagesDocuments>;
type CutResult = ReturnType<typeof checkTrendyolSalePages>;
type ValidCut = Extract<CutResult, { status: "synthetic_pass" }>;
type Line = ValidCut["lines"][number];
type Pin = { evidenceSha256: string; capturedAt: ReturnType<typeof saleDate> };
type FailedStatus = "blocked" | "invalid_package";
type Issue = {
  document: "comparison" | SalePagesDocument;
  code: string;
  cut?: RereadCut;
  field?: string;
  sourceIssue?: Exclude<CutResult, ValidCut>["issue"];
  beforeSource?: Line["origin"];
  afterSource?: Line["origin"];
};

const base = { rules: trendyolSaleRereadRules, authorizesIntake: false, providerCompletenessProven: false,
  providerInsertionTimeProven: false, bankMovementProven: false } as const;

export function rejectedTrendyolSaleReread(status: FailedStatus, issue: Issue) {
  return { ...base, status, comparison: null, issue };
}

class SaleRereadError extends Error {
  constructor(readonly issue: Issue, readonly status: FailedStatus = "blocked") { super(issue.code); }
}

function stop(code: string, detail: Omit<Issue, "code" | "document"> = {}): never {
  throw new SaleRereadError({ document: "comparison", code, ...detail });
}

function readComparison(raw: string) {
  if (new TextEncoder().encode(raw).byteLength > trendyolSaleRereadMaxBytes) {
    throw new SaleRereadError({ document: "comparison", code: "file_too_large" }, "invalid_package");
  }
  let value: unknown;
  try { value = readTrendyolJson(raw); }
  catch (error) {
    if (!(error instanceof TrendyolJsonError)) throw error;
    throw new SaleRereadError({ document: "comparison", code: error.code }, "invalid_package");
  }
  const object = jsonObject(value);
  if (!object) throw new SaleRereadError({ document: "comparison", code: "expected_object" }, "invalid_package");
  if (object.rules !== trendyolSaleRereadRules || object.synthetic !== true) stop("unsupported_scope");
  return object;
}

function pin(value: unknown, cut: RereadCut): Pin {
  const object = jsonObject(value);
  if (!object) stop("missing_cut_pin", { cut });
  const evidenceSha256 = object.evidenceSha256;
  if (typeof evidenceSha256 !== "string" || !/^[a-f0-9]{64}$/.test(evidenceSha256)) stop("invalid_cut_digest", { cut, field: "evidenceSha256" });
  const capturedAt = saleDate(object.capturedAtMillis, "capturedAtMillis", (code, field) => stop(code, { cut, field }));
  return { evidenceSha256, capturedAt };
}

function validateCut(documents: SalePagesDocuments, cut: RereadCut, expected: Pin): ValidCut {
  const result = checkTrendyolSalePages(documents);
  if (result.status !== "synthetic_pass") {
    throw new SaleRereadError({ document: "comparison", code: "cut_not_verified", cut, sourceIssue: result.issue }, result.status);
  }
  if (result.evidenceSha256 !== expected.evidenceSha256) stop("cut_digest_mismatch", { cut, field: "evidenceSha256" });
  if (Number(expected.capturedAt.millis) < Number(result.scope.untilMillis)) stop("cut_before_window_end", { cut, field: "capturedAtMillis" });
  return result;
}

function changedField(before: Line, after: Line): string | null {
  // Positions can move across pages. Compare the documented T07 evidence, not an inferred order/payment identity.
  if (before.creditMinor !== after.creditMinor || before.creditOriginal !== after.creditOriginal) return "credit";
  if (before.debtOriginal !== after.debtOriginal) return "debt";
  if (before.transactionDate.millis !== after.transactionDate.millis) return "transactionDate";
  if (before.paymentDate?.millis !== after.paymentDate?.millis) return "paymentDate";
  if (before.orderNumber !== after.orderNumber) return "orderNumber";
  if (before.shipmentPackageId !== after.shipmentPackageId) return "shipmentPackageId";
  if (before.paymentOrderId !== after.paymentOrderId) return "paymentOrderId";
  if (before.commissionAmountOriginal !== after.commissionAmountOriginal) return "commissionAmount";
  if (before.sellerRevenueOriginal !== after.sellerRevenueOriginal) return "sellerRevenue";
  return null;
}

function summary(cut: ValidCut, bound: Pin) {
  return { capturedAt: bound.capturedAt, evidenceSha256: cut.evidenceSha256, distinctRows: cut.counts.distinctRows,
    saleCreditMinor: cut.totals.saleCreditMinor };
}

/** Find new observations between two locally pinned cuts, without superseding either cut. */
export function checkTrendyolSaleReread(documents: SaleRereadDocuments) {
  try {
    const descriptor = readComparison(documents.comparison);
    const beforePin = pin(descriptor.before, "before"), afterPin = pin(descriptor.after, "after");
    const before = validateCut(documents.before, "before", beforePin), after = validateCut(documents.after, "after", afterPin);
    // Each cut already verifies its own TR/TRY Sale scope and pagination. Page size is not movement identity.
    for (const field of ["sellerId", "fromMillis", "untilMillis"] as const) {
      if (before.scope[field] !== after.scope[field]) stop("reread_scope_mismatch", { cut: "after", field });
    }

    const replay = before.evidenceSha256 === after.evidenceSha256;
    if (replay) {
      if (beforePin.capturedAt.millis !== afterPin.capturedAt.millis) stop("replay_cut_time_mismatch", { cut: "after", field: "capturedAtMillis" });
    } else {
      if (before.scope.captureRef === after.scope.captureRef) stop("capture_ref_reused", { cut: "after", field: "captureRef" });
      if (Number(afterPin.capturedAt.millis) <= Number(beforePin.capturedAt.millis)) stop("reread_not_later", { cut: "after", field: "capturedAtMillis" });
    }

    const afterById = new Map(after.lines.map((line) => [line.statementId, line]));
    for (const old of before.lines) {
      const observed = afterById.get(old.statementId);
      if (!observed) stop("prior_statement_not_observed", { beforeSource: old.origin });
      const field = changedField(old, observed);
      if (field) stop("prior_statement_changed", { field, beforeSource: old.origin, afterSource: observed.origin });
      afterById.delete(old.statementId);
    }
    let delta = 0n;
    const newSourceRows = [...afterById.values()].map((row) => {
      delta += row.creditMinor;
      return { sourceRow: row.origin, transactionDate: row.transactionDate, saleCreditMinor: row.creditMinor.toString() };
    });
    return { ...base, status: "synthetic_pass" as const, comparison: {
      mode: replay ? "replay" as const : "reread" as const,
      transactionWindow: { fromMillis: before.scope.fromMillis, untilMillis: before.scope.untilMillis },
      before: summary(before, beforePin), after: summary(after, afterPin),
      delta: { currency: "TRY" as const, newlyObservedRows: newSourceRows.length, saleCreditDeltaMinor: delta.toString() }, newSourceRows,
    }, evidenceSha256: createHash("sha256").update(JSON.stringify([
      trendyolSaleRereadRules, documents.comparison, before.evidenceSha256, after.evidenceSha256,
    ]), "utf8").digest("hex") };
  } catch (error) {
    if (!(error instanceof SaleRereadError)) throw error;
    return rejectedTrendyolSaleReread(error.status, error.issue);
  }
}
