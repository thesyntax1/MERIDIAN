import { isTrendyolId, jsonObject, jsonScalarText, readTrendyolJson, TrendyolJsonError } from "../ledger/trendyol-json";

export const trendyolOrderLineRules = "MERIDIAN-TRENDYOL-ORDER-LINES-1";
export const trendyolOrderLineFiles = { capture: "capture.json", page: "orders.v2.json", control: "control.json" } as const;
export const trendyolOrderLineLimits = { capture: 4_096, page: 256_000, control: 32_000, lines: 256, quantity: 10_000 } as const;
export type OrderLineDocument = keyof typeof trendyolOrderLineFiles;
export type OrderLineDocuments = Record<OrderLineDocument, string>;

type Location = { document: OrderLineDocument; contentIndex?: number; lineIndex?: number };
type Issue = Location & { code: string; field?: string };
type FailedStatus = "blocked" | "invalid_package";
type JsonObject = Record<string, unknown>;
type Scope = { sellerId: string; orderNumber: string; shipmentPackageId: string };
type Line = {
  origin: { document: typeof trendyolOrderLineFiles.page; contentIndex: 0; lineIndex: number };
  sellerId: string;
  lineId: string;
  quantity: number;
};

const base = { rules: trendyolOrderLineRules, authorizesIntake: false } as const;
const encoder = new TextEncoder();

export function rejectedTrendyolOrderLines(status: FailedStatus, issue: Issue) {
  return { ...base, status, counts: null, issue };
}

class OrderLineError extends Error {
  constructor(readonly issue: Issue, readonly status: FailedStatus = "blocked") { super(issue.code); }
}

function stop(at: Location, code: string, field?: string): never {
  throw new OrderLineError({ ...at, code, field });
}

function readDocument(raw: string, document: OrderLineDocument): JsonObject {
  if (encoder.encode(raw).byteLength > trendyolOrderLineLimits[document]) throw new OrderLineError({ code: "file_too_large", document }, "invalid_package");
  let value: unknown;
  try { value = readTrendyolJson(raw); }
  catch (error) {
    if (!(error instanceof TrendyolJsonError)) throw error;
    throw new OrderLineError({ code: error.code, document }, "invalid_package");
  }
  const object = jsonObject(value);
  if (!object) throw new OrderLineError({ code: "expected_object", document }, "invalid_package");
  return object;
}

function id(object: JsonObject, field: string, at: Location): string {
  const text = jsonScalarText(object[field]);
  if (!isTrendyolId(text)) stop(at, "invalid_int64", field);
  return text;
}

function units(object: JsonObject, field: string, at: Location, min: number, max: number): number {
  const text = jsonScalarText(object[field]);
  const number = /^(0|[1-9]\d{0,6})$/.test(text) ? Number(text) : NaN;
  if (!Number.isInteger(number) || number < min || number > max) stop(at, "invalid_count", field);
  return number;
}

function scope(object: JsonObject, document: "capture" | "control"): Scope {
  const at = { document };
  if (object.rules !== trendyolOrderLineRules || object.apiVersion !== "v2" || object.synthetic !== true || object.market !== "TR" || object.currency !== "TRY") {
    stop(at, "unsupported_scope");
  }
  return { sellerId: id(object, "sellerId", at), orderNumber: id(object, "orderNumber", at), shipmentPackageId: id(object, "shipmentPackageId", at) };
}

function readControls(object: JsonObject, capture: Scope) {
  const expected = scope(object, "control");
  const at = { document: "control" } as const;
  for (const field of ["sellerId", "orderNumber", "shipmentPackageId"] as const) {
    if (capture[field] !== expected[field]) stop(at, "control_scope_mismatch", field);
  }
  const { lines: limit, quantity: max } = trendyolOrderLineLimits;
  const expectedRows = units(object, "expectedLineCount", at, 1, limit);
  const expectedUnits = units(object, "expectedUnitCount", at, 1, limit * max);
  if (!Array.isArray(object.expectedLines) || object.expectedLines.length !== expectedRows) stop(at, "invalid_control_lines", "expectedLines");
  let controlledUnits = 0;
  const byId = new Map<string, number>();
  for (const [lineIndex, value] of object.expectedLines.entries()) {
    const position = { ...at, lineIndex };
    const line = jsonObject(value);
    if (!line) stop(position, "invalid_control_line");
    const lineId = id(line, "lineId", position);
    if (byId.has(lineId)) stop(position, "duplicate_control_line", "lineId");
    const quantity = units(line, "quantity", position, 1, max);
    byId.set(lineId, quantity);
    controlledUnits += quantity;
  }
  if (controlledUnits !== expectedUnits) stop(at, "invalid_control_total", "expectedUnitCount");
  return { byId, expectedRows };
}

