import { createHash } from "node:crypto";
import { identifierPattern } from "../ledger/model";
import { jsonObject, jsonScalarText, readTrendyolJson, TrendyolJsonError } from "../ledger/trendyol-json";
import { readTrendyolSaleRow, saleDate, saleIdentifier, type SalePeriod } from "./trendyol-sale-row";

export const trendyolSalePagesRules = "MERIDIAN-TRENDYOL-SALE-PAGES-1";
export const trendyolSalePagesFiles = {
  capture: "capture.json", page0: "settlements.sale.page-0.json", page1: "settlements.sale.page-1.json", control: "control.json",
} as const;
export const trendyolSalePagesLimits = { capture: 4_096, page0: 640_000, page1: 640_000, control: 256_000 } as const;
export type SalePagesDocument = keyof typeof trendyolSalePagesFiles;
const pageDocuments = ["page0", "page1"] as const;
type PageDocument = (typeof pageDocuments)[number];
type MetadataDocument = Exclude<SalePagesDocument, PageDocument>;
export type SalePagesDocuments = Record<MetadataDocument, string> & Partial<Record<PageDocument, string>>;
type JsonObject = Record<string, unknown>;
type Cut = SalePeriod & { captureRef: string; pageSize: 500 | 1000 };
type RowLocation = { document: PageDocument; contentIndex: number };
type Issue = { document: SalePagesDocument; code: string; field?: string; contentIndex?: number; firstSeen?: RowLocation };
type FailedStatus = "blocked" | "invalid_package";

const base = { rules: trendyolSalePagesRules, authorizesIntake: false, providerCompletenessProven: false, bankMovementProven: false } as const;
const encoder = new TextEncoder();
const maxWindowMillis = 15 * 86_400_000;

export function rejectedTrendyolSalePages(status: FailedStatus, issue: Issue) {
  return { ...base, status, counts: null, totals: null, issue };
}

class SalePagesError extends Error {
  constructor(readonly issue: Issue, readonly status: FailedStatus = "blocked") { super(issue.code); }
}

function stop(document: SalePagesDocument, code: string, field?: string, contentIndex?: number, firstSeen?: RowLocation): never {
  throw new SalePagesError({ document, code, field, contentIndex, firstSeen });
}

function readDocument(raw: string, document: SalePagesDocument, expectedSha256?: string): JsonObject {
  if (encoder.encode(raw).byteLength > trendyolSalePagesLimits[document]) {
    throw new SalePagesError({ document, code: "file_too_large" }, "invalid_package");
  }
  if (expectedSha256 !== undefined && createHash("sha256").update(raw, "utf8").digest("hex") !== expectedSha256) {
    stop(document, "page_binding_mismatch");
  }
  let parsed: unknown;
  try { parsed = readTrendyolJson(raw); }
  catch (error) {
    if (!(error instanceof TrendyolJsonError)) throw error;
    throw new SalePagesError({ document, code: error.code }, "invalid_package");
  }
  const object = jsonObject(parsed);
  if (!object) throw new SalePagesError({ document, code: "expected_object" }, "invalid_package");
  return object;
}

function unsigned(value: unknown): number | null {
  const text = jsonScalarText(value);
  return /^(0|[1-9]\d{0,3})$/.test(text) ? Number(text) : null;
}

function cut(body: JsonObject, document: MetadataDocument): Cut {
  if (body.rules !== trendyolSalePagesRules || body.synthetic !== true || body.service !== "settlements" || body.market !== "TR" ||
      body.currency !== "TRY" || body.transactionType !== "Sale") stop(document, "unsupported_scope");
  for (const selector of ["transactionTypes", "paymentDate", "paymentOrderId"]) {
    if (Object.hasOwn(body, selector)) stop(document, "unsupported_selector", selector);
  }
  const captureRef = body.captureRef;
  if (typeof captureRef !== "string" || !identifierPattern.test(captureRef)) stop(document, "invalid_capture_ref", "captureRef");
  const pageSize = unsigned(body.pageSize);
  if (pageSize !== 500 && pageSize !== 1000) stop(document, "unsupported_page_size", "pageSize");
  const reject = (code: string, field?: string) => stop(document, code, field);
  const sellerId = saleIdentifier(body.sellerId, "sellerId", reject);
  const fromMillis = saleDate(body.fromMillis, "fromMillis", reject).millis;
  const untilMillis = saleDate(body.untilMillis, "untilMillis", reject).millis;
  const span = Number(untilMillis) - Number(fromMillis);
  if (span <= 0 || span > maxWindowMillis) stop(document, "unsupported_window", "untilMillis");
  return { sellerId, fromMillis, untilMillis, captureRef, pageSize };
}

function bindings(value: unknown) {
  if (!Array.isArray(value) || value.length !== 2) stop("capture", "invalid_page_manifest", "pages");
  return value.map((entry, page) => {
    const binding = jsonObject(entry);
    if (!binding || unsigned(binding.page) !== page || typeof binding.sha256 !== "string" || !/^[a-f0-9]{64}$/.test(binding.sha256)) {
      stop("capture", "invalid_page_manifest", `pages[${page}]`);
    }
    return binding.sha256;
  });
}

