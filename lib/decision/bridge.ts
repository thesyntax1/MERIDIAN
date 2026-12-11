import type { LedgerBook } from "../ledger/book";
import type { LedgerScope } from "../ledger/contracts";
import { affectsProfit, chargeCategories, chargeLabels, compareText, groupKey, ledgerRules, type LedgerRange, type StoredRow } from "../ledger/model";
import { calculateProfit, type ProfitSku, type ProfitTotals } from "../ledger/profit";
import { paginate } from "../ledger/view";
import { searchKey, searchRank } from "../search";
import { earlierPeriod, periodDays, type DecisionOptions, type SkuAnchor } from "./location";

export const bridgeRules = "SKU-BRIDGE-TRY-1";
export const bridgeParts = [
  { key: "gross", label: "Brüt satış", value: (s: ProfitTotals) => s.gross },
  { key: "discount", label: "Satıcı indirimi", value: (s: ProfitTotals) => -s.discounts || 0 },
  { key: "refund", label: "Net iade etkisi", value: (s: ProfitTotals) => -s.refunds || 0 },
  ...chargeCategories.filter(affectsProfit).map((key) => ({ key, label: chargeLabels[key], value: (s: ProfitTotals) => -s.charges[key] || 0 })),
];
export type SkuPeriods = SkuAnchor & { product: string; current: ProfitSku | null; previous: ProfitSku | null };
export function buildBridge(pair: SkuPeriods, first: LedgerRange | null) {
  const { current, previous } = pair;
  const blocked: "date_boundary" | "no_movement" | "missing_cost" | null = !first ? "date_boundary" : !current || !previous ? "no_movement" : current.missingCostLines || previous.missingCostLines ? "missing_cost" : null;
  const delta = !blocked && current?.result != null && previous?.result != null ? current.result - previous.result : null;
  const rows = bridgeParts.map(({ key, label, value }) => {
    const before = previous ? value(previous) : null, after = current ? value(current) : null;
    return { key, label, before, after, delta: delta !== null && before !== null && after !== null ? after - before : null };
  });
  const ranked = rows.filter(({ delta }) => delta !== null && delta !== 0).sort((a, b) => Math.abs(b.delta!) - Math.abs(a.delta!) || compareText(a.key, b.key));
  return { ...pair, delta, blocked, rows, driver: ranked[0] ?? null };
}
export type SkuBridge = ReturnType<typeof buildBridge>;
export const averageSoldPrice = (row: ProfitSku | null) => row?.soldUnits ? Math.round((row.gross - row.discounts) / row.soldUnits) : null;

export function decisionReport(book: LedgerBook<StoredRow>, scope: LedgerScope, head: number, opts: Pick<DecisionOptions, "q" | "focus" | "page" | "pinned">) {
  const first = earlierPeriod(scope);
  const after = calculateProfit(book, scope, scope.channel).skus;
  const before = first ? calculateProfit(book, first, scope.channel).skus : [];
  const pairs = new Map<string, SkuPeriods>();
  for (const s of before) pairs.set(groupKey(s.channel, s.sku), { sku: s.sku, channel: s.channel, product: s.product, current: null, previous: s });
  for (const s of after) {
    const key = groupKey(s.channel, s.sku);
    pairs.set(key, { sku: s.sku, channel: s.channel, product: s.product, current: s, previous: pairs.get(key)?.previous ?? null });
  }
  const needle = searchKey(opts.q);
  const filtered = [...pairs.values()].map((row) => ({ row, rank: needle ? searchRank(needle, row.product, `${row.sku} ${row.channel}`) : 0 }))
    .filter(({ rank }) => Number.isFinite(rank)).sort((a, b) => a.rank - b.rank || compareText(a.row.sku, b.row.sku) || compareText(a.row.channel, b.row.channel));
  const list = filtered.map(({ row: { current, previous, ...identity } }) => ({ ...identity,
    current: current?.result ?? null, previous: previous?.result ?? null, missingCost: (current?.missingCostLines ?? 0) + (previous?.missingCostLines ?? 0) > 0 }));
  const chosen = opts.focus ? pairs.get(groupKey(opts.focus.channel, opts.focus.sku)) : undefined;
  return { rules: bridgeRules, ledgerRules, scope, head, first, days: periodDays(scope), q: opts.q, pinned: opts.pinned,
    focus: opts.focus, products: paginate(list, opts.page, 12), selected: chosen ? buildBridge(chosen, first) : null, available: pairs.size };
}
export type DecisionView = ReturnType<typeof decisionReport>;
