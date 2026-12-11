import { createHash } from "node:crypto";
import { identifierPattern } from "../ledger/model";
import { isTrendyolId, jsonObject, jsonScalarText, readTrendyolJson, TrendyolJsonError } from "../ledger/trendyol-json";

// The shared grammar of two locally bound order-v2 pages, not a provider history or a write workflow.
export const orderTransitionFiles = {
  capture: "capture.json", before: "orders.v2.before.json", after: "orders.v2.after.json", control: "control.json",
} as const;
export const orderTransitionLimits = { capture: 4_096, before: 256_000, after: 256_000, control: 64_000, lines: 256, quantity: 10_000 } as const;
export type OrderTransitionDocument = keyof typeof orderTransitionFiles;
export type OrderTransitionDocuments = Record<OrderTransitionDocument, string>;
export type OrderTransitionFailedStatus = "blocked" | "invalid_package";
export type OrderTransitionLocation = { document: OrderTransitionDocument; contentIndex?: number; lineIndex?: number };
export type OrderTransitionIssue = OrderTransitionLocation & { code: string; field?: string };
export type OrderTransitionObject = Record<string, unknown>;

type PageDocument = "before" | "after";
type AccountScope = { sellerId: string; orderNumber: string };
type PackageRow = { body: OrderTransitionObject; packageId: string; at: { document: PageDocument; contentIndex: number } };

const encoder = new TextEncoder();
export const orderTransitionSha256 = (raw: string) => createHash("sha256").update(raw, "utf8").digest("hex");

export class OrderTransitionError extends Error {
  constructor(readonly issue: OrderTransitionIssue, readonly status: OrderTransitionFailedStatus = "blocked") { super(issue.code); }
}

export function stopOrderTransition(at: OrderTransitionLocation, code: string, field?: string): never {
  throw new OrderTransitionError({ ...at, code, field });
}

export function readOrderTransitionDocument(raw: string, document: OrderTransitionDocument, digest?: string): OrderTransitionObject {
  if (encoder.encode(raw).byteLength > orderTransitionLimits[document]) {
    throw new OrderTransitionError({ document, code: "file_too_large" }, "invalid_package");
  }
  if (digest !== undefined && orderTransitionSha256(raw) !== digest) stopOrderTransition({ document }, "page_binding_mismatch");
  let parsed: unknown;
  try { parsed = readTrendyolJson(raw); }
  catch (error) {
    if (!(error instanceof TrendyolJsonError)) throw error;
    throw new OrderTransitionError({ document, code: error.code }, "invalid_package");
  }
  const object = jsonObject(parsed);
  if (!object) throw new OrderTransitionError({ document, code: "expected_object" }, "invalid_package");
  return object;
}

export function orderTransitionId(value: unknown, at: OrderTransitionLocation, field: string): string {
  const text = jsonScalarText(value);
  if (!isTrendyolId(text)) stopOrderTransition(at, "invalid_int64", field);
  return text;
}

export function orderTransitionCount(body: OrderTransitionObject, field: string, at: OrderTransitionLocation, min: number, max: number): number {
  const text = jsonScalarText(body[field]);
  const value = /^(0|[1-9]\d{0,6})$/.test(text) ? Number(text) : NaN;
  if (!Number.isInteger(value) || value < min || value > max) stopOrderTransition(at, "invalid_count", field);
  return value;
}

export function orderTransitionCaptureRef(body: OrderTransitionObject, document: "capture" | "control", rules: string): string {
  const at = { document };
  if (body.rules !== rules || body.synthetic !== true || body.apiVersion !== "v2" || body.market !== "TR" || body.currency !== "TRY") {
    stopOrderTransition(at, "unsupported_scope");
  }
  const captureRef = body.captureRef;
  if (typeof captureRef !== "string" || !identifierPattern.test(captureRef)) stopOrderTransition(at, "invalid_capture_ref", "captureRef");
  return captureRef;
}

export function orderTransitionBinding(body: OrderTransitionObject, field: "beforeSha256" | "afterSha256"): string {
  const value = body[field];
  if (typeof value !== "string" || !/^[a-f0-9]{64}$/.test(value)) stopOrderTransition({ document: "capture" }, "invalid_page_binding", field);
  return value;
}