function readPage(raw: string | undefined, document: PageDocument, size: Cut["pageSize"], digest: string) {
  if (raw === undefined) stop(document, "missing_page");
  const page = document === "page0" ? 0 : 1;
  const body = readDocument(raw, document, digest);
  if (unsigned(body.page) !== page) stop(document, "wrong_page_number", "page");
  if (unsigned(body.size) !== size) stop(document, "page_size_mismatch", "size");
  const totalElements = unsigned(body.totalElements);
  if (unsigned(body.totalPages) !== 2 || totalElements === null || totalElements <= size || totalElements > 2 * size) {
    stop(document, "unsupported_page_totals");
  }
  if (!Array.isArray(body.content)) stop(document, "expected_page_rows", "content");
  return { document, page, totalElements, content: body.content as unknown[] };
}

function validMinor(value: unknown, digits: number): value is string {
  return typeof value === "string" && value.length <= digits && /^(0|[1-9]\d*)$/.test(value);
}

function expectedControls(body: JsonObject, size: Cut["pageSize"]) {
  const count = unsigned(body.expectedRowCount);
  if (count === null || count <= size || count > 2 * size) stop("control", "invalid_control_count", "expectedRowCount");
  const total = body.expectedCreditMinor;
  if (!validMinor(total, 27)) stop("control", "invalid_control_minor", "expectedCreditMinor");
  if (!Array.isArray(body.expectedMovements) || body.expectedMovements.length !== count) {
    stop("control", "control_movement_count_mismatch", "expectedMovements");
  }
  const amounts = new Map<string, string>();
  for (const [index, value] of body.expectedMovements.entries()) {
    const row = jsonObject(value);
    const field = `expectedMovements[${index}]`;
    if (!row) stop("control", "invalid_control_movement", field);
    const id = saleIdentifier(row.statementId, `${field}.statementId`, (code, key) => stop("control", code, key));
    if (amounts.has(id)) stop("control", "duplicate_control_statement_id", `${field}.statementId`);
    if (!validMinor(row.creditMinor, 23)) stop("control", "invalid_control_minor", `${field}.creditMinor`);
    amounts.set(id, row.creditMinor);
  }
  return { count, total, amounts };
}

/** Verify exactly two captured Sale pages without claiming a stable or complete provider snapshot. */
export function checkTrendyolSalePages(documents: SalePagesDocuments) {
  try {
    const capture = readDocument(documents.capture, "capture");
    const scope = cut(capture, "capture");
    const digests = bindings(capture.pages);
    const control = readDocument(documents.control, "control");
    const expected = cut(control, "control");
    for (const field of ["sellerId", "fromMillis", "untilMillis", "captureRef", "pageSize"] as const) {
      if (scope[field] !== expected[field]) stop("control", "control_scope_mismatch", field);
    }

    const pages = pageDocuments.map((document, page) => readPage(documents[document], document, scope.pageSize, digests[page]));
    if (pages[0].totalElements !== pages[1].totalElements) stop("page1", "page_totals_conflict", "totalElements");
    const totalRows = pages[0].totalElements;
    for (const { document, page, content } of pages) {
      if (content.length !== Math.min(scope.pageSize, totalRows - page * scope.pageSize)) stop(document, "page_length_mismatch", "content");
    }
    const { count, total: expectedTotal, amounts } = expectedControls(control, scope.pageSize);
    if (totalRows !== count) stop("control", "row_count_mismatch", "expectedRowCount");

    const seen = new Map<string, RowLocation>();
    const lines = pages.flatMap(({ document, page, content }) => content.map((item, contentIndex) => {
      const row = readTrendyolSaleRow(item, scope, (code, field) => stop(document, code, field, contentIndex));
      const firstSeen = seen.get(row.statementId);
      if (firstSeen) stop(document, "duplicate_statement_id", "id", contentIndex, firstSeen);
      seen.set(row.statementId, { document, contentIndex });
      return { origin: { document: trendyolSalePagesFiles[document], page, contentIndex }, ...row };
    }));
    let total = 0n;
    for (const { origin, statementId, creditMinor } of lines) {
      const document = pageDocuments[origin.page];
      const amount = amounts.get(statementId);
      if (amount === undefined) stop(document, "unexpected_statement_id", "id", origin.contentIndex);
      if (creditMinor.toString() !== amount) stop(document, "statement_credit_mismatch", "credit", origin.contentIndex);
      total += creditMinor;
    }
    if (total.toString() !== expectedTotal) stop("control", "credit_total_mismatch", "expectedCreditMinor");
    const evidenceSha256 = createHash("sha256").update(JSON.stringify([
      trendyolSalePagesRules, documents.capture, documents.page0, documents.page1, documents.control,
    ]), "utf8").digest("hex");
    return { ...base, status: "synthetic_pass" as const, counts: { pages: pages.length, distinctRows: lines.length },
      totals: { currency: "TRY" as const, saleCreditMinor: total.toString() },
      pageSummaries: pages.map(({ document, page, content }) => ({ document: trendyolSalePagesFiles[document], page, rows: content.length })),
      lines, scope, evidenceSha256 };
  } catch (error) {
    if (!(error instanceof SalePagesError)) throw error;
    return rejectedTrendyolSalePages(error.status, error.issue);
  }
}
