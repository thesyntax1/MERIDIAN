import { identifierPattern, isLedgerDate } from "../ledger/model";
import { isTrendyolId, jsonObject, jsonScalarText, readTrendyolJson, TrendyolJsonError } from "../ledger/trendyol-json";
import { parseSourceMoney } from "./money";

export const trendyolServiceFeeRules = "MERIDIAN-TRENDYOL-SERVICE-FEE-1";
export const trendyolServiceFeeFiles = { capture: "capture.json", page: "otherfinancials.fee.json", control: "control.json" } as const;
export const trendyolServiceFeeLimits = { capture: 4_096, page: 16_000, control: 4_096 } as const;
export type ServiceFeeDocument = keyof typeof trendyolServiceFeeFiles;
export type ServiceFeeDocuments = Record<ServiceFeeDocument, string>;
type Location = { document: ServiceFeeDocument; contentIndex?: 0 };
type Issue = Location & { code: string; field?: string };
type FailedStatus = "blocked" | "invalid_package";
type JsonObject = Record<string, unknown>;

const base = { rules: trendyolServiceFeeRules, authorizesIntake: false, providerFeeMappingProven: false,
  payoutAllocationProven: false, bankMovementProven: false } as const;
const encoder = new TextEncoder();
const localDay = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Istanbul", year: "numeric", month: "2-digit", day: "2-digit" });
const captureAt = { document: "capture" } as const;
const controlAt = { document: "control" } as const;
const rowAt = { document: "page", contentIndex: 0 } as const;
// These documented labels describe other movements. Absence from this list is NOT proof of a fee.
const otherMovements = new Set(["Ödeme", "Kargo Faturası", "Kargo Fatura", "Satış", "İade"]);

export function rejectedTrendyolServiceFee(status: FailedStatus, issue: Issue) {
  return { ...base, status, movement: null, issue };
}

class ServiceFeeError extends Error {
  constructor(readonly issue: Issue, readonly status: FailedStatus = "blocked") { super(issue.code); }
}

function stop(at: Location, code: string, field?: string): never {
  throw new ServiceFeeError({ ...at, code, field });
}

function readDocument(raw: string, document: ServiceFeeDocument): JsonObject {
  if (encoder.encode(raw).byteLength > trendyolServiceFeeLimits[document]) throw new ServiceFeeError({ code: "file_too_large", document }, "invalid_package");
  let value: unknown;
  try { value = readTrendyolJson(raw); }
  catch (error) {
    if (!(error instanceof TrendyolJsonError)) throw error;
    throw new ServiceFeeError({ code: error.code, document }, "invalid_package");
  }
  const body = jsonObject(value);
  if (!body) throw new ServiceFeeError({ code: "expected_object", document }, "invalid_package");
  return body;
}

function int64(value: unknown, at: Location, field: string) {
  const text = jsonScalarText(value);
  if (!isTrendyolId(text)) stop(at, "invalid_int64", field);
  return text;
}

function reference(value: unknown, at: Location, field: string) {
  if (typeof value !== "string" || !identifierPattern.test(value)) stop(at, "invalid_movement_reference", field);
  return value;
}

function label(value: unknown, at: Location, field: string) {
  if (typeof value !== "string" || !value || value.length > 120 || value.trim() !== value || /[\u0000-\u001f\u007f]/.test(value)) {
    stop(at, "invalid_source_label", field);
  }
  return value;
}

function date(value: unknown, at: Location, field: string) {
  const millis = jsonScalarText(value);
  if (!/^[1-9]\d{11,12}$/.test(millis)) stop(at, "invalid_millis", field);
  const istanbulDay = localDay.format(new Date(Number(millis)));
  if (!isLedgerDate(istanbulDay)) stop(at, "invalid_millis", field);
  return { millis, istanbulDay };
}

function scope(body: JsonObject, at: Location) {
  if (body.rules !== trendyolServiceFeeRules || body.synthetic !== true || body.market !== "TR" || body.currency !== "TRY") {
    stop(at, "unsupported_scope");
  }
  for (const selector of ["transactionTypes", "paymentDate", "paymentOrderId"]) {
    if (Object.hasOwn(body, selector)) stop(at, "unsupported_selector", selector);
  }
  const sellerId = int64(body.sellerId, at, "sellerId");
  const fromMillis = date(body.fromMillis, at, "fromMillis").millis;
  const untilMillis = date(body.untilMillis, at, "untilMillis").millis;
  const span = Number(untilMillis) - Number(fromMillis);
  if (span <= 0 || span > 15 * 86_400_000) stop(at, "unsupported_window", "untilMillis");
  return { sellerId, fromMillis, untilMillis };
}

