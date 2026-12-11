import { inPeriod, matchesChannel, sourceRecord, sourceSort } from "../analysis/source";
import type { LedgerBook } from "../ledger/book";
import type { StoredRow } from "../ledger/model";
import { calculateProfit, recordedImpact } from "../ledger/profit";
import { paginate } from "../ledger/view";
import type { PlanContext, PlanOptions } from "./query";
import { calendarDays } from "./source";

export function goalAnalysis(book: LedgerBook<StoredRow>, context: PlanContext, opts: PlanOptions) {
  const { scope, cut } = context, range = { from: scope.from, to: cut }, { day } = opts;
  const groups = new Map<string, { count: number; sales: number; net: number; result: number }>();
  const proof = [];
  for (const row of book.rows) {
    const { event: e } = row;
    if (e.date > cut) break;
    if (!inPeriod(e.date, range) || !matchesChannel(e, scope.channel)) continue;
    const impact = recordedImpact(e);
    if (impact === null) continue;
    const d = groups.get(e.date) ?? { count: 0, sales: 0, net: 0, result: 0 };
    d.count++; d.result += impact;
    if (e.kind === "sale" || e.kind === "refund") { d.sales++; d.net += impact; }
    groups.set(e.date, d);
    if (e.date === day) proof.push(sourceRecord(book, row, impact));
  }
  const profit = calculateProfit(book, range, scope.channel).totals;
  let net: number | null = null, result: number | null = null;
  const days = calendarDays(scope).map((date) => {
    const r = groups.get(date), state = r ? "recorded" as const : date > cut ? "planned" as const : "missing" as const;
    const netToday = r?.sales ? r.net : null, resultToday = r?.result ?? null;
    if (netToday !== null) net = (net ?? 0) + netToday;
    if (resultToday !== null) result = (result ?? 0) + resultToday;
    return { date, state, count: r?.count ?? 0, net: netToday, result: resultToday, accumulatedNet: netToday === null ? null : net,
      accumulatedResult: resultToday === null ? null : result };
  });
  proof.sort((a, b) => sourceSort(a.row, b.row));
  const elapsed = days.filter((d) => d.date <= cut).length;
  return { board: { ...context, kind: "goals" as const, day, days, elapsed, left: days.length - elapsed, observed: groups.size,
    basis: { net: net === null ? null : profit.netSales, result: profit.result, missingCost: profit.missingCostLines }, proof: paginate(proof, opts.proofPage, 10) }, proof };
}
export type GoalBoard = ReturnType<typeof goalAnalysis>["board"];
