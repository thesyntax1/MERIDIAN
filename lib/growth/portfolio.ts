import { inPeriod, matchesChannel, sourceRecord, sourceSort } from "../analysis/source";
import type { LedgerBook } from "../ledger/book";
import { compareText, type StoredRow } from "../ledger/model";
import { OrderReadError } from "../ledger/orders";
import { calculateProfit, skuProfitEvidence, type ProfitSku } from "../ledger/profit";
import { paginate } from "../ledger/view";
import { searchKey } from "../search";
import type { GrowthContext, GrowthOptions, Segment } from "./query";

type Band = Exclude<Segment, "all">;
export type PortfolioSku = ProfitSku & { basis: number; segment: Band; share: number | null; cumulative: number | null; rank: number | null };
const bands: readonly Band[] = ["A", "B", "C", "none"];
const stable = (a: ProfitSku, b: ProfitSku) => compareText(a.channel, b.channel) || compareText(a.sku, b.sku);

export function portfolioAnalysis(book: LedgerBook<StoredRow>, context: GrowthContext, options: GrowthOptions) {
  const { scope } = context;
  const { totals, skus, channels } = calculateProfit(book, scope, scope.channel);
  const ordinary = skus.map((r): PortfolioSku => ({ ...r, basis: r.gross - r.discounts, segment: "none", share: null, cumulative: null, rank: null }))
    .sort((a, b) => b.basis - a.basis || stable(a, b));
  const basis = totals.gross - totals.discounts;
  let prior = 0;
  // Equal-revenue products share the same rank and band. A whole tie stays with the band it started in.
  for (let i = 0; i < ordinary.length && ordinary[i].basis > 0;) {
    const value = ordinary[i].basis;
    let end = i + 1;
    while (end < ordinary.length && ordinary[end].basis === value) end++;
    const prior100 = BigInt(prior) * 100n;
    const band = prior100 < BigInt(basis) * 80n ? "A" : prior100 < BigInt(basis) * 95n ? "B" : "C";
    const cumulative = (prior + (end - i) * value) / basis * 100;
    for (let j = i; j < end; j++) Object.assign(ordinary[j], { segment: band, rank: i + 1, share: value / basis * 100, cumulative });
    prior += (end - i) * value;
    i = end;
  }
  const groups = bands.map((band) => ({ band, count: 0, basis: 0, share: null as number | null }));
  const byBand = new Map(groups.map((g) => [g.band, g]));
  for (const r of ordinary) { const g = byBand.get(r.segment)!; g.count++; g.basis += r.basis; }
  for (const g of groups) if (basis) g.share = g.basis / basis * 100;
  const focus = options.sku, selected = focus ? ordinary.find((r) => r.sku === focus.sku && r.channel === focus.channel) ?? null : null;
  if (focus && !selected) throw new OrderReadError(404, "Bu SKU seçili sürüm, kanal ve tarihlerde bulunamadı.");
  const proof = focus ? skuProfitEvidence(book, scope, focus.channel, focus.sku).map(({ row, impact }) => sourceRecord(book, row, impact)).sort((a, b) => sourceSort(a.row, b.row)) : [];
  const query = searchKey(options.q);
  const filtered = ordinary.filter((r) => (options.segment === "all" || r.segment === options.segment) && (!query || searchKey(`${r.product} ${r.sku} ${r.channel}`).includes(query)));
  if (options.portfolioSort === "result") filtered.sort((a, b) => (b.result ?? 0) - (a.result ?? 0) || stable(a, b));
  if (options.portfolioSort === "units") filtered.sort((a, b) => b.soldUnits - a.soldUnits || stable(a, b));
  const soldLines = book.rows.reduce((n, { event }) => n + Number(event.kind === "sale" && matchesChannel(event, scope.channel) && inPeriod(event.date, scope)), 0);
  const unassigned = channels.reduce((n, r) => n + r.overhead, 0);
  const assigned = ordinary.length ? ordinary.reduce((n, r) => n + (r.result ?? 0), 0) : null;
  const summary = { basis: soldLines ? basis : null, skuCount: ordinary.length, soldLines, priced: ordinary.filter((r) => r.basis > 0).length,
    top3: basis ? ordinary.slice(0, 3).reduce((n, r) => n + r.basis, 0) / basis * 100 : null, total: totals.result,
    assigned, unassigned, net: totals.eventCount ? totals.netSales : null, incomplete: ordinary.filter((r) => r.missingCostLines > 0).length };
  return { board: { ...context, kind: "portfolio" as const, summary, groups, q: options.q, segment: options.segment, sort: options.portfolioSort,
    items: paginate(filtered, options.page, 12), selected, proof: paginate(proof, options.proofPage, 12) }, filtered, proof };
}
export type PortfolioBoard = ReturnType<typeof portfolioAnalysis>["board"];
