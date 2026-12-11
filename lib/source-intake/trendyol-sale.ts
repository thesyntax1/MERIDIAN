import { jsonObject, jsonScalarText, readTrendyolJson, TrendyolJsonError } from "../ledger/trendyol-json";
import { readTrendyolSaleRow, saleDate, saleIdentifier, type SalePeriod, type TrendyolSaleRow } from "./trendyol-sale-row";

export const trendyolSaleRules = "MERIDIAN-TRENDYOL-SALE-1";
export const trendyolSaleLimits = { metadataBytes: 4_096, pageBytes: 640_000, windowDays: 15, rows: 1_000 } as const;
export const trendyolSaleFiles = {
  capture: "capture.json", page: "settlements.sale.json", control: "control.json", replay: "settlements.sale.replay.json",
} as const;
export type SaleDocument = keyof typeof trendyolSaleFiles;
export type SaleDocuments = Record<Exclude<SaleDocument, "replay">, string> & { replay?: string };
type SaleIssue = { code: string; document: SaleDocument; field?: string; contentIndex?: number };
type FailedStatus = "blocked" | "invalid_package";
type JsonObject = Record<string, unknown>;
export type TrendyolSaleLine = TrendyolSaleRow & { origin: { document: typeof trendyolSaleFiles.page; contentIndex: number } };

const base = { rules: trendyolSaleRules, authorizesIntake: false } as const;
const encoder = new TextEncoder();
const dayMs = 86_400_000;

export function rejectedTrendyolSale(status: FailedStatus, issue: SaleIssue) {
  return { ...base, status, totals: null, issue };
}

class SaleError extends Error {
  constructor(readonly issue: SaleIssue, readonly status: FailedStatus = "blocked") { super(issue.code); }
}

function stop(document: SaleDocument, code: string, field?: string, contentIndex?: number): never {
  throw new SaleError({ code, document, field, contentIndex });
}

export function trendyolSaleFileBytes(document: SaleDocument) {
  return document === "page" || document === "replay" ? trendyolSaleLimits.pageBytes : trendyolSaleLimits.metadataBytes;
}

function bound(raw: string, document: SaleDocument) {
  if (encoder.encode(raw).byteLength > trendyolSaleFileBytes(document)) {
    throw new SaleError({ code: "file_too_large", document }, "invalid_package");
  }
}

function readDocument(raw: string, document: SaleDocument): JsonObject {
  bound(raw, document);
  try {
    const object = jsonObject(readTrendyolJson(raw));
    if (object) return object;
  } catch (error) {
    if (!(error instanceof TrendyolJsonError)) throw error;
    throw new SaleError({ code: error.code, document }, "invalid_package");
  }
  throw new SaleError({ code: "expected_object", document }, "invalid_package");
}

function period(body: JsonObject, document: "capture" | "control"): SalePeriod {
  if (body.rules !== trendyolSaleRules || body.synthetic !== true || body.market !== "TR" || body.currency !== "TRY" || body.transactionType !== "Sale") {
    stop(document, "unsupported_scope");
  }
  const reject = (code: string, field?: string) => stop(document, code, field);
  const sellerId = saleIdentifier(body.sellerId, "sellerId", reject);
  const fromMillis = saleDate(body.fromMillis, "fromMillis", reject).millis;
  const untilMillis = saleDate(body.untilMillis, "untilMillis", reject).millis;
  const span = Number(untilMillis) - Number(fromMillis);
  if (span <= 0 || span > trendyolSaleLimits.windowDays * dayMs) stop(document, "unsupported_window", "untilMillis");
  return { sellerId, fromMillis, untilMillis };
}

function unsigned(value: unknown): number | null {
  const text = jsonScalarText(value);
  return /^(0|[1-9]\d{0,3})$/.test(text) ? Number(text) : null;
}

function readSaleLine(value: unknown, contentIndex: number, scope: SalePeriod): TrendyolSaleLine {
  return {
    origin: { document: trendyolSaleFiles.page, contentIndex },
    ...readTrendyolSaleRow(value, scope, (code, field) => stop("page", code, field, contentIndex)),
  };
}

/** Rehearse one complete Sale page. A replay is that same whole page, not a second query or period. */
export function checkTrendyolSale(documents: SaleDocuments) {
  try {
    const scope = period(readDocument(documents.capture, "capture"), "capture");
    const control = readDocument(documents.control, "control");
    const expected = period(control, "control");
    if (scope.sellerId !== expected.sellerId || scope.fromMillis !== expected.fromMillis || scope.untilMillis !== expected.untilMillis) {
      stop("control", "control_scope_mismatch");
    }
    const expectedCount = unsigned(control.expectedRowCount);
    const expectedMinor = control.expectedCreditMinor;
    if (expectedCount === null || expectedCount < 1 || expectedCount > trendyolSaleLimits.rows) stop("control", "invalid_control_count", "expectedRowCount");
    if (typeof expectedMinor !== "string" || !/^(0|[1-9]\d{0,25})$/.test(expectedMinor)) stop("control", "invalid_control_minor", "expectedCreditMinor");

    const page = readDocument(documents.page, "page");
    const size = unsigned(page.size);
    if (unsigned(page.page) !== 0 || unsigned(page.totalPages) !== 1 || (size !== 500 && size !== 1000) || !Array.isArray(page.content) ||
        page.content.length < 1 || page.content.length > size || unsigned(page.totalElements) !== page.content.length) {
      stop("page", "incomplete_or_invalid_page");
    }
    const seen = new Set<string>();
    let total = 0n;
    const lines = page.content.map((value, index) => {
      const line = readSaleLine(value, index, scope);
      if (seen.has(line.statementId)) stop("page", "duplicate_statement_id", "id", index);
      seen.add(line.statementId);
      total += line.creditMinor;
      return line;
    });
    if (documents.replay !== undefined) {
      bound(documents.replay, "replay");
      if (documents.replay !== documents.page) stop("replay", "changed_replay");
    }
    if (lines.length !== expectedCount) stop("control", "row_count_mismatch", "expectedRowCount");
    if (total !== BigInt(expectedMinor)) stop("control", "credit_total_mismatch", "expectedCreditMinor");
    const replayedRows = documents.replay === undefined ? 0 : lines.length;
    return { ...base, status: "synthetic_pass" as const, counts: { distinctRows: lines.length, replayedRows },
      totals: { currency: "TRY" as const, saleCreditMinor: total.toString() }, lines };
  } catch (error) {
    if (!(error instanceof SaleError)) throw error;
    return rejectedTrendyolSale(error.status, error.issue);
  }
}
