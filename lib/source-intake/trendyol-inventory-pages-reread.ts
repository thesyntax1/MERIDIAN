import {
  compareObservedStock, InventoryComparisonError, inventoryComparisonDigest, inventoryComparisonMode,
  readInventoryComparisonPins, requireInventoryCutDigest, stopInventoryComparison as stop,
  type InventoryComparisonDocuments, type InventoryComparisonIssue, type InventoryCut,
} from "./trendyol-inventory-comparison";
import { InventoryError, type InventoryFailedStatus } from "./trendyol-inventory-packet";
import { verifyTrendyolInventoryPages, type InventoryPagesDocuments } from "./trendyol-inventory-pages";

export const trendyolInventoryPagesRereadRules = "MERIDIAN-TRENDYOL-INVENTORY-PAGES-REREAD-1";
export type InventoryPagesRereadDocuments = InventoryComparisonDocuments<InventoryPagesDocuments>;
const base = { rules: trendyolInventoryPagesRereadRules, authorizesIntake: false, catalogCompletenessProven: false,
  physicalStockProven: false, stockFreshnessProven: false } as const;

type VerifiedCut = ReturnType<typeof verifyTrendyolInventoryPages>;

export function rejectedTrendyolInventoryPagesReread(status: InventoryFailedStatus, issue: InventoryComparisonIssue) {
  return { ...base, status, comparison: null, issue };
}

function verified(documents: InventoryPagesDocuments, cut: InventoryCut, pin: string): VerifiedCut {
  let result: VerifiedCut;
  try { result = verifyTrendyolInventoryPages(documents); }
  catch (error) {
    if (!(error instanceof InventoryError)) throw error;
    throw new InventoryComparisonError({ document: "comparison", code: "cut_not_verified", cut, sourceIssue: error.issue }, error.status);
  }
  requireInventoryCutDigest(cut, result.evidenceSha256, pin);
  return result;
}

const cutView = ({ scope, evidenceSha256 }: VerifiedCut) => ({ capturedAt: scope.capturedAt, evidenceSha256 });

/** Compare two verified T15 cuts. Page location is evidence, never product identity or a stock change. */
export function checkTrendyolInventoryPagesReread(documents: InventoryPagesRereadDocuments) {
  try {
    const pins = readInventoryComparisonPins(documents.comparison, trendyolInventoryPagesRereadRules);
    const before = verified(documents.before, "before", pins.before);
    const after = verified(documents.after, "after", pins.after);
    if (before.scope.sellerId !== after.scope.sellerId) stop("reread_scope_mismatch", "after", "sellerId");
    const laterByProduct = new Map(after.products.map((row) => [row.product.contentId, row]));
    // Each cut already has exactly two unique, controlled products. Match both to prove equal scope.
    const pairs = before.products.map((row) => {
      const later = laterByProduct.get(row.product.contentId);
      if (!later) stop("reread_scope_mismatch", "after", "contentId");
      for (const field of ["productMainId", "variantId", "barcode"] as const) {
        if (row.product[field] !== later.product[field]) stop("reread_scope_mismatch", "after", field, later.observation.sourceRow);
      }
      return { before: row.observation, after: later.observation };
    });
    const mode = inventoryComparisonMode(before, after);
    const products = pairs.map((pair) => {
      const difference = compareObservedStock(pair.before, pair.after, pair.after.sourceRow);
      return { ...pair, pageChanged: pair.before.sourceRow.page !== pair.after.sourceRow.page,
        quantityChanged: difference.quantityDelta !== 0, ...difference };
    });
    return { ...base, status: "synthetic_pass" as const, comparison: { mode, before: cutView(before), after: cutView(after), products },
      evidenceSha256: inventoryComparisonDigest(trendyolInventoryPagesRereadRules, documents.comparison, before, after) };
  } catch (error) {
    if (!(error instanceof InventoryComparisonError)) throw error;
    return rejectedTrendyolInventoryPagesReread(error.status, error.issue);
  }
}
