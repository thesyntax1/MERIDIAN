import { inPeriod, matchesChannel } from "../analysis/source";
import type { SkuAnchor } from "../decision/location";
import type { LedgerBook } from "../ledger/book";
import { compareText, type LedgerRange, type Sale, type StoredRow } from "../ledger/model";
import type { ControlContext, ControlTool } from "./query";

export type ControlSale = Omit<StoredRow, "event"> & { event: Sale };
export const skuKey = ({ channel, sku }: SkuAnchor) => `${channel}:${sku}`;
export type Cohort = "prior" | "recent";
export function splitSales(book: LedgerBook<StoredRow>, { scope, first }: ControlContext) {
  const prior: ControlSale[] = [], recent: ControlSale[] = [];
  for (const row of book.rows) {
    const { event: e } = row;
    if (e.date > scope.to) break;
    if (e.kind !== "sale" || !matchesChannel(e, scope.channel)) continue;
    if (inPeriod(e.date, scope)) recent.push({ ...row, event: e });
    else if (first && inPeriod(e.date, first)) prior.push({ ...row, event: e });
  }
  return { prior, recent };
}
export function tracesBySku(sales: ReturnType<typeof splitSales>) {
  const groups = new Map<string, { focus: SkuAnchor; product: string; prior: ControlSale[]; recent: ControlSale[] }>();
  for (const name of ["prior", "recent"] as const) for (const row of sales[name]) {
    const e = row.event, key = skuKey(e);
    const group = groups.get(key) ?? { focus: { channel: e.channel, sku: e.sku }, product: e.product, prior: [], recent: [] };
    group.product = e.product; group[name].push(row); groups.set(key, group);
  }
  return [...groups.values()].sort((a, b) => compareText(skuKey(a.focus), skuKey(b.focus)));
}
export function salesTotals(rows: readonly ControlSale[]) {
  return rows.reduce((total, { event: e }) => ({ lines: total.lines + 1, units: total.units + e.units, basis: total.basis + (e.gross - e.discount) }), { lines: 0, units: 0, basis: 0 });
}
export function controlSourceDay(book: LedgerBook<StoredRow>, tool: ControlTool, today: string, channel: ControlContext["scope"]["channel"] = "all") {
  return book.rows.findLast(({ event: e }) => e.date <= today && matchesChannel(e, channel) &&
    (tool === "bridge" || tool === "pulse" ? e.kind === "sale" : tool === "expenses" ? e.kind === "charge" : true))?.event.date ?? null;
}
export const exactRatio = (numerator: bigint, denominator: bigint) => (numerator + denominator / 2n) / denominator;
export const unitAverage = (amount: number, units: number) => units ? Number(exactRatio(BigInt(amount), BigInt(units))) : null;
export const safeCents = (n: bigint) => n >= -BigInt(Number.MAX_SAFE_INTEGER) && n <= BigInt(Number.MAX_SAFE_INTEGER);
export const dayState = (day: string, prior: LedgerRange | null): Cohort => prior && inPeriod(day, prior) ? "prior" : "recent";
