import { createHash } from "node:crypto";
import { isLedgerDate } from "../ledger/model";
import { isTrendyolId, jsonObject, jsonScalarText, readTrendyolJson, TrendyolJsonError } from "../ledger/trendyol-json";

// Shared grammar for a bounded local v2 inventory slice, not a provider or catalog validator.
export const trendyolInventoryFiles = { capture: "capture.json", page: "inventory.v2.json", control: "control.json" } as const;
export const trendyolInventoryLimits = { capture: 4_096, page: 96_000, control: 4_096, quantity: 1_000_000 } as const;
export type InventoryDocument = keyof typeof trendyolInventoryFiles;
export type InventoryPageSlot = "page0" | "page1";
export type InventoryPageDocument = "page" | InventoryPageSlot;
export type InventoryDocuments = Record<InventoryDocument, string>;
export type InventoryLocation = { document: InventoryDocument | InventoryPageSlot; contentIndex?: number; variantIndex?: number; productIndex?: number };
export type InventoryIssue = InventoryLocation & { code: string; field?: string; firstSeen?: InventoryLocation };
export type InventoryFailedStatus = "blocked" | "invalid_package";
export type InventoryObject = Record<string, unknown>;
type Timestamp = { millis: string; istanbulDay: string };
type Stock = { quantity: number; stockLastModifiedDate: Timestamp | null };

const encoder = new TextEncoder();
const localDay = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Istanbul", year: "numeric", month: "2-digit", day: "2-digit" });

export const inventorySha256 = (raw: string) => createHash("sha256").update(raw, "utf8").digest("hex");

export function inventoryEvidenceSha256(rules: string, { capture, page, control }: InventoryDocuments) {
  return inventorySha256(JSON.stringify([rules, capture, page, control]));
}

export class InventoryError extends Error {
  constructor(readonly issue: InventoryIssue, readonly status: InventoryFailedStatus = "blocked") { super(issue.code); }
}

export function stopInventory(at: InventoryLocation, code: string, field?: string, firstSeen?: InventoryLocation): never {
  throw new InventoryError({ ...at, code, field, ...(firstSeen && { firstSeen }) });
}

export function readInventoryDocument(raw: string, document: InventoryLocation["document"]): InventoryObject {
  const limit = document === "capture" || document === "control" ? trendyolInventoryLimits[document] : trendyolInventoryLimits.page;
  if (encoder.encode(raw).byteLength > limit) throw new InventoryError({ code: "file_too_large", document }, "invalid_package");
  let value: unknown;
  try { value = readTrendyolJson(raw); }
  catch (error) {
    if (!(error instanceof TrendyolJsonError)) throw error;
    throw new InventoryError({ code: error.code, document }, "invalid_package");
  }
  const object = jsonObject(value);
  if (!object) throw new InventoryError({ code: "expected_object", document }, "invalid_package");
  return object;
}

export function inventoryId(object: InventoryObject, field: string, at: InventoryLocation): string {
  const text = jsonScalarText(object[field]);
  if (!isTrendyolId(text)) stopInventory(at, "invalid_int64", field);
  return text;
}

// Merchant-supplied texts are never coerced, trimmed or case folded.
export function inventoryCode(object: InventoryObject, field: string, at: InventoryLocation, max: number): string {
  const value = object[field];
  if (typeof value !== "string" || value.length < 1 || value.length > max || value !== value.trim() || /[\p{Cc}\p{Cf}]/u.test(value)) {
    stopInventory(at, "invalid_product_code", field);
  }
  return value;
}

export function inventoryTimestamp(value: unknown, at: InventoryLocation, field: string): Timestamp {
  const millis = jsonScalarText(value);
  if (!/^[1-9]\d{11,12}$/.test(millis)) stopInventory(at, "invalid_millis", field);
  const istanbulDay = localDay.format(new Date(Number(millis)));
  if (!isLedgerDate(istanbulDay)) stopInventory(at, "invalid_millis", field);
  return { millis, istanbulDay };
}

function lastModified(object: InventoryObject, at: InventoryLocation, field: string): Timestamp | null {
  if (!Object.hasOwn(object, field)) stopInventory(at, "missing_stock_timestamp", field);
  const value = object[field];
  return value === null ? null : inventoryTimestamp(value, at, field);
}

