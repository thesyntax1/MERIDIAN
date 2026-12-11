import { inPeriod, matchesChannel, sourceSort } from "../analysis/source";
import type { LedgerBook } from "../ledger/book";
import type { Charge, Sale, StoredRow } from "../ledger/model";
import { eventKey, keyOf, type InputRow } from "../ledger/model";
import { paginate } from "../ledger/view";
import { searchKey } from "../search";
import type { CostStatus, GrowthContext, GrowthOptions } from "./query";

export type CostSale = Omit<StoredRow, "event"> & { event: Sale };
export type CostCharge<Row extends InputRow = StoredRow> = Omit<Row, "event"> & { event: Charge };
export type CostLine = { sale: CostSale; first: CostCharge | null; state: Exclude<CostStatus, "all"> };
// Books are sorted by posting date, so the first booked cost determines whether today's cut has evidence.
export function firstCostRows<Row extends InputRow>(book: LedgerBook<Row>) {
  const costs = new Map<string, CostCharge<Row>>();
  for (const row of book.rows) {
    const { event: e } = row;
    if (e.kind !== "charge" || e.category !== "cogs" || !e.saleId) continue;
    const key = eventKey("sale", e.channel, e.saleId);
    if (!costs.has(key)) costs.set(key, { ...row, event: e });
  }
  return costs;
}
export function costCoverage(book: LedgerBook<StoredRow>, context: GrowthContext, options: GrowthOptions) {
  const costs = firstCostRows(book), { scope } = context;
  const counts = { all: 0, missing: 0, after: 0, costed: 0 };
  let affectedSales = 0;
  const filtered: CostLine[] = [], needle = searchKey(options.q);
  for (const row of book.rows) {
    const { event: e } = row;
    if (e.date > scope.to) break;
    if (e.kind !== "sale" || !matchesChannel(e, scope.channel) || !inPeriod(e.date, scope)) continue;
    const first = costs.get(keyOf(e)) ?? null, state = !first ? "missing" : first.event.date > scope.to ? "after" : "costed";
    counts.all++; counts[state]++;
    if (state !== "costed") affectedSales += e.gross - e.discount;
    if (options.status !== "all" && options.status !== state) continue;
    if (needle && !searchKey(`${e.id} ${e.orderId} ${e.sku} ${e.product} ${e.channel} ${row.origin.file}`).includes(needle)) continue;
    filtered.push({ sale: { ...row, event: e }, first, state });
  }
  filtered.sort((a, b) => sourceSort(a.sale, b.sale));
  return { board: { ...context, kind: "costs" as const, counts, affectedSales: counts.missing || counts.after ? affectedSales : null,
    q: options.q, status: options.status, lines: paginate(filtered, options.page, 12) }, filtered };
}
export type CostBoard = ReturnType<typeof costCoverage>["board"];
