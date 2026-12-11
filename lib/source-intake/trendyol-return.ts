import { identifierPattern, isLedgerDate } from "../ledger/model";
import { isTrendyolId, jsonObject, jsonScalarText, readTrendyolJson, TrendyolJsonError } from "../ledger/trendyol-json";
import { parseSourceMoney } from "./money";

export const trendyolReturnRules = "MERIDIAN-TRENDYOL-RETURN-1";
export const trendyolReturnFiles = { capture: "capture.json", page: "settlements.return.json", control: "control.json" } as const;
export const trendyolReturnLimits = { capture: 4_096, page: 16_000, control: 4_096 } as const;
export type ReturnDocument = keyof typeof trendyolReturnFiles;
export type ReturnDocuments = Record<ReturnDocument, string>;
type Location = { document: ReturnDocument; contentIndex?: 0 };
type Issue = Location & { code: string; field?: string };
type FailedStatus = "blocked" | "invalid_package";
type JsonObject = Record<string, unknown>;
type Scope = { sellerId: string; fromMillis: string; untilMillis: string };

const base = { rules: trendyolReturnRules, authorizesIntake: false, refundPaymentProven: false, bankMovementProven: false } as const;
const encoder = new TextEncoder();
const localDay = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Istanbul", year: "numeric", month: "2-digit", day: "2-digit" });
const maxWindowMillis = 15 * 86_400_000;
const pageRow = { document: "page", contentIndex: 0 } as const;
const controlLocation = { document: "control" } as const;

export function rejectedTrendyolReturn(status: FailedStatus, issue: Issue) {
  return { ...base, status, movement: null, issue };
}

class ReturnError extends Error {
  constructor(readonly issue: Issue, readonly status: FailedStatus = "blocked") { super(issue.code); }
}

function stop(at: Location, code: string, field?: string): never {
  throw new ReturnError({ ...at, code, field });
}

function readDocument(raw: string, document: ReturnDocument): JsonObject {
  if (encoder.encode(raw).byteLength > trendyolReturnLimits[document]) throw new ReturnError({ code: "file_too_large", document }, "invalid_package");
  let value: unknown;
  try { value = readTrendyolJson(raw); }
  catch (error) {
    if (!(error instanceof TrendyolJsonError)) throw error;
    throw new ReturnError({ code: error.code, document }, "invalid_package");
  }
  const object = jsonObject(value);
  if (!object) throw new ReturnError({ code: "expected_object", document }, "invalid_package");
  return object;
}

function identifier(value: unknown, at: Location, field: string): string {
  const text = jsonScalarText(value);
  if (!isTrendyolId(text)) stop(at, "invalid_int64", field);
  return text;
}

function textReference(value: unknown, at: Location, field: string): string {
  if (typeof value !== "string" || !identifierPattern.test(value)) stop(at, "invalid_text_reference", field);
  return value;
}

function date(value: unknown, at: Location, field: string) {
  const millis = jsonScalarText(value);
  if (!/^[1-9]\d{11,12}$/.test(millis)) stop(at, "invalid_millis", field);
  const istanbulDay = localDay.format(new Date(Number(millis)));
  if (!isLedgerDate(istanbulDay)) stop(at, "invalid_millis", field);
  return { millis, istanbulDay };
}

function period(body: JsonObject, document: "capture" | "control"): Scope {
  const at = { document };
  if (body.rules !== trendyolReturnRules || body.synthetic !== true || body.market !== "TR" || body.currency !== "TRY" ||
      body.service !== "settlements" || body.transactionType !== "Return") stop(at, "unsupported_scope");
  // These request selectors change the type or time basis. This packet models a transaction-date cut only.
  for (const key of ["transactionTypes", "paymentDate", "paymentOrderId"]) {
    if (Object.hasOwn(body, key)) stop(at, "unsupported_selector", key);
  }
  const sellerId = identifier(body.sellerId, at, "sellerId");
  const fromMillis = date(body.fromMillis, at, "fromMillis").millis;
  const untilMillis = date(body.untilMillis, at, "untilMillis").millis;
  const span = Number(untilMillis) - Number(fromMillis);
  if (span <= 0 || span > maxWindowMillis) stop(at, "unsupported_window", "untilMillis");
  return { sellerId, fromMillis, untilMillis };
}

