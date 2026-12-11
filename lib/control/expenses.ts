import { inPeriod, matchesChannel, sourceRecord, sourceSort } from "../analysis/source";
import type { LedgerBook } from "../ledger/book";
import { affectsProfit, chargeCategories, chargeLabels, type Charge, type StoredRow } from "../ledger/model";
import { paginate } from "../ledger/view";
import { searchKey } from "../search";
import type { ControlContext, ControlOptions } from "./query";

type ChargeRow = Omit<StoredRow, "event"> & { event: Charge };
const tally = () => ({ count: 0, net: 0, booked: 0, credits: 0, linked: 0, unassigned: 0 });
function add(t: ReturnType<typeof tally>, e: Charge) {
  t.count++; t.net += e.amount; t.booked += Math.max(0, e.amount); t.credits += Math.max(0, -e.amount);
  if (e.saleId) t.linked += e.amount; else t.unassigned += e.amount;
}
export function expenseAtlas(book: LedgerBook<StoredRow>, ctx: ControlContext, opts: ControlOptions) {
  const { scope } = ctx, profit = tally(), cashOnly = tally();
  const groups = chargeCategories.map((category) => ({ category, affects: affectsProfit(category), ...tally() }));
  const byCategory = new Map(groups.map((g) => [g.category, g]));
  const needle = searchKey(opts.q);
  const rows = [];
  for (const raw of book.rows) {
    const e = raw.event;
    if (e.date > scope.to) break;
    if (e.kind !== "charge" || !inPeriod(e.date, scope) || !matchesChannel(e, scope.channel)) continue;
    const affects = affectsProfit(e.category), group = byCategory.get(e.category)!;
    add(group, e); add(affects ? profit : cashOnly, e);
    if ((opts.category !== "all" && e.category !== opts.category) || (opts.link === "linked" && !e.saleId) || (opts.link === "unassigned" && (!affects || e.saleId)) || (opts.link === "cash_only" && affects)) continue;
    const row: ChargeRow = { ...raw, event: e }, source = sourceRecord(book, row);
    if (needle && !searchKey(`${e.id} ${e.channel} ${chargeLabels[e.category]} ${source.sale?.sku ?? ""} ${source.sale?.product ?? ""} ${e.saleId ?? ""} ${row.origin.file}`).includes(needle)) continue;
    rows.push({ ...source, row, affects });
  }
  rows.sort((a, b) => (opts.sort === "amount" ? Math.abs(b.row.event.amount) - Math.abs(a.row.event.amount) : 0) || sourceSort(a.row, b.row));
  groups.sort((a, b) => Number(b.affects) - Number(a.affects) || b.booked - a.booked || chargeCategories.indexOf(a.category) - chargeCategories.indexOf(b.category));
  const top = groups.find((r) => r.affects && r.booked > 0) ?? null;
  return { kind: "expenses" as const, board: { ...ctx, kind: "expenses" as const, q: opts.q, category: opts.category, sort: opts.sort, link: opts.link, groups, profit, cashOnly,
    top: top ? { category: top.category, share: top.booked / profit.booked * 100 } : null, items: paginate(rows, opts.page, 12) }, filtered: rows };
}
export type ExpenseAtlasBoard = ReturnType<typeof expenseAtlas>["board"];
