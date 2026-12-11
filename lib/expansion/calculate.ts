import { currencies, dayGap, expansionLimits, checks, type ExpansionPlan, type Market } from "./model";

const bp = 10_000n;
const ratioScale = 1_000_000n;
const int = BigInt;
function amount(value: bigint) {
  const result = Number(value);
  if (!Number.isSafeInteger(result)) throw new RangeError("Pazar hesabı güvenli tutar aralığını aştı.");
  return result;
}
function rounded(n: bigint, d: bigint) {
  return amount(n < 0n ? -((-n + d / 2n) / d) : (n + d / 2n) / d);
}
function ceil(n: bigint, d: bigint) { return (n + d - 1n) / d; }
const decimalUnit = (code: keyof typeof currencies) => 10n ** int(currencies[code]);

export type Threshold = { kind: "value"; value: number } | { kind: "beyond"; limit: number } | { kind: "unavailable" };
function threshold(n: bigint, d: bigint, limit: number): Threshold {
  if (d <= 0n) return { kind: "unavailable" };
  const value = ceil(n, d);
  return value > int(limit) ? { kind: "beyond", limit } : { kind: "value", value: amount(value) };
}

export const expenseKeys = ["product", "fee", "ship", "duty", "acquisition", "returns"] as const;
export type Expense = (typeof expenseKeys)[number];
export type Economy = {
  net: number;
  expenses: Record<Expense, number>;
  rounding: number;
  unit: number;
  marginBps: number | null;
  total: number;
  reserve: number;
  returnsBps: number;
  priceFloor: Threshold;
  ordersFloor: Threshold;
};
export type RateState = "same" | "current" | "stale" | "future" | "missing";
export type MarketResult = {
  market: Market;
  rate: RateState;
  normal: Economy | null;
  stress: Economy | null;
  reserve: number | null;
  reviewed: number;
};
export function proofCount(plan: ExpansionPlan, market: Market) {
  return checks.filter((key) => market.proofs[key] !== null && market.proofs[key]!.on <= plan.on).length;
}

function economy(plan: ExpansionPlan, m: Market, stress: boolean): Economy {
  const returnsBps = Math.min(10_000, m.returnBps + (stress ? plan.returnShockBps : 0));
  const keep = bp - int(returnsBps), salesTax = bp + int(m.taxBps);
  // Quote direction is base major units per one sales major unit. No rounding of the stressed rate.
  const fx = int(m.rate?.micros ?? 1_000_000) * decimalUnit(plan.base)
    * (stress && m.currency !== plan.base ? bp - int(plan.rateShockBps) : bp);
  const denominator = ratioScale * decimalUnit(m.currency) * bp * bp * salesTax;
  const priceNet = keep * fx * bp;
  const priceFee = int(m.feeBps) * fx * salesTax;
  const flat = fx * salesTax * bp;
  const prods = int(plan.cost) * denominator;
  const ship = int(m.ship) * flat;
  const duty = int(m.duty) * flat;
  const acquisition = int(m.acquisition) * flat;
  const returns = int(m.returnCost) * int(returnsBps) * fx * salesTax;
  const constant = prods + ship + duty + acquisition + returns;
  const expenseNumerators = { product: prods, fee: int(m.price) * priceFee, ship, duty, acquisition, returns };
  const expenses = Object.fromEntries(expenseKeys.map((key) => [key, rounded(expenseNumerators[key], denominator)])) as Economy["expenses"];
  const slope = priceNet - priceFee;
  const unitNumerator = int(m.price) * slope - constant;
  const unit = rounded(unitNumerator, denominator);
  const net = rounded(int(m.price) * priceNet, denominator);
  const units = int(m.units), launch = int(m.launch) * denominator;
  const reserve = Object.values(expenseNumerators).reduce((sum, n) => sum + n, 0n) * units + launch;
  return {
    net, expenses, unit, returnsBps, rounding: unit - (net - Object.values(expenses).reduce((sum, value) => sum + value, 0)),
    marginBps: net > 0 ? rounded(int(unit) * bp, int(net)) : null,
    total: rounded(unitNumerator * units - launch, denominator),
    reserve: amount(ceil(reserve, denominator)),
    // At the specified volume, including the one-time launch cost. Solve the unrounded inequality.
    priceFloor: threshold(constant * units + launch, slope * units, expansionLimits.price),
    ordersFloor: threshold(launch, unitNumerator, 100_000),
  };
}

