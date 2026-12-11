import {
  compareObservedStock, InventoryComparisonError, inventoryComparisonDigest, inventoryComparisonMode,
  readInventoryComparisonPins, requireInventoryCutDigest, stopInventoryComparison as stop,
  type InventoryComparisonDocuments as InventoryRereadDocuments, type InventoryComparisonIssue, type InventoryCut,
} from "./trendyol-inventory-comparison";
import { checkTrendyolInventory, type InventoryDocuments } from "./trendyol-inventory";
import type { InventoryFailedStatus } from "./trendyol-inventory-packet";

export const trendyolInventoryRereadRules = "MERIDIAN-TRENDYOL-INVENTORY-REREAD-1";
export { trendyolInventoryComparisonFile as trendyolInventoryRereadFile, trendyolInventoryComparisonMaxBytes as trendyolInventoryRereadMaxBytes,
  type InventoryComparisonDocuments as InventoryRereadDocuments, type InventoryCut } from "./trendyol-inventory-comparison";

type VerifiedCut = Extract<ReturnType<typeof checkTrendyolInventory>, { status: "synthetic_pass" }>;

const base = { rules: trendyolInventoryRereadRules, authorizesIntake: false, catalogCompletenessProven: false,
  physicalStockProven: false, stockFreshnessProven: false } as const;

export function rejectedTrendyolInventoryReread(status: InventoryFailedStatus, issue: InventoryComparisonIssue) {
  return { ...base, status, comparison: null, issue };
}

function verified(documents: InventoryDocuments, cut: InventoryCut, expectedDigest: string): VerifiedCut {
  const result = checkTrendyolInventory(documents);
  if (result.status !== "synthetic_pass") {
    throw new InventoryComparisonError({ document: "comparison", code: "cut_not_verified", cut, sourceIssue: result.issue }, result.status);
  }
  requireInventoryCutDigest(cut, result.evidenceSha256, expectedDigest);
  return result;
}

function summary(cut: VerifiedCut) {
  const { quantity, capturedAt, stockLastModifiedDate, origin } = cut.observation;
  return { quantity, capturedAt, stockLastModifiedDate, sourceRow: origin, evidenceSha256: cut.evidenceSha256 };
}

/** Compare two independently checked observations without asserting current or physical stock. */
export function checkTrendyolInventoryReread(documents: InventoryRereadDocuments) {
  try {
    const pins = readInventoryComparisonPins(documents.comparison, trendyolInventoryRereadRules);
    const before = verified(documents.before, "before", pins.before);
    const after = verified(documents.after, "after", pins.after);
    for (const field of ["sellerId", "contentId", "productMainId", "variantId", "barcode"] as const) {
      if (before.scope[field] !== after.scope[field]) stop("reread_scope_mismatch", "after", field);
    }
    const mode = inventoryComparisonMode(before, after);
    const beforeView = summary(before), afterView = summary(after);
    return { ...base, status: "synthetic_pass" as const, comparison: {
      mode, before: beforeView, after: afterView, ...compareObservedStock(beforeView, afterView),
    }, evidenceSha256: inventoryComparisonDigest(trendyolInventoryRereadRules, documents.comparison, before, after) };
  } catch (error) {
    if (!(error instanceof InventoryComparisonError)) throw error;
    return rejectedTrendyolInventoryReread(error.status, error.issue);
  }
}