function quantity(object: InventoryObject, at: InventoryLocation, field: string): number {
  const value = object[field];
  if (value == null) stopInventory(at, "missing_stock_quantity", field);
  const text = jsonScalarText(value);
  if (!/^(0|[1-9]\d{0,6})$/.test(text) || Number(text) > trendyolInventoryLimits.quantity) stopInventory(at, "invalid_stock_quantity", field);
  return Number(text);
}

export function requireInventoryScope(object: InventoryObject, document: "capture" | "control", rules: string) {
  if (object.rules !== rules || object.synthetic !== true || object.market !== "TR" ||
      object.apiVersion !== "v2" || object.service !== "approved/inventory-and-price") stopInventory({ document }, "unsupported_scope");
}

export function inventoryPageBinding(capture: InventoryObject): string {
  const { pageSha256 } = capture;
  if (typeof pageSha256 !== "string" || !/^[a-f0-9]{64}$/.test(pageSha256)) stopInventory({ document: "capture" }, "invalid_page_binding", "pageSha256");
  return pageSha256;
}

export function readBoundInventoryPage(raw: string, pageSha256: string, document: InventoryPageDocument = "page") {
  const page = readInventoryDocument(raw, document);
  if (inventorySha256(raw) !== pageSha256) stopInventory({ document }, "page_binding_mismatch");
  return page;
}

export function readInventoryContent(page: InventoryObject, count: 1 | 2): readonly unknown[] {
  const size = jsonScalarText(page.size);
  // Selected response slice only. An opaque nextPageToken may exist even in the documented one-page example.
  if (!/^[1-9]\d{0,2}$/.test(size) || Number(size) < count || Number(size) > 100 || jsonScalarText(page.page) !== "0" ||
      jsonScalarText(page.totalPages) !== "1" || jsonScalarText(page.totalElements) !== String(count) ||
      !Array.isArray(page.content) || page.content.length !== count) stopInventory({ document: "page" }, "incomplete_or_unsupported_page");
  return page.content;
}

export function readInventoryProductIdentity(object: InventoryObject, at: InventoryLocation) {
  return { contentId: inventoryId(object, "contentId", at), productMainId: inventoryCode(object, "productMainId", at, 40) };
}

export function readInventoryProduct(page: InventoryObject, selection: { contentId: string; productMainId: string }) {
  const [entry] = readInventoryContent(page, 1);
  const at = { document: "page", contentIndex: 0 } as const;
  const content = jsonObject(entry);
  if (!content) stopInventory(at, "expected_product_object");
  const { contentId, productMainId } = readInventoryProductIdentity(content, at);
  if (selection.contentId !== contentId) stopInventory(at, "product_mismatch", "contentId");
  if (selection.productMainId !== productMainId) stopInventory(at, "product_mismatch", "productMainId");
  return { content, at, contentId, productMainId };
}

export function readInventoryVariant(value: unknown, at: InventoryLocation) {
  const body = jsonObject(value);
  if (!body) stopInventory(at, "expected_variant_object");
  return { body, variantId: inventoryId(body, "variantId", at), barcode: inventoryCode(body, "barcode", at, 40) };
}

export function readInventoryStock(body: InventoryObject, at: InventoryLocation, capturedAt: Timestamp): Stock {
  const stockQuantity = quantity(body, at, "quantity");
  const stockLastModifiedDate = lastModified(body, at, "stockLastModifiedDate");
  if (stockLastModifiedDate !== null && Number(stockLastModifiedDate.millis) > Number(capturedAt.millis)) {
    stopInventory(at, "stock_timestamp_after_capture", "stockLastModifiedDate");
  }
  return { quantity: stockQuantity, stockLastModifiedDate };
}

export function readInventoryStockControl(body: InventoryObject, at: InventoryLocation): Stock {
  return { quantity: quantity(body, at, "expectedQuantity"), stockLastModifiedDate: lastModified(body, at, "expectedStockLastModifiedDate") };
}

export function requireInventoryStockMatch(stock: Stock, expected: Stock, at: InventoryLocation) {
  if (stock.quantity !== expected.quantity) stopInventory(at, "stock_quantity_mismatch", "quantity");
  if (stock.stockLastModifiedDate?.millis !== expected.stockLastModifiedDate?.millis) stopInventory(at, "stock_timestamp_mismatch", "stockLastModifiedDate");
}
