import { sourceRecord, sourceSort } from "../analysis/source";
import type { LedgerBook } from "../ledger/book";
import { compareText, type StoredRow } from "../ledger/model";
import { OrderReadError } from "../ledger/orders";
import { paginate } from "../ledger/view";
import { searchKey } from "../search";
import type { ControlContext, ControlOptions } from "./query";
import { dayState, exactRatio, safeCents, salesTotals, skuKey, splitSales, tracesBySku, unitAverage } from "./source";

export const bridgeParts = ["volume", "mix", "price", "entered", "exited"] as const;
export type SalesPart = typeof bridgeParts[number];
const amounts = (r: { basis: number; units: number }) => r.units ? r.basis : null;

export function salesBridge(book: LedgerBook<StoredRow>, ctx: ControlContext, opts: ControlOptions) {
  const sales = splitSales(book, ctx), groups = tracesBySku(sales);
  const compare = !!ctx.first && sales.prior.length > 0 && sales.recent.length > 0;
  let oldMatch = 0, newMatch = 0, oldUnits = 0, newUnits = 0, added = 0, removed = 0, counter = 0n, matched = 0;
  const rows = groups.map(({ focus, product, prior, recent }) => {
    const before = salesTotals(prior), after = salesTotals(recent), state = before.lines && after.lines ? "both" as const : after.lines ? "entered" as const : "exited" as const;
    let mixUnits: number | null = null, priceEffect: number | null = null;
    if (state === "both") {
      const reference = exactRatio(BigInt(before.basis) * BigInt(after.units), BigInt(before.units)), m = reference - BigInt(before.basis), p = BigInt(after.basis) - reference;
      if (safeCents(m) && safeCents(p) && safeCents(reference)) { mixUnits = Number(m); priceEffect = Number(p); }
      oldMatch += before.basis; newMatch += after.basis; oldUnits += before.units; newUnits += after.units; counter += reference; matched++;
    } else if (state === "entered") added += after.basis;
    else removed += before.basis;
    return { focus, product, state, before: { ...before, unit: unitAverage(before.basis, before.units) }, after: { ...after, unit: unitAverage(after.basis, after.units) },
      delta: compare ? after.basis - before.basis : null, mixUnits, priceEffect };
  }).sort((a, b) => Math.abs(b.delta ?? (b.after.basis || b.before.basis)) - Math.abs(a.delta ?? (a.after.basis || a.before.basis)) || compareText(skuKey(a.focus), skuKey(b.focus)));
  const before = salesTotals(sales.prior), after = salesTotals(sales.recent);
  const baseAtNewUnits = oldUnits ? exactRatio(BigInt(oldMatch) * BigInt(newUnits), BigInt(oldUnits)) : 0n;
  const raw = [baseAtNewUnits - BigInt(oldMatch), counter - baseAtNewUnits, BigInt(newMatch) - counter, BigInt(added), -BigInt(removed)];
  // Even an extreme but valid ledger can imply a counterfactual beyond exact JSON integers. Keep actuals, not an inexact bridge.
  const magnitude = raw.reduce((s, v) => s + (v < 0n ? -v : v), BigInt(before.basis));
  const issue = !ctx.first ? "boundary" as const : !before.lines || !after.lines ? "no_sales" as const : !safeCents(magnitude) ? "range" as const : null;
  const effects = issue ? [] : bridgeParts.map((key, i) => ({ key, amount: Number(raw[i]) }));
  const driver = effects.slice().filter((r) => r.amount !== 0).sort((a, b) => Math.abs(b.amount) - Math.abs(a.amount))[0] ?? null;
  const selected = opts.sku ? rows.find((r) => skuKey(r.focus) === skuKey(opts.sku!)) ?? null : null;
  if (opts.sku && !selected) throw new OrderReadError(404, "Bu kanal–SKU iki satış döneminde bulunamadı.");
  const proof = selected ? [...sales.prior, ...sales.recent].filter(({ event }) => skuKey(event) === skuKey(selected.focus)).sort(sourceSort)
    .map((row) => ({ ...sourceRecord(book, row), cohort: dayState(row.event.date, ctx.first) })) : [];
  const needle = searchKey(opts.q);
  const filtered = rows.filter((r) => (opts.bridgeFilter === "all" || r.state === opts.bridgeFilter) && (!needle || searchKey(`${r.product} ${r.focus.sku} ${r.focus.channel}`).includes(needle)));
  return { kind: "bridge" as const, board: { ...ctx, kind: "bridge" as const, q: opts.q, filter: opts.bridgeFilter,
    before: { ...before, amount: amounts(before), days: new Set(sales.prior.map(({ event }) => event.date)).size }, after: { ...after, amount: amounts(after), days: new Set(sales.recent.map(({ event }) => event.date)).size },
    matched, entered: rows.filter((r) => r.state === "entered").length, exited: rows.filter((r) => r.state === "exited").length,
    delta: before.lines && after.lines ? after.basis - before.basis : null, effects, driver, issue, selected, items: paginate(filtered, opts.page, 12), proof: paginate(proof, opts.proofPage, 10) }, filtered, proof };
}
export type SalesBridgeBoard = ReturnType<typeof salesBridge>["board"];
