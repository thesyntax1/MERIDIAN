import { inPeriod, matchesChannel, sourceSort } from "../analysis/source";
import { addDays } from "../commerce";
import { periodDays } from "../decision/location";
import type { LedgerBook } from "../ledger/book";
import type { LedgerScope } from "../ledger/contracts";
import { compareText, type LedgerRange, type Sale, type StoredRow } from "../ledger/model";
import { recordedImpact } from "../ledger/profit";
import type { PlanTool } from "./query";

export type PlanSale = Omit<StoredRow, "event"> & { event: Sale };
export function salesIn(book: LedgerBook<StoredRow>, scope: LedgerScope): PlanSale[] {
  return book.rows.flatMap((r) => r.event.kind === "sale" && inPeriod(r.event.date, scope) && matchesChannel(r.event, scope.channel) ? [{ ...r, event: r.event }] : []);
}
export function planningSourceDay(book: LedgerBook<StoredRow>, tool: PlanTool, today: string, channel: LedgerScope["channel"] = "all") {
  return book.rows.findLast(({ event }) => matchesChannel(event, channel) && (tool === "goals" ? event.date <= today && recordedImpact(event) !== null : event.kind === "sale"))?.event.date ?? null;
}
export const calendarDays = (range: LedgerRange) => Array.from({ length: periodDays(range) }, (_, i) => addDays(range.from, i));
export const weekday = (day: string) => (new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7;
export const saleSort = (a: StoredRow, b: StoredRow) => sourceSort(a, b);
const key = ({ channel, sku }: Sale) => `${channel}:${sku}`;
export const orderKey = ({ channel, orderId }: Sale) => `${channel}:${orderId}`;
export function planCatalog(rows: readonly PlanSale[]) {
  const map = new Map<string, Pick<Sale, "sku" | "channel" | "product"> & { lines: number; last: string }>();
  for (const { event: e } of rows) {
    const k = key(e), old = map.get(k);
    if (old) { old.lines++; old.last = e.date; old.product = e.product; }
    else map.set(k, { sku: e.sku, channel: e.channel, product: e.product, lines: 1, last: e.date });
  }
  return { count: map.size, items: [...map.values()].sort((a, b) => b.lines - a.lines || compareText(a.channel, b.channel) || compareText(a.sku, b.sku)).slice(0, 40) };
}
export type PlanCatalog = ReturnType<typeof planCatalog>;
