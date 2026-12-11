import { averageSoldPrice } from "../decision/bridge";
import type { LedgerBook } from "../ledger/book";
import { affectsProfit, eventKey, isSource, keyOf, ledgerRules, type LedgerRange, type StoredRow } from "../ledger/model";
import { calculateProfit, skuProfitEvidence } from "../ledger/profit";
import type { SkuAnchor } from "../decision/location";
import type { TrialRecord, TrialReview } from "./model";

export function observedSku(book: LedgerBook<StoredRow>, focus: SkuAnchor, dates: LedgerRange) {
  const row = calculateProfit(book, dates, focus.channel).skus.find((x) => x.sku === focus.sku);
  if (!row || row.result === null) return null;
  return { product: row.product, stats: { result: row.result, netSales: row.netSales, sold: row.soldUnits, returned: row.returnedUnits,
    meanPrice: averageSoldPrice(row), costed: row.costedLines, missingCost: row.missingCostLines, movements: row.eventCount } };
}
const ref = (row: StoredRow) => `${keyOf(row.event)}@${row.version}`;
/** Stable evidence identity for the actual SKU, including prior COGS that supplies cost coverage. */
export function basisMaterial(book: LedgerBook<StoredRow>, focus: SkuAnchor, dates: LedgerRange) {
  const proof = skuProfitEvidence(book, dates, focus.channel, focus.sku);
  const sales = new Set(proof.map(({ sale }) => keyOf(sale.event)));
  const ids = new Set(proof.flatMap(({ row, sale }) => [ref(row), ref(sale)]));
  for (const row of book.rows) {
    const { event } = row;
    if (event.date > dates.to) break;
    if (event.kind === "charge" && event.category === "cogs" && event.saleId && sales.has(eventKey("sale", event.channel, event.saleId))) ids.add(ref(row));
  }
  return [...ids].sort();
}
export function trialReview(record: TrialRecord, book: LedgerBook<StoredRow>, version: number, today: string, hasChangedBasis: () => boolean): TrialReview {
  const { basis, window, baseline } = record;
  if (today < window.review) return { state: "window_open" };
  const through = book.rows.findLast(({ event }) => event.date <= today && event.channel === basis.channel && isSource(event) && (event.kind !== "charge" || affectsProfit(event.category)))?.event.date ?? null;
  if (!through || through < window.to) return { state: "source_short", through, version };
  const observed = observedSku(book, basis, window)?.stats ?? null;
  const comparison = hasChangedBasis() ? "basis_changed" : !observed ? "no_movement" : baseline.missingCost || observed.missingCost ? "missing_cost" : "observed";
  return { state: "ready", preview: { version, rules: ledgerRules, assessedOn: today, sourceThrough: through, result: observed, comparison,
    delta: comparison === "observed" && observed ? observed.result - baseline.result : null } };
}
