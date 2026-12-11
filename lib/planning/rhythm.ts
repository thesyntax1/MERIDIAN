import { sourceRecord } from "../analysis/source";
import type { LedgerBook } from "../ledger/book";
import type { StoredRow } from "../ledger/model";
import { OrderReadError } from "../ledger/orders";
import { paginate } from "../ledger/view";
import type { PlanContext, PlanOptions, RhythmMetric } from "./query";
import { calendarDays, orderKey, planCatalog, salesIn, saleSort, weekday, type PlanSale } from "./source";

const measures = (sales: readonly PlanSale[]) => ({ lines: sales.length, units: sales.reduce((n, r) => n + r.event.units, 0),
  sales: sales.reduce((n, r) => n + r.event.gross - r.event.discount, 0), orders: new Set(sales.map(({ event }) => orderKey(event))).size });
export type RhythmDay = { date: string; weekday: number; state: "recorded" | "other" | "missing"; totals: ReturnType<typeof measures> | null };
export const rhythmValue = (day: RhythmDay, metric: RhythmMetric) => day.totals?.[metric] ?? null;
export function rhythmAnalysis(book: LedgerBook<StoredRow>, context: PlanContext, opts: PlanOptions) {
  const { scope } = context, { sku, day, metric } = opts;
  const sales = salesIn(book, scope);
  const name = sku ? book.rows.findLast(({ event: e }) => e.kind === "sale" && e.sku === sku && e.channel === scope.channel && e.date <= scope.to)?.event : null;
  if (sku && name?.kind !== "sale") throw new OrderReadError(404, "Bu SKU seçili kanalın defter kesiminde bulunamadı.");
  const dates = new Map<string, { matches: PlanSale[] }>();
  const matched: PlanSale[] = [];
  for (const row of sales) {
    const e = row.event, list = dates.get(e.date) ?? { matches: [] };
    if (!sku || e.sku === sku) { list.matches.push(row); matched.push(row); }
    dates.set(e.date, list);
  }
  const days: RhythmDay[] = calendarDays(scope).map((date) => {
    const r = dates.get(date), totals = r?.matches.length ? measures(r.matches) : null;
    return { date, weekday: weekday(date), state: totals ? "recorded" : r ? "other" : "missing", totals };
  });
  const groups = Array.from({ length: 7 }, (_, i) => {
    const occurrences = days.filter((d) => d.weekday === i);
    const values = occurrences.flatMap((d) => d.totals ? [d.totals[metric]] : []);
    return { weekday: i, observed: values.length, possible: occurrences.length, mean: values.length ? values.reduce((n, v) => n + v, 0) / values.length : null };
  });
  const peak = days.reduce<RhythmDay | null>((best, cur) => cur.totals && (!best?.totals || cur.totals[metric] > best.totals[metric]) ? cur : best, null);
  const proof = day ? (dates.get(day)?.matches ?? []).map((r) => sourceRecord(book, r, r.event.gross - r.event.discount)).sort((a, b) => saleSort(a.row, b.row)) : [];
  return { board: { ...context, kind: "rhythm" as const, metric, sku, product: name?.kind === "sale" ? name.product : null, catalog: planCatalog(sales), day,
    days, groups, peak: peak?.date ?? null, totals: matched.length ? measures(matched) : null, observed: days.filter((d) => d.state === "recorded").length,
    other: days.filter((d) => d.state === "other").length, proof: paginate(proof, opts.proofPage, 10) }, proof };
}
export type RhythmBoard = ReturnType<typeof rhythmAnalysis>["board"];
