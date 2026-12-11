import { jsonObject, readTrendyolJson, TrendyolJsonError } from "../ledger/trendyol-json";
import { inventorySha256, type InventoryDocuments, type InventoryFailedStatus, type InventoryIssue, type InventoryLocation,
  type InventoryPageSlot, type readInventoryStock, type trendyolInventoryFiles } from "./trendyol-inventory-packet";
import type { trendyolInventoryPagesFiles } from "./trendyol-inventory-pages";

export const trendyolInventoryComparisonFile = "comparison.json";
export const trendyolInventoryComparisonMaxBytes = 4_096;
export type InventoryCut = "before" | "after";
export type InventoryComparisonDocuments<Documents = InventoryDocuments> = { comparison: string } & Record<InventoryCut, Documents>;

type SourceRow = { contentIndex: number; variantIndex: number } & (
  { document: typeof trendyolInventoryFiles.page } |
  { document: (typeof trendyolInventoryPagesFiles)[InventoryPageSlot]; page: 0 | 1 }
);
export type InventoryComparisonIssue = { document: "comparison" | InventoryLocation["document"]; code: string; cut?: InventoryCut;
  field?: string; sourceIssue?: InventoryIssue; sourceRow?: SourceRow };

type CutTiming = { evidenceSha256: string; scope: { capturedAt: { millis: string } } };
type Stock = ReturnType<typeof readInventoryStock>;
const encoder = new TextEncoder();

export class InventoryComparisonError extends Error {
  constructor(readonly issue: InventoryComparisonIssue, readonly status: InventoryFailedStatus = "blocked") { super(issue.code); }
}

export function stopInventoryComparison(code: string, cut?: InventoryCut, field?: string, sourceRow?: SourceRow): never {
  throw new InventoryComparisonError({ document: "comparison", code, cut, field, ...(sourceRow && { sourceRow }) });
}

export function readInventoryComparisonPins(raw: string, rules: string) {
  if (encoder.encode(raw).byteLength > trendyolInventoryComparisonMaxBytes) {
    throw new InventoryComparisonError({ document: "comparison", code: "file_too_large" }, "invalid_package");
  }
  let parsed: unknown;
  try { parsed = readTrendyolJson(raw); }
  catch (error) {
    if (!(error instanceof TrendyolJsonError)) throw error;
    throw new InventoryComparisonError({ document: "comparison", code: error.code }, "invalid_package");
  }
  const descriptor = jsonObject(parsed);
  if (!descriptor) throw new InventoryComparisonError({ document: "comparison", code: "expected_object" }, "invalid_package");
  if (descriptor.rules !== rules || descriptor.synthetic !== true) stopInventoryComparison("unsupported_scope");
  const pin = (cut: InventoryCut) => {
    const field = `${cut}EvidenceSha256`;
    const digest = descriptor[field];
    if (typeof digest !== "string" || !/^[a-f0-9]{64}$/.test(digest)) stopInventoryComparison("invalid_cut_digest", cut, field);
    return digest;
  };
  return { before: pin("before"), after: pin("after") };
}

export function requireInventoryCutDigest(cut: InventoryCut, digest: string, pin: string) {
  if (digest !== pin) stopInventoryComparison("cut_digest_mismatch", cut, `${cut}EvidenceSha256`);
}

export function inventoryComparisonMode(before: CutTiming, after: CutTiming) {
  if (before.evidenceSha256 === after.evidenceSha256) return "replay";
  if (Number(after.scope.capturedAt.millis) <= Number(before.scope.capturedAt.millis)) {
    stopInventoryComparison("reread_not_later", "after", "capturedAtMillis");
  }
  return "later_observation";
}

/** Compare two controlled observations; a provider timestamp does not date a movement between the cuts. */
export function compareObservedStock(before: Stock, after: Stock, sourceRow?: SourceRow) {
  const quantityDelta = after.quantity - before.quantity;
  const oldTime = before.stockLastModifiedDate, newTime = after.stockLastModifiedDate;
  let stockLastModifiedRelation: "unknown" | "unchanged" | "advanced" = "unknown";
  // A nullable provider date is not a local capture timestamp or evidence of no activity.
  if (oldTime !== null && newTime !== null) {
    if (Number(newTime.millis) < Number(oldTime.millis)) stopInventoryComparison("stock_timestamp_regressed", "after", "stockLastModifiedDate", sourceRow);
    if (newTime.millis === oldTime.millis) {
      if (quantityDelta !== 0) stopInventoryComparison("quantity_changed_at_same_stock_timestamp", "after", "quantity", sourceRow);
      stockLastModifiedRelation = "unchanged";
    } else stockLastModifiedRelation = "advanced";
  }
  return { quantityDelta, stockLastModifiedRelation };
}

export function inventoryComparisonDigest(rules: string, raw: string, before: CutTiming, after: CutTiming) {
  return inventorySha256(JSON.stringify([rules, raw, before.evidenceSha256, after.evidenceSha256]));
}
