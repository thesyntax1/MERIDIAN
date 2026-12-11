import { sourceRecord, sourceSort } from "../analysis/source";
import { addDays } from "../commerce";
import type { LedgerBook } from "../ledger/book";
import { compareText, eventKey, keyOf, type Charge, type StoredRow } from "../ledger/model";
import { OrderReadError } from "../ledger/orders";
import { paginate } from "../ledger/view";
import { searchKey } from "../search";
import type { ControlContext, ControlOptions } from "./query";
import { salesTotals, skuKey, splitSales, tracesBySku, unitAverage, type Cohort, type ControlSale } from "./source";

type Cost = Omit<StoredRow, "event"> & { event: Charge };
export type PulseState = "ready" | "late" | "missing" | "pending";
function summarize(rows: readonly ControlSale[], inspect: (r: ControlSale) => { state: PulseState; onTime: Cost[]; later: Cost[] }) {
  const totals = salesTotals(rows), states = { ready: 0, late: 0, missing: 0, pending: 0 };
  let observed = 0, costRecords = 0, outside = 0;
  for (const r of rows) {
    const c = inspect(r); states[c.state]++; outside += c.later.length;
    for (const x of c.onTime) { costRecords++; observed += x.event.amount; }
  }
  const unitCost = totals.lines && states.ready === totals.lines ? unitAverage(observed, totals.units) : null, unitSales = unitAverage(totals.basis, totals.units);
  return { ...totals, states, costRecords, outside, observed: costRecords ? observed : null, unitCost, unitSales,
    spread: unitCost !== null && unitSales !== null ? unitSales - unitCost : null };
}
export function costPulse(book: LedgerBook<StoredRow>, ctx: ControlContext, opts: ControlOptions) {
  const sales = splitSales(book, ctx), groups = tracesBySku(sales), keys = new Set([...sales.prior, ...sales.recent].map(({ event }) => keyOf(event)));
  const costs = new Map<string, Cost[]>();
  for (const row of book.rows) {
    const e = row.event;
    if (e.date > ctx.through) break;
    if (e.kind !== "charge" || e.category !== "cogs" || !e.saleId) continue;
    const k = eventKey("sale", e.channel, e.saleId);
    if (!keys.has(k)) continue;
    const list = costs.get(k) ?? []; list.push({ ...row, event: e }); costs.set(k, list);
  }
  function inspect(r: ControlSale) {
    const deadline = addDays(r.event.date, opts.age), related = costs.get(keyOf(r.event)) ?? [];
    const onTime = related.filter(({ event }) => event.date <= deadline), later = related.filter(({ event }) => event.date > deadline);
    const state: PulseState = deadline > ctx.through ? "pending" : onTime.length ? "ready" : later.length ? "late" : "missing";
    return { state, onTime, later, deadline };
  }
  const rows = groups.map(({ focus, product, prior, recent }) => {
    const before = summarize(prior, inspect), after = summarize(recent, inspect), delta = before.unitCost === null || after.unitCost === null ? null : after.unitCost - before.unitCost;
    const state = !before.lines || !after.lines ? "unpaired" as const : delta === null ? "review" as const : delta > 0 ? "rise" as const : delta < 0 ? "fall" as const : "stable" as const;
    return { focus, product, before, after, delta, state };
  }).sort((a, b) => Number(b.delta !== null) - Number(a.delta !== null) || Math.abs(b.delta ?? 0) - Math.abs(a.delta ?? 0) || compareText(skuKey(a.focus), skuKey(b.focus)));
  const selected = opts.sku ? rows.find((r) => skuKey(r.focus) === skuKey(opts.sku!)) ?? null : null;
  if (opts.sku && !selected) throw new OrderReadError(404, "Bu kanal–SKU iki maliyet döneminde bulunamadı.");
  const needle = searchKey(opts.q), filtered = rows.filter((r) => (opts.pulseFilter === "all" || r.state === opts.pulseFilter) && (!needle || searchKey(`${r.focus.channel} ${r.focus.sku} ${r.product}`).includes(needle)));
  const proof = selected ? (["prior", "recent"] as const).flatMap((cohort) => sales[cohort].filter(({ event }) => skuKey(event) === skuKey(selected.focus)).flatMap((r) => {
    const { state, onTime, later, deadline } = inspect(r);
    const withWindow = (raw: StoredRow, label: PulseState | "included" | "outside", cohort: Cohort) => ({ ...sourceRecord(book, raw), state: label, deadline, cohort });
    return [withWindow(r, state, cohort), ...onTime.map((x) => withWindow(x, "included", cohort)), ...later.map((x) => withWindow(x, "outside", cohort))];
  })).sort((a, b) => sourceSort(a.row, b.row)) : [];
  const counts = { rise: 0, fall: 0, stable: 0, review: 0, unpaired: 0 };
  for (const r of rows) counts[r.state]++;
  return { kind: "pulse" as const, board: { ...ctx, kind: "pulse" as const, q: opts.q, filter: opts.pulseFilter, age: opts.age, selected, counts,
    before: summarize(sales.prior, inspect), after: summarize(sales.recent, inspect), items: paginate(filtered, opts.page, 12), proof: paginate(proof, opts.proofPage, 10) }, filtered, proof };
}
export type CostPulseBoard = ReturnType<typeof costPulse>["board"];
