import { addDays } from "../commerce";
import { compareText } from "../ledger/model";
import { estimate } from "./forecast";
import { historyDays, maxForecastDays, stockRules, type Demand, type Incoming, type PlanInputs, type PlanRow, type Settings, type Stock, type StockPlan } from "./model";

type Supply = { within: number; overdue: number; later: number; byDate: Map<string, number> };
function supplyFor(asOf: string, through: string, records: Incoming[]): Supply {
  const result: Supply = { within: 0, overdue: 0, later: 0, byDate: new Map() };
  for (const { eta, units } of records) {
    if (eta <= asOf) result.overdue += units;
    else if (eta > through) result.later += units;
    else {
      result.within += units;
      result.byDate.set(eta, (result.byDate.get(eta) ?? 0) + units);
    }
  }
  return result;
}

function groupBySku<T extends { sku: string }>(rows: T[]) {
  const groups = new Map<string, T[]>();
  for (const row of rows) {
    let group = groups.get(row.sku);
    if (!group) { group = []; groups.set(row.sku, group); }
    group.push(row);
  }
  return groups;
}

/** Rank by timing, then shortage; this is a cash-priority heuristic, not profit optimization. */
const priority = (a: PlanRow, b: PlanRow) => Number(a.firstShort === null) - Number(b.firstShort === null)
  || compareText(a.firstShort ?? "", b.firstShort ?? "")
  || (b.earlyShort ?? 0) - (a.earlyShort ?? 0)
  || (b.afterArrivalNeed ?? 0) - (a.afterArrivalNeed ?? 0)
  || compareText(a.sku, b.sku);
const packCeil = (units: number, pack: number) => Math.ceil(units / pack) * pack;

export function buildStockPlan(stock: Stock[], asOf: string, input: PlanInputs, settings: Settings): StockPlan {
  const historyFrom = addDays(asOf, 1 - historyDays);
  const dates = Array.from({ length: historyDays }, (_, offset) => addDays(historyFrom, offset));
  const daily = groupBySku(input.demand.filter((d) => d.date >= historyFrom && d.date <= asOf));
  const incoming = groupBySku(input.incoming);
  const rules = new Map(input.policy.map((policy) => [policy.sku, policy]));
  const rows = stock.map((item): PlanRow => {
    const { sku, unitCost, lead, onHand } = item;
    const arrivalDay = Math.max(1, lead), horizon = arrivalDay + settings.reviewDays - 1;
    const arrival = addDays(asOf, arrivalDay), through = addDays(asOf, horizon);
    const policy = rules.get(sku) ?? { sku, pack: 1, minimum: 1 };
    const orders = incoming.get(sku) ?? [];
    const supply = supplyFor(asOf, through, orders);
    const observations = new Map<string, Demand>((daily.get(sku) ?? []).map((d) => [d.date, d]));
    const series: number[] = [];
    const coverageGaps: PlanRow["coverageGaps"] = [];
    let missingDays = 0, censoredDays = 0, coveragePattern = "";
    for (const date of dates) {
      const day = observations.get(date);
      if (!day) { coveragePattern += "m"; missingDays++; if (coverageGaps.length < 8) coverageGaps.push({ date, kind: "missing" }); }
      else if (!day.observed) { coveragePattern += "c"; censoredDays++; if (coverageGaps.length < 8) coverageGaps.push({ date, kind: "censored" }); }
      else { coveragePattern += "o"; series.push(day.units); }
    }
    const dataAvailable = series.length === historyDays;
    const common = { ...item, policy, arrival, horizon, observedDays: series.length, missingDays, censoredDays, coveragePattern, coverageGaps, orders, dataAvailable, incomingWithin: supply.within, overdue: supply.overdue, incomingLater: supply.later };
    if (!dataAvailable || horizon > maxForecastDays) return {
      ...common, state: !dataAvailable ? "incomplete" : "long_horizon", estimate: null, firstShort: null,
      earlyShort: null, afterArrivalNeed: null, suggested: null, quote: null, funded: null, spend: 0, unfilled: null,
    };
    const { expected, buffered, ...metrics } = estimate(series, horizon, settings.percentile);
    let available = onHand, early = 0, need = 0;
    let firstShort: string | null = null;
    const days = buffered.map((demand, i) => {
      const date = addDays(asOf, i + 1);
      available += supply.byDate.get(date) ?? 0;
      const short = Math.max(0, demand - available);
      if (short && !firstShort) firstShort = date;
      if (i + 1 < arrivalDay) early = Math.max(early, short);
      else need = Math.max(need, short - early);
      return { date, expected: expected[i], buffered: demand, available, short };
    });
    // Before-arrival demand cannot be recaptured by an order placed at the stock cut. Treat this early gap as lost sales, not backlog.
    const suggested = need ? packCeil(Math.max(need, policy.minimum), policy.pack) : 0;
    const fullCost = unitCost * suggested;
    const quote = !suggested || (unitCost > 0 && Number.isSafeInteger(fullCost)) ? fullCost : null;
    const state = early > 0 ? "early_risk" : suggested > 0 ? "reorder" : series.every((n) => n === 0) ? "no_demand"
      : metrics.dailyRate > 0 && onHand / metrics.dailyRate > Math.max(60, horizon * 2) ? "excess" : "covered";
    return { ...common, state, estimate: { ...metrics, bufferedDemand: buffered[buffered.length - 1], days }, firstShort, earlyShort: early,
      afterArrivalNeed: need, suggested, quote, funded: 0, spend: 0, unfilled: need };
  }).sort(priority);

  let remaining = settings.budget;
  // Early-risk rows take priority by first deficit, but MOQ and pack constraints are never bypassed.
  for (const row of rows) {
    if (!row.suggested || !row.unitCost) continue;
    const { pack, minimum } = row.policy;
    const affordableUnits = Math.floor(remaining / row.unitCost);
    const funded = Math.min(row.suggested, Math.floor(affordableUnits / pack) * pack);
    if (funded < packCeil(minimum, pack)) continue;
    row.funded = funded;
    row.spend = funded * row.unitCost;
    row.unfilled = Math.max(0, row.afterArrivalNeed! - funded);
    remaining -= row.spend;
  }
  return {
    rules: stockRules, asOf, historyFrom, settings,
    ignoredDemandRows: input.demand.length - [...daily.values()].reduce((sum, values) => sum + values.length, 0), rows,
    totals: {
      affected: rows.length, unforecastable: rows.filter((p) => p.estimate === null).length,
      needsOrder: rows.filter((p) => (p.suggested ?? 0) > 0).length, earlyRisk: rows.filter((p) => (p.earlyShort ?? 0) > 0).length,
      unpriced: rows.filter((p) => (p.suggested ?? 0) > 0 && p.unitCost === 0).length,
      overdueSkus: rows.filter((p) => p.overdue > 0).length,
      fundedCount: rows.filter((p) => (p.funded ?? 0) > 0).length, spend: settings.budget - remaining, remaining,
    },
  };
}
