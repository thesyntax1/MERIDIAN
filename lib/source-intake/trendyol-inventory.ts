import {
  InventoryError, inventoryCode as code, inventoryEvidenceSha256, inventoryId as int64,
  inventoryTimestamp as timestamp, readInventoryDocument as readDocument, readInventoryProduct,
  readInventoryStock, readInventoryStockControl, readInventoryVariant, requireInventoryScope,
  requireInventoryStockMatch, stopInventory as stop, trendyolInventoryFiles,
  type InventoryDocuments, type InventoryFailedStatus, type InventoryIssue, type InventoryObject,
} from "./trendyol-inventory-packet";

export const trendyolInventoryRules = "MERIDIAN-TRENDYOL-INVENTORY-1";
export { trendyolInventoryFiles, trendyolInventoryLimits, type InventoryDocument, type InventoryDocuments } from "./trendyol-inventory-packet";

const base = { rules: trendyolInventoryRules, authorizesIntake: false, catalogCompletenessProven: false } as const;

export function rejectedTrendyolInventory(status: InventoryFailedStatus, issue: InventoryIssue) {
  return { ...base, status, observation: null, issue };
}

function scope(object: InventoryObject, document: "capture" | "control") {
  const at = { document };
  requireInventoryScope(object, document, trendyolInventoryRules);
  // The response example has no sellerId: this context is not proof of provider identity or ownership.
  return { sellerId: int64(object, "sellerId", at), contentId: int64(object, "contentId", at), variantId: int64(object, "variantId", at),
    productMainId: code(object, "productMainId", at, 40), barcode: code(object, "barcode", at, 40),
    capturedAt: timestamp(object.capturedAtMillis, at, "capturedAtMillis") };
}

function readControl(object: InventoryObject, selection: ReturnType<typeof scope>) {
  const at = { document: "control" } as const;
  const expected = scope(object, "control");
  for (const field of ["sellerId", "contentId", "variantId", "productMainId", "barcode"] as const) {
    if (selection[field] !== expected[field]) stop(at, "control_scope_mismatch", field);
  }
  if (expected.capturedAt.millis !== selection.capturedAt.millis) stop(at, "control_cut_mismatch", "capturedAtMillis");
  return readInventoryStockControl(object, at);
}

function readObservation(page: InventoryObject, selection: ReturnType<typeof scope>) {
  const { content, at, contentId, productMainId } = readInventoryProduct(page, selection);
  if (!Array.isArray(content.variants) || content.variants.length !== 1) stop(at, "missing_or_multiple_variants", "variants");
  const atVariant = { ...at, variantIndex: 0 } as const;
  const { body, variantId, barcode } = readInventoryVariant(content.variants[0], atVariant);
  if (selection.variantId !== variantId) stop(atVariant, "variant_mismatch", "variantId");
  if (selection.barcode !== barcode) stop(atVariant, "variant_mismatch", "barcode");
  const stockCode = body.stockCode == null ? null : code(body, "stockCode", atVariant, 100);
  const { quantity, stockLastModifiedDate } = readInventoryStock(body, atVariant, selection.capturedAt);
  return { origin: { document: trendyolInventoryFiles.page, contentIndex: 0, variantIndex: 0 } as const,
    contentId, productMainId, variantId, barcode, stockCode, quantity, capturedAt: selection.capturedAt, stockLastModifiedDate };
}

/** Verify one exact synthetic variant observation, not a complete catalog, warehouse balance or stock update. */
export function checkTrendyolInventory(documents: InventoryDocuments) {
  try {
    const selection = scope(readDocument(documents.capture, "capture"), "capture");
    const control = readControl(readDocument(documents.control, "control"), selection);
    const observation = readObservation(readDocument(documents.page, "page"), selection);
    requireInventoryStockMatch(observation, control, { document: "page", contentIndex: 0, variantIndex: 0 });
    return { ...base, status: "synthetic_pass" as const, observation, scope: selection,
      evidenceSha256: inventoryEvidenceSha256(trendyolInventoryRules, documents) };
  } catch (error) {
    if (!(error instanceof InventoryError)) throw error;
    return rejectedTrendyolInventory(error.status, error.issue);
  }
}