export function projectMarket(plan: ExpansionPlan, market: Market): MarketResult {
  const age = market.rate ? dayGap(market.rate.on, plan.on) : null;
  const rate = market.currency === plan.base ? "same" : age === null ? "missing" : age < 0 ? "future" : age > expansionLimits.quoteAge ? "stale" : "current";
  const reviewed = proofCount(plan, market);
  if (rate === "missing" || rate === "future") return { market, rate, reviewed, normal: null, stress: null, reserve: null };
  const normal = economy(plan, market, false), stress = economy(plan, market, true);
  return { market, rate, reviewed, normal, stress, reserve: Math.max(normal.reserve, stress.reserve) };
}

export const rateUsable = (row: MarketResult) => row.rate === "same" || row.rate === "current";
export function marketSignal(row: MarketResult) {
  if (!row.normal || !row.stress) return "unavailable";
  if (row.rate === "stale") return "stale";
  if (row.normal.total <= 0) return "base-shortfall";
  if (row.stress.total <= 0) return "stress-shortfall";
  return "positive";
}
export type Totals = { reserve: number; normal: number; stress: number; units: number };
export type Basket = { rows: MarketResult[]; unresolved: MarketResult[]; duplicates: Market["region"][]; units: number; totals: Totals | null; overUnits: boolean; overBudget: boolean | null; reviewed: number };
const zero = (): Totals => ({ reserve: 0, normal: 0, stress: 0, units: 0 });
function totals(rows: MarketResult[]) {
  return rows.reduce((sum, row) => ({ reserve: sum.reserve + row.reserve!, normal: sum.normal + row.normal!.total, stress: sum.stress + row.stress!.total, units: sum.units + row.market.units }), zero());
}
export function evaluateBasket(plan: ExpansionPlan, results: MarketResult[], selection = plan.selected): Basket {
  const selected = new Set(selection);
  const rows = results.filter(({ market }) => selected.has(market.id));
  const unresolved = rows.filter((row) => !rateUsable(row));
  const units = rows.reduce((sum, row) => sum + row.market.units, 0);
  const counts = new Map<Market["region"], number>();
  for (const { market } of rows) counts.set(market.region, (counts.get(market.region) ?? 0) + 1);
  const duplicates = [...counts].filter(([, count]) => count > 1).map(([region]) => region);
  const combined = unresolved.length || duplicates.length ? null : totals(rows);
  return { rows, unresolved, duplicates, units, totals: combined, overUnits: units > plan.capacity,
    overBudget: combined ? combined.reserve > plan.budget : null, reviewed: rows.reduce((sum, row) => sum + row.reviewed, 0) };
}

/** At most 2^8 choices. Whole scenarios, positive stressed result only, no order or reservation. */
export function proposeBasket(plan: ExpansionPlan, results: MarketResult[]): Totals & { ids: string[] } {
  const options = results.filter((row) => rateUsable(row) && row.stress && row.stress.total > 0).sort((a, b) => a.market.id < b.market.id ? -1 : a.market.id === b.market.id ? 0 : 1);
  let best = { ...zero(), ids: [] as string[] };
  for (let mask = 1; mask < 2 ** options.length; mask++) {
    const choice = options.filter((_, index) => mask & (1 << index));
    // Alternative channels to the same market are not double-counted in the proposed experiment.
    if (new Set(choice.map(({ market }) => market.region)).size < choice.length) continue;
    const sum = totals(choice);
    if (sum.reserve > plan.budget || sum.units > plan.capacity) continue;
    const ids = choice.map(({ market }) => market.id);
    const better = sum.stress > best.stress || (sum.stress === best.stress && (sum.reserve < best.reserve
      || (sum.reserve === best.reserve && (sum.units < best.units || (sum.units === best.units && ids.join(",") < best.ids.join(","))))));
    if (better) best = { ...sum, ids };
  }
  return best;
}

export function rankMarkets(results: MarketResult[]) {
  return [...results].sort((a, b) => {
    const rank = (row: MarketResult) => rateUsable(row) ? 0 : row.rate === "stale" ? 1 : 2;
    return rank(a) - rank(b) || (b.stress?.total ?? 0) - (a.stress?.total ?? 0) || (a.market.id < b.market.id ? -1 : a.market.id === b.market.id ? 0 : 1);
  });
}


export function sensitivityMatrix(plan: ExpansionPlan, market: Market) {
  const points = (shock: number) => [...new Set([0, Math.round(shock / 2), shock])];
  const cuts = market.currency === plan.base ? [0] : points(plan.rateShockBps);
  const returns = points(plan.returnShockBps);
  return { cuts, returns, cells: cuts.map((rateShockBps) => returns.map((returnShockBps) =>
    projectMarket({ ...plan, rateShockBps, returnShockBps }, market).stress?.total ?? null)) };
}