function readMovement(page: JsonObject, cut: ReturnType<typeof scope>) {
  const size = jsonScalarText(page.size);
  if (jsonScalarText(page.page) !== "0" || (size !== "500" && size !== "1000") || jsonScalarText(page.totalPages) !== "1" ||
      jsonScalarText(page.totalElements) !== "1" || !Array.isArray(page.content) || page.content.length !== 1) {
    stop({ document: "page" }, "incomplete_or_unsupported_page");
  }
  const row = jsonObject(page.content[0]);
  if (!row) stop(rowAt, "expected_row_object");
  const sellerId = int64(row.sellerId, rowAt, "sellerId");
  if (sellerId !== cut.sellerId) stop(rowAt, "seller_mismatch", "sellerId");
  if (row.affiliate !== "TRENDYOLTR" || (row.country !== undefined && row.country !== "Türkiye") ||
      (row.currency !== undefined && row.currency !== "TRY") || row.storeId != null) stop(rowAt, "market_or_currency_mismatch");
  // transactionSubType is a query selector, not a documented FinancialTransaction response property.
  if (Object.hasOwn(row, "transactionSubType")) stop(rowAt, "unverified_response_subtype", "transactionSubType");
  const sourceLabel = label(row.transactionType, rowAt, "transactionType");
  if (otherMovements.has(sourceLabel)) stop(rowAt, "not_a_fee_movement", "transactionType");
  if (row.orderNumber != null || row.shipmentPackageId != null) stop(rowAt, "unsupported_order_reference");
  const movementId = reference(row.id, rowAt, "id");
  const transactionDate = date(row.transactionDate, rowAt, "transactionDate");
  if (Number(transactionDate.millis) < Number(cut.fromMillis) || Number(transactionDate.millis) >= Number(cut.untilMillis)) {
    stop(rowAt, "transaction_outside_window", "transactionDate");
  }
  const money = (field: "debt" | "credit") => {
    const parsed = parseSourceMoney("TRY", jsonScalarText(row[field])) ?? stop(rowAt, "invalid_decimal", field);
    if (parsed.minor === null) stop(rowAt, "sub_minor_amount", field);
    return { original: parsed.original, minor: parsed.minor };
  };
  const debt = money("debt"), credit = money("credit");
  // The observed sides, not a fee type, establish the sign. No fallback to other amounts and no netting.
  if (debt.minor <= 0n) stop(rowAt, "unsupported_debt", "debt");
  if (credit.minor !== 0n) stop(rowAt, "unsupported_credit", "credit");
  return {
    origin: { document: trendyolServiceFeeFiles.page, contentIndex: 0 as const }, sourceLabel, movementId, sellerId, transactionDate,
    paymentOrderId: row.paymentOrderId == null ? null : int64(row.paymentOrderId, rowAt, "paymentOrderId"),
    paymentDate: row.paymentDate == null ? null : date(row.paymentDate, rowAt, "paymentDate"),
    currency: "TRY" as const, direction: "debit" as const, debtOriginal: debt.original, creditOriginal: credit.original,
    debtMinor: debt.minor.toString(), creditMinor: credit.minor.toString(), statementEffectMinor: (-debt.minor).toString(),
  };
}

/** Match a filtered synthetic cut and an independently authored panel control; no provider fee mapping. */
export function checkTrendyolServiceFee(documents: ServiceFeeDocuments) {
  try {
    const capture = readDocument(documents.capture, "capture");
    const cut = scope(capture, captureAt);
    if (capture.service !== "otherfinancials" || capture.transactionType !== "DeductionInvoices" || capture.transactionSubType !== "PlatformServiceFee") {
      stop(captureAt, "unsupported_fee_filter");
    }
    const control = readDocument(documents.control, "control");
    const expected = scope(control, controlAt);
    for (const field of ["sellerId", "fromMillis", "untilMillis"] as const) {
      if (cut[field] !== expected[field]) stop(controlAt, "control_scope_mismatch", field);
    }
    if (control.source !== "synthetic_panel" || control.feeCategory !== "PlatformServiceFee") stop(controlAt, "missing_independent_fee_category");
    const movementId = reference(control.expectedMovementId, controlAt, "expectedMovementId");
    const sourceLabel = label(control.expectedSourceLabel, controlAt, "expectedSourceLabel");
    const time = date(control.expectedTransactionMillis, controlAt, "expectedTransactionMillis");
    if (control.expectedIstanbulDay !== time.istanbulDay) stop(controlAt, "control_day_mismatch", "expectedIstanbulDay");
    if (control.expectedDirection !== "debit") stop(controlAt, "unsupported_control_direction", "expectedDirection");
    const amount = control.expectedDebtMinor;
    if (typeof amount !== "string" || !/^[1-9]\d{0,22}$/.test(amount)) stop(controlAt, "invalid_control_minor", "expectedDebtMinor");
    if (control.expectedCreditMinor !== "0") stop(controlAt, "invalid_control_minor", "expectedCreditMinor");

    const row = readMovement(readDocument(documents.page, "page"), cut);
    if (row.movementId !== movementId) stop(rowAt, "movement_id_mismatch", "id");
    if (row.sourceLabel !== sourceLabel) stop(rowAt, "source_label_mismatch", "transactionType");
    if (row.transactionDate.millis !== time.millis) stop(rowAt, "transaction_time_mismatch", "transactionDate");
    if (row.debtMinor !== amount) stop(controlAt, "fee_debt_mismatch", "expectedDebtMinor");
    return { ...base, status: "synthetic_pass" as const, movement: row };
  } catch (error) {
    if (!(error instanceof ServiceFeeError)) throw error;
    return rejectedTrendyolServiceFee(error.status, error.issue);
  }
}
