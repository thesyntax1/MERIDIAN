import {
  InventoryError, inventoryCode, inventoryEvidenceSha256, inventoryId, inventoryPageBinding, inventoryTimestamp,
  readBoundInventoryPage, readInventoryDocument, readInventoryProduct, readInventoryStock, readInventoryStockControl, readInventoryVariant,
  requireInventoryScope, requireInventoryStockMatch, stopInventory as stop, trendyolInventoryFiles,
  type InventoryDocuments, type InventoryFailedStatus, type InventoryIssue, type InventoryLocation, type InventoryObject,
} from "./trendyol-inventory-packet";

export const trendyolInventoryVariantsRules = "MERIDIAN-TRENDYOL-INVENTORY-VARIANTS-1";
const base = { rules: trendyolInventoryVariantsRules, authorizesIntake: false, catalogCompletenessProven: false,
  physicalStockProven: false, stockFreshnessProven: false } as const;

type VariantRow = ReturnType<typeof readInventoryVariant> & { at: InventoryLocation & { variantIndex: number } };

export function rejectedTrendyolInventoryVariants(status: InventoryFailedStatus, issue: InventoryIssue) {
  return { ...base, status, read: null, issue };
}

function productScope(body: InventoryObject, document: "capture" | "control") {
  const at = { document };
  requireInventoryScope(body, document, trendyolInventoryVariantsRules);
  return { sellerId: inventoryId(body, "sellerId", at), contentId: inventoryId(body, "contentId", at),
    productMainId: inventoryCode(body, "productMainId", at, 40), capturedAt: inventoryTimestamp(body.capturedAtMillis, at, "capturedAtMillis") };
}

function variantRows(value: unknown, at: InventoryLocation) {
  if (!Array.isArray(value) || value.length !== 2) stop(at, "expected_two_variants", "variants");
  const ids = new Set<string>(), barcodes = new Set<string>();
  return value.map((entry, variantIndex): VariantRow => {
    const pos = { ...at, variantIndex };
    const row = readInventoryVariant(entry, pos);
    if (ids.has(row.variantId)) stop(pos, "duplicate_variant_id", "variantId");
    if (barcodes.has(row.barcode)) stop(pos, "duplicate_barcode", "barcode");
    ids.add(row.variantId);
    barcodes.add(row.barcode);
    return { ...row, at: pos };
  });
}

function requireSelected(row: VariantRow, selected: ReadonlyMap<string, string>) {
  const barcode = selected.get(row.variantId);
  if (barcode === undefined) stop(row.at, "unexpected_variant_id", "variantId");
  if (barcode !== row.barcode) stop(row.at, "variant_barcode_mismatch", "barcode");
}

function controlsFor(body: InventoryObject, scope: ReturnType<typeof productScope>, selected: ReadonlyMap<string, string>) {
  const at = { document: "control" } as const;
  const expected = productScope(body, at.document);
  for (const field of ["sellerId", "contentId", "productMainId"] as const) {
    if (expected[field] !== scope[field]) stop(at, "control_scope_mismatch", field);
  }
  if (expected.capturedAt.millis !== scope.capturedAt.millis) stop(at, "control_cut_mismatch", "capturedAtMillis");
  return new Map(variantRows(body.variants, at).map((row) => {
    requireSelected(row, selected);
    return [row.variantId, { stock: readInventoryStockControl(row.body, row.at), variantIndex: row.at.variantIndex }] as const;
  }));
}

/** Internal verified evidence for inventory comparisons. Throws InventoryError; never serialize its identities. */
export function verifyTrendyolInventoryVariants(documents: InventoryDocuments) {
  const capture = readInventoryDocument(documents.capture, "capture");
  const scope = productScope(capture, "capture");
  const selected = new Map(variantRows(capture.variants, { document: "capture" }).map(({ variantId, barcode }) => [variantId, barcode]));
  const pageSha256 = inventoryPageBinding(capture);
  const controls = controlsFor(readInventoryDocument(documents.control, "control"), scope, selected);
  const page = readBoundInventoryPage(documents.page, pageSha256);
  const { content, at } = readInventoryProduct(page, scope);
  const variants = variantRows(content.variants, at).map((row) => {
    requireSelected(row, selected);
    // Both sets have two unique identities and both cover the exact selection. Never match by position, SKU or total.
    const control = controls.get(row.variantId)!;
    const stock = readInventoryStock(row.body, row.at, scope.capturedAt);
    requireInventoryStockMatch(stock, control.stock, row.at);
    return { variantId: row.variantId, barcode: row.barcode, observation: { ...stock,
      sourceRow: { document: trendyolInventoryFiles.page, contentIndex: at.contentIndex, variantIndex: row.at.variantIndex },
      controlRow: { document: trendyolInventoryFiles.control, variantIndex: control.variantIndex },
    } };
  });
  return { scope, variants, evidenceSha256: inventoryEvidenceSha256(trendyolInventoryVariantsRules, documents) };
}

/** Verify exactly two controlled variants in one selected product and emit a redacted receipt. */
export function checkTrendyolInventoryVariants(documents: InventoryDocuments) {
  try {
    const { scope, variants, evidenceSha256 } = verifyTrendyolInventoryVariants(documents);
    return { ...base, status: "synthetic_pass" as const,
      read: { capturedAt: scope.capturedAt, variants: variants.map(({ observation }) => observation) }, evidenceSha256 };
  } catch (error) {
    if (!(error instanceof InventoryError)) throw error;
    return rejectedTrendyolInventoryVariants(error.status, error.issue);
  }
}