function movement(page: JsonObject, scope: Scope) {
  const size = jsonScalarText(page.size);
  if (jsonScalarText(page.page) !== "0" || (size !== "500" && size !== "1000") || jsonScalarText(page.totalPages) !== "1" ||
      jsonScalarText(page.totalElements) !== "1" || !Array.isArray(page.content) || page.content.length !== 1) {
    stop({ document: "page" }, "incomplete_or_unsupported_page");
  }
  const row = jsonObject(page.content[0]);
  if (!row) stop(pageRow, "expected_row_object");
  const sellerId = identifier(row.sellerId, pageRow, "sellerId");
  if (sellerId !== scope.sellerId) stop(pageRow, "seller_mismatch", "sellerId");
  if (row.affiliate !== "TRENDYOLTR" || (row.country !== undefined && row.country !== "Türkiye") ||
      (row.currency !== undefined && row.currency !== "TRY") || row.storeId != null) stop(pageRow, "market_or_currency_mismatch");
  // The directional table documents Return / İade / Borç (-), not a full Return response example.
  if (row.transactionType !== "İade") stop(pageRow, "unsupported_transaction_type", "transactionType");
  const statementId = textReference(row.id, pageRow, "id");
  const orderNumber = textReference(row.orderNumber, pageRow, "orderNumber");
  const transactionDate = date(row.transactionDate, pageRow, "transactionDate");
  if (Number(transactionDate.millis) < Number(scope.fromMillis) || Number(transactionDate.millis) >= Number(scope.untilMillis)) {
    stop(pageRow, "transaction_outside_window", "transactionDate");
  }
  const money = (field: string) => parseSourceMoney("TRY", jsonScalarText(row[field])) ?? stop(pageRow, "invalid_decimal", field);
  const debt = money("debt");
  if (debt.minor === null) stop(pageRow, "sub_minor_debt", "debt");
  if (debt.minor <= 0n) stop(pageRow, "unsupported_debt", "debt");
  const credit = money("credit");
  if (credit.minor !== 0n) stop(pageRow, "unsupported_credit", "credit");
  return {
    origin: { document: trendyolReturnFiles.page, contentIndex: 0 as const },
    statementId, sellerId, orderNumber,
    shipmentPackageId: row.shipmentPackageId == null ? null : identifier(row.shipmentPackageId, pageRow, "shipmentPackageId"),
    paymentOrderId: row.paymentOrderId == null ? null : identifier(row.paymentOrderId, pageRow, "paymentOrderId"),
    transactionDate, paymentDate: row.paymentDate == null ? null : date(row.paymentDate, pageRow, "paymentDate"),
    direction: "debit" as const, currency: "TRY" as const,
    debtOriginal: debt.original, creditOriginal: credit.original,
    debtMinor: debt.minor.toString(), statementEffectMinor: (-debt.minor).toString(),
    // Unmatched source evidence only; no commission, net refund, or payout calculation.
    commissionAmountOriginal: row.commissionAmount == null ? null : money("commissionAmount").original,
    sellerRevenueOriginal: row.sellerRevenue == null ? null : money("sellerRevenue").original,
  };
}

/** Verify one debit-only synthetic Return movement, not a provider feed or a customer refund. */
export function checkTrendyolReturn(documents: ReturnDocuments) {
  try {
    const scope = period(readDocument(documents.capture, "capture"), "capture");
    const control = readDocument(documents.control, "control");
    const expected = period(control, "control");
    for (const field of ["sellerId", "fromMillis", "untilMillis"] as const) {
      if (scope[field] !== expected[field]) stop(controlLocation, "control_scope_mismatch", field);
    }
    const statementId = textReference(control.expectedStatementId, controlLocation, "expectedStatementId");
    const orderNumber = textReference(control.expectedOrderNumber, controlLocation, "expectedOrderNumber");
    const transactionMillis = date(control.expectedTransactionMillis, controlLocation, "expectedTransactionMillis").millis;
    const day = control.expectedIstanbulDay;
    if (typeof day !== "string" || !isLedgerDate(day)) stop(controlLocation, "invalid_control_day", "expectedIstanbulDay");
    const debtMinor = control.expectedDebtMinor;
    // Positive magnitude in kuruş, at most 21 whole TRY digits plus two fractional digits (parseSourceMoney).
    if (typeof debtMinor !== "string" || !/^[1-9]\d{0,22}$/.test(debtMinor)) stop(controlLocation, "invalid_control_minor", "expectedDebtMinor");
    if (control.expectedDirection !== "debit") stop(controlLocation, "return_direction_mismatch", "expectedDirection");

    const row = movement(readDocument(documents.page, "page"), scope);
    if (row.statementId !== statementId) stop(pageRow, "statement_id_mismatch", "id");
    if (row.orderNumber !== orderNumber) stop(pageRow, "order_number_mismatch", "orderNumber");
    if (row.transactionDate.millis !== transactionMillis) stop(pageRow, "transaction_time_mismatch", "transactionDate");
    if (row.transactionDate.istanbulDay !== day) stop(controlLocation, "transaction_day_mismatch", "expectedIstanbulDay");
    if (row.debtMinor !== debtMinor) stop(controlLocation, "return_debt_mismatch", "expectedDebtMinor");
    return { ...base, status: "synthetic_pass" as const, movement: row };
  } catch (error) {
    if (!(error instanceof ReturnError)) throw error;
    return rejectedTrendyolReturn(error.status, error.issue);
  }
}
