import {
  InventoryError, inventoryEvidenceSha256, inventoryPageBinding, readBoundInventoryPage,
  readInventoryContent, readInventoryDocument, trendyolInventoryFiles,
  type InventoryDocuments, type InventoryFailedStatus, type InventoryIssue,
} from "./trendyol-inventory-packet";
import { readInventoryProductControls, readInventoryProductSelection, reconcileInventoryProductSet } from "./trendyol-inventory-product-set";

export const trendyolInventoryProductsRules = "MERIDIAN-TRENDYOL-INVENTORY-PRODUCTS-1";
const base = { rules: trendyolInventoryProductsRules, authorizesIntake: false, catalogCompletenessProven: false,
  physicalStockProven: false, stockFreshnessProven: false } as const;

export function rejectedTrendyolInventoryProducts(status: InventoryFailedStatus, issue: InventoryIssue) {
  return { ...base, status, read: null, issue };
}

/** Verify two separate controlled products that share a source stock code, never using that code as identity. */
export function checkTrendyolInventoryProducts(documents: InventoryDocuments) {
  try {
    const capture = readInventoryDocument(documents.capture, "capture");
    const selection = readInventoryProductSelection(capture, trendyolInventoryProductsRules);
    const pageSha256 = inventoryPageBinding(capture);
    const controls = readInventoryProductControls(documents.control, selection, trendyolInventoryProductsRules);
    const page = readBoundInventoryPage(documents.page, pageSha256);
    const entries = readInventoryContent(page, 2).map((entry, contentIndex) => ({ entry, at: { document: "page" as const, contentIndex } }));
    const products = reconcileInventoryProductSet(entries, selection, controls).map(({ at, stock, controlRow }) => ({ ...stock,
      sourceRow: { document: trendyolInventoryFiles.page, contentIndex: at.contentIndex, variantIndex: at.variantIndex }, controlRow,
    }));
    return { ...base, status: "synthetic_pass" as const, read: { capturedAt: selection.scope.capturedAt, sharesSourceStockCode: true as const,
      products }, evidenceSha256: inventoryEvidenceSha256(trendyolInventoryProductsRules, documents) };
  } catch (error) {
    if (!(error instanceof InventoryError)) throw error;
    return rejectedTrendyolInventoryProducts(error.status, error.issue);
  }
}