export function readOrderTransitionPage(raw: string, document: PageDocument, digest: string, scope: AccountScope, packageIds: readonly string[]) {
  const body = readOrderTransitionDocument(raw, document, digest);
  const expected = packageIds.length;
  orderTransitionCount(body, "size", { document }, expected, 200);
  if (jsonScalarText(body.page) !== "0" || jsonScalarText(body.totalPages) !== "1" || jsonScalarText(body.totalElements) !== String(expected) ||
      !Array.isArray(body.content) || body.content.length !== expected) stopOrderTransition({ document }, "incomplete_or_unsupported_page");
  const packages = new Map<string, PackageRow>();
  for (const [contentIndex, value] of body.content.entries()) {
    const at = { document, contentIndex };
    const row = jsonObject(value);
    if (!row) stopOrderTransition(at, "expected_package_object");
    if (orderTransitionId(row.supplierId, at, "supplierId") !== scope.sellerId) stopOrderTransition(at, "supplier_mismatch", "supplierId");
    if (orderTransitionId(row.orderNumber, at, "orderNumber") !== scope.orderNumber) stopOrderTransition(at, "order_mismatch", "orderNumber");
    if (row.orderCountryCode !== "TR" || row.currencyCode !== "TRY" ||
        ["micro", "is4P", "3pByTrendyol"].some((key) => row[key] !== undefined && row[key] !== false)) stopOrderTransition(at, "unsupported_market_or_model");
    const packageId = orderTransitionId(row.shipmentPackageId, at, "shipmentPackageId");
    if (row.id !== undefined && orderTransitionId(row.id, at, "id") !== packageId) stopOrderTransition(at, "ambiguous_package_id", "id");
    if (!packageIds.includes(packageId)) stopOrderTransition(at, "unexpected_package_id", "shipmentPackageId");
    if (packages.has(packageId)) stopOrderTransition(at, "duplicate_package_id", "shipmentPackageId");
    packages.set(packageId, { body: row, packageId, at });
  }
  return packages;
}

export function requireOrderTransitionRole<Status extends "Created" | "Cancelled" | "UnPacked">(
  pack: PackageRow, status: Status, origin?: { packageId: string; createdBy: "cancel" | "split" },
) {
  const { body, at } = pack;
  if (body.shipmentPackageStatus !== status || (body.status !== undefined && body.status !== status)) {
    stopOrderTransition(at, "package_status_mismatch", "shipmentPackageStatus");
  }
  if (body.createdBy !== (origin?.createdBy ?? "order-creation")) stopOrderTransition(at, "package_creation_mismatch", "createdBy");
  if (!origin) {
    if (body.originPackageIds != null) stopOrderTransition(at, "unexpected_origin", "originPackageIds");
  } else {
    if (!Array.isArray(body.originPackageIds) || body.originPackageIds.length !== 1) stopOrderTransition(at, "missing_or_ambiguous_origin", "originPackageIds");
    if (orderTransitionId(body.originPackageIds[0], at, "originPackageIds[0]") !== origin.packageId) {
      stopOrderTransition(at, "origin_package_mismatch", "originPackageIds[0]");
    }
  }
  return { document: orderTransitionFiles[at.document], contentIndex: at.contentIndex, status };
}

export function readOrderTransitionLines(pack: PackageRow, scope: AccountScope) {
  const { body, at } = pack;
  if (!Array.isArray(body.lines) || body.lines.length < 1 || body.lines.length > orderTransitionLimits.lines) {
    stopOrderTransition(at, "missing_or_excess_lines", "lines");
  }
  const seen = new Set<string>();
  return body.lines.map((value, lineIndex) => {
    const pos = { ...at, lineIndex };
    const line = jsonObject(value);
    if (!line) stopOrderTransition(pos, "expected_line_object");
    if (orderTransitionId(line.sellerId, pos, "sellerId") !== scope.sellerId) stopOrderTransition(pos, "line_seller_mismatch", "sellerId");
    if (line.currencyCode !== "TRY") stopOrderTransition(pos, "line_currency_mismatch", "currencyCode");
    if (line.orderLineItemStatusName !== "Created") stopOrderTransition(pos, "line_status_mismatch", "orderLineItemStatusName");
    const lineId = orderTransitionId(line.lineId, pos, "lineId");
    if (line.id !== undefined && orderTransitionId(line.id, pos, "id") !== lineId) stopOrderTransition(pos, "ambiguous_line_id", "id");
    if (seen.has(lineId)) stopOrderTransition(pos, "duplicate_line_id", "lineId");
    seen.add(lineId);
    return { lineId, quantity: orderTransitionCount(line, "quantity", pos, 1, orderTransitionLimits.quantity), at: pos,
      source: { document: orderTransitionFiles[at.document], contentIndex: at.contentIndex, lineIndex } };
  });
}
