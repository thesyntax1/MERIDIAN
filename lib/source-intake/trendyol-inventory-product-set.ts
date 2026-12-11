import { jsonObject } from "../ledger/trendyol-json";
import {
  inventoryCode, inventoryId, inventoryTimestamp, readInventoryDocument, readInventoryProductIdentity,
  readInventoryStock, readInventoryStockControl, readInventoryVariant, requireInventoryScope,
  requireInventoryStockMatch, stopInventory as stop, trendyolInventoryFiles,
  type InventoryLocation, type InventoryObject, type InventoryPageDocument,
} from "./trendyol-inventory-packet";

type SelectedProduct = { contentId: string; productMainId: string; variantId: string; barcode: string };
type ProductEntry<Document extends InventoryPageDocument> = { entry: unknown; at: { document: Document; contentIndex: number } };
const uniqueKeys = () => ({ contentId: new Map<string, InventoryLocation>(),
  variantId: new Map<string, InventoryLocation>(), barcode: new Map<string, InventoryLocation>() });

function readScope(body: InventoryObject, document: "capture" | "control", rules: string) {
  const at = { document };
  requireInventoryScope(body, document, rules);
  return { sellerId: inventoryId(body, "sellerId", at), capturedAt: inventoryTimestamp(body.capturedAtMillis, at, "capturedAtMillis") };
}

function requireUnique(product: SelectedProduct, seen: ReturnType<typeof uniqueKeys>, at: InventoryLocation, variantAt = at) {
  for (const [field, code, location] of [["contentId", "duplicate_content_id", at],
    ["variantId", "duplicate_variant_id", variantAt], ["barcode", "duplicate_barcode", variantAt]] as const) {
    const value = product[field];
    const prior = seen[field].get(value);
    if (prior) stop(location, code, field, prior.document !== location.document ? prior : undefined);
    seen[field].set(value, location);
  }
}

function metadataProducts(value: unknown, document: "capture" | "control") {
  if (!Array.isArray(value) || value.length !== 2) stop({ document }, "expected_two_products", "products");
  const seen = uniqueKeys();
  return value.map((entry, productIndex) => {
    const at = { document, productIndex };
    const body = jsonObject(entry);
    if (!body) stop(at, "expected_product_object");
    const product = { ...readInventoryProductIdentity(body, at), variantId: inventoryId(body, "variantId", at),
      barcode: inventoryCode(body, "barcode", at, 40) };
    requireUnique(product, seen, at);
    return { product, body, at };
  });
}

function requireSelected(product: SelectedProduct, selected: ReadonlyMap<string, SelectedProduct>, at: InventoryLocation, variantAt = at) {
  const expected = selected.get(product.contentId);
  if (!expected) stop(at, "unexpected_content_id", "contentId");
  if (product.productMainId !== expected.productMainId) stop(at, "product_mismatch", "productMainId");
  if (product.variantId !== expected.variantId) stop(variantAt, "variant_parent_mismatch", "variantId");
  if (product.barcode !== expected.barcode) stop(variantAt, "variant_barcode_mismatch", "barcode");
}

export function readInventoryProductSelection(capture: InventoryObject, rules: string) {
  const scope = readScope(capture, "capture", rules);
  const selected = new Map(metadataProducts(capture.products, "capture").map(({ product }) => [product.contentId, product]));
  return { scope, selected };
}

type Selection = ReturnType<typeof readInventoryProductSelection>;

export function readInventoryProductControls(raw: string, { scope, selected }: Selection, rules: string) {
  const at = { document: "control" } as const;
  const body = readInventoryDocument(raw, at.document);
  const expected = readScope(body, at.document, rules);
  if (scope.sellerId !== expected.sellerId) stop(at, "control_scope_mismatch", "sellerId");
  if (scope.capturedAt.millis !== expected.capturedAt.millis) stop(at, "control_cut_mismatch", "capturedAtMillis");
  return new Map(metadataProducts(body.products, at.document).map(({ product, body: row, at }) => {
    requireSelected(product, selected, at);
    return [product.contentId, { stock: readInventoryStockControl(row, at), productIndex: at.productIndex }] as const;
  }));
}

/** Check two distinct source products in one cut, regardless of how the bounded files are partitioned. */
export function reconcileInventoryProductSet<Document extends InventoryPageDocument>(entries: readonly ProductEntry<Document>[], { scope, selected }: Selection,
  controls: ReturnType<typeof readInventoryProductControls>) {
  if (entries.length !== 2) stop({ document: entries[0]?.at.document ?? "page" }, "expected_two_products", "content");
  const seen = uniqueKeys(); // One identity set for all entries, never reset on a page boundary.
  const products = entries.map(({ entry, at }) => {
    const content = jsonObject(entry);
    if (!content) stop(at, "expected_product_object");
    const parent = readInventoryProductIdentity(content, at);
    if (!Array.isArray(content.variants) || content.variants.length !== 1) stop(at, "expected_one_variant", "variants");
    const variantAt = { ...at, variantIndex: 0 } as const;
    const { body, variantId, barcode } = readInventoryVariant(content.variants[0], variantAt);
    const product = { ...parent, variantId, barcode };
    requireUnique(product, seen, at, variantAt);
    requireSelected(product, selected, at, variantAt);
    // Both sides cover exactly the two selected product identities. The control follows the parent, not position or SKU.
    const control = controls.get(product.contentId)!;
    const stock = readInventoryStock(body, variantAt, scope.capturedAt);
    requireInventoryStockMatch(stock, control.stock, variantAt);
    const stockCode = inventoryCode(body, "stockCode", variantAt, 100);
    return { product, at: variantAt, stock, stockCode, controlRow: { document: trendyolInventoryFiles.control, productIndex: control.productIndex } };
  });
  if (products[0].stockCode !== products[1].stockCode) stop(products[1].at, "shared_stock_code_mismatch", "stockCode");
  return products.map(({ product, at, stock, controlRow }) => ({ product, at, stock, controlRow }));
}