function readPackage(page: JsonObject, capture: Scope) {
  const atPage = { document: "page" } as const;
  units(page, "size", atPage, 1, 200);
  if (jsonScalarText(page.page) !== "0" || jsonScalarText(page.totalPages) !== "1" || jsonScalarText(page.totalElements) !== "1" ||
      !Array.isArray(page.content) || page.content.length !== 1) stop(atPage, "incomplete_or_unsupported_page");
  const at = { ...atPage, contentIndex: 0 } as const;
  const pack = jsonObject(page.content[0]);
  if (!pack) stop(at, "expected_package_object");
  const supplierId = id(pack, "supplierId", at);
  if (supplierId !== capture.sellerId) stop(at, "supplier_mismatch", "supplierId");
  const orderNumber = id(pack, "orderNumber", at);
  if (orderNumber !== capture.orderNumber) stop(at, "order_mismatch", "orderNumber");
  const shipmentPackageId = id(pack, "shipmentPackageId", at);
  if (shipmentPackageId !== capture.shipmentPackageId) stop(at, "package_mismatch", "shipmentPackageId");
  // The v2 sample uses shipmentPackageId. Do not select a different ID from a legacy alias.
  if (pack.id !== undefined && id(pack, "id", at) !== shipmentPackageId) stop(at, "ambiguous_package_id", "id");
  if (pack.orderCountryCode !== "TR" || pack.currencyCode !== "TRY" ||
      ["micro", "is4P", "3pByTrendyol"].some((field) => pack[field] !== undefined && pack[field] !== false)) stop(at, "unsupported_market_or_model");
  if (pack.createdBy !== "order-creation" || pack.originPackageIds != null) stop(at, "unsupported_package_lifecycle");
  if (pack.shipmentPackageStatus !== "Delivered" || (pack.status !== undefined && pack.status !== "Delivered")) stop(at, "unsupported_package_status");
  if (!Array.isArray(pack.lines) || pack.lines.length < 1 || pack.lines.length > trendyolOrderLineLimits.lines) stop(at, "missing_or_excess_lines", "lines");
  const seen = new Set<string>();
  const lines = pack.lines.map((value, lineIndex): Line => {
    const position = { ...at, lineIndex };
    const line = jsonObject(value);
    if (!line) stop(position, "expected_line_object");
    const sellerId = id(line, "sellerId", position);
    if (sellerId !== capture.sellerId) stop(position, "line_seller_mismatch", "sellerId");
    if (line.currencyCode !== "TRY") stop(position, "line_currency_mismatch", "currencyCode");
    if (line.orderLineItemStatusName !== "Delivered") stop(position, "unsupported_line_status", "orderLineItemStatusName");
    const lineId = id(line, "lineId", position);
    if (seen.has(lineId)) stop(position, "duplicate_line_id", "lineId");
    seen.add(lineId);
    const quantity = units(line, "quantity", position, 1, trendyolOrderLineLimits.quantity);
    return { origin: { document: trendyolOrderLineFiles.page, contentIndex: 0, lineIndex }, sellerId, lineId, quantity };
  });
  return { package: { supplierId, orderNumber, shipmentPackageId }, lines };
}

/** Check one scoped original package and its independent per-line quantities. No financial allocation. */
export function checkTrendyolOrderLines(documents: OrderLineDocuments) {
  try {
    const capture = scope(readDocument(documents.capture, "capture"), "capture");
    const controls = readControls(readDocument(documents.control, "control"), capture);
    const evidence = readPackage(readDocument(documents.page, "page"), capture);
    if (evidence.lines.length !== controls.expectedRows) stop({ document: "control" }, "line_count_mismatch", "expectedLineCount");
    let unitCount = 0;
    for (const line of evidence.lines) {
      const at = { document: "page", contentIndex: 0, lineIndex: line.origin.lineIndex } as const;
      const expected = controls.byId.get(line.lineId);
      if (expected === undefined) stop(at, "uncontrolled_line_id", "lineId");
      if (expected !== line.quantity) stop(at, "line_quantity_mismatch", "quantity");
      unitCount += line.quantity;
    }
    // Distinct IDs + exact per-line quantities + the independent count prove the total as well.
    return { ...base, status: "synthetic_pass" as const, counts: { packageCount: 1, lineCount: evidence.lines.length, unitCount }, ...evidence };
  } catch (error) {
    if (!(error instanceof OrderLineError)) throw error;
    return rejectedTrendyolOrderLines(error.status, error.issue);
  }
}
