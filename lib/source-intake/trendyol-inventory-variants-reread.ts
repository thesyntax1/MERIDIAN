import {
  compareObservedStock, InventoryComparisonError, inventoryComparisonDigest, inventoryComparisonMode,
  readInventoryComparisonPins, requireInventoryCutDigest, stopInventoryComparison as stop,
  type InventoryComparisonDocuments, type InventoryComparisonIssue, type InventoryCut,
} from "./trendyol-inventory-comparison";
import { InventoryError, type InventoryDocuments, type InventoryFailedStatus } from "./trendyol-inventory-packet";
import { verifyTrendyolInventoryVariants } from "./trendyol-inventory-variants";

export const trendyolInventoryVariantsRereadRules = "MERIDIAN-TRENDYOL-INVENTORY-VARIANTS-REREAD-1";
const base = { rules: trendyolInventoryVariantsRereadRules, authorizesIntake: false, catalogCompletenessProven: false,
  physicalStockProven: false, stockFreshnessProven: false } as const;

type VerifiedCut = ReturnType<typeof verifyTrendyolInventoryVariants>;

export function rejectedTrendyolInventoryVariantsReread(status: InventoryFailedStatus, issue: InventoryComparisonIssue) {
  return { ...base, status, comparison: null, issue };
}

function verified(documents: InventoryDocuments, cut: InventoryCut, pin: string): VerifiedCut {
  let result: VerifiedCut;
  try { result = verifyTrendyolInventoryVariants(documents); }
  catch (error) {
    if (!(error instanceof InventoryError)) throw error;
    throw new InventoryComparisonError({ document: "comparison", code: "cut_not_verified", cut, sourceIssue: error.issue }, error.status);
  }
  requireInventoryCutDigest(cut, result.evidenceSha256, pin);
  return result;
}

const cutView = ({ scope, evidenceSha256 }: VerifiedCut) => ({ capturedAt: scope.capturedAt, evidenceSha256 });

/** Compare both rows of two separately checked and pinned reads. No partial or product-wide quantity result. */
export function checkTrendyolInventoryVariantsReread(documents: InventoryComparisonDocuments) {
  try {
    const pins = readInventoryComparisonPins(documents.comparison, trendyolInventoryVariantsRereadRules);
    const before = verified(documents.before, "before", pins.before);
    const after = verified(documents.after, "after", pins.after);
    for (const field of ["sellerId", "contentId", "productMainId"] as const) {
      if (before.scope[field] !== after.scope[field]) stop("reread_scope_mismatch", "after", field);
    }
    // Both verified cuts have exactly two unique IDs and unique barcodes. Equal ID sets plus on-ID
    // barcode equality prove the same pairs, even if the row order or shared stock code changed.
    const afterById = new Map(after.variants.map((row) => [row.variantId, row]));
    const pairs = before.variants.map((row) => {
      const later = afterById.get(row.variantId);
      if (!later) stop("reread_scope_mismatch", "after", "variantId");
      if (row.barcode !== later.barcode) stop("reread_scope_mismatch", "after", "barcode", later.observation.sourceRow);
      return { before: row.observation, after: later.observation };
    });
    const mode = inventoryComparisonMode(before, after);
    const variants = pairs.map((pair) => {
      const difference = compareObservedStock(pair.before, pair.after, pair.after.sourceRow);
      return { ...pair, quantityChanged: difference.quantityDelta !== 0, ...difference };
    });
    return { ...base, status: "synthetic_pass" as const, comparison: { mode, before: cutView(before), after: cutView(after), variants },
      evidenceSha256: inventoryComparisonDigest(trendyolInventoryVariantsRereadRules, documents.comparison, before, after) };
  } catch (error) {
    if (!(error instanceof InventoryComparisonError)) throw error;
    return rejectedTrendyolInventoryVariantsReread(error.status, error.issue);
  }
}
