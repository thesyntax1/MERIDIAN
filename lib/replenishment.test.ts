import assert from "node:assert/strict";
import { test } from "node:test";
import { addDays } from "./commerce";
import { readCsv } from "./csv";
import { planCsv } from "./replenishment/export";
import { estimate, forecastPrefix } from "./replenishment/forecast";
import { parsePlanFiles, readSettings } from "./replenishment/input";
import { historyDays, type PlanInputs, type Settings, type Stock } from "./replenishment/model";
import { buildStockPlan } from "./replenishment/plan";
import { samplePlanFiles, sampleSettings, sampleStock, sampleStockDate } from "./replenishment/sample";

const date = sampleStockDate;
const keys = new Set(sampleStock.map(({ sku }) => sku));
const sku = "SKU-101";
const flat = (n: number): PlanInputs => ({ demand: Array.from({ length: historyDays }, (_, i) => ({ sku, units: n, date: addDays(date, i + 1 - historyDays), observed: true })), incoming: [], policy: [] });
const single: Stock = { sku, product: "Test", lead: 3, onHand: 4, unitCost: 250 };
const settings: Settings = { budget: 5_000, percentile: 90, reviewDays: 7 };

const demo = (overrides: Partial<Settings> = {}) => buildStockPlan(sampleStock, date, parsePlanFiles(samplePlanFiles, keys, date).inputs, { ...sampleSettings, ...overrides });

test("confirmed inbound is dated; early shortages cannot be fixed by later purchasing", () => {
  const input = flat(5);
  input.incoming = [
    { sku, orderId: "CLOSED", lineId: "1", units: 99, eta: date },
    { sku, orderId: "OPEN", lineId: "1", units: 6, eta: addDays(date, 2) },
    { sku, orderId: "LATE", lineId: "1", units: 99, eta: addDays(date, 10) },
  ];
  input.policy = [{ sku, pack: 4, minimum: 5 }];
  const plan = buildStockPlan([single], date, input, settings), p = plan.rows[0];
  // 9 days × 5 demand, 4 initial + 6 on day 2, one target unit missed on day 1.
  assert.equal(p.horizon, 9);
  assert.equal(p.firstShort, addDays(date, 1));
  assert.equal(p.earlyShort, 1);
  assert.equal(p.incomingWithin, 6);
  assert.equal(p.overdue, 99);
  assert.equal(p.incomingLater, 99);
  assert.deepEqual(p.estimate?.days.map((d) => d.available), [4, 10, 10, 10, 10, 10, 10, 10, 10]);
  assert.equal(p.afterArrivalNeed, 34);
  assert.equal(p.suggested, 36);
  assert.equal(p.funded, 20);
  assert.equal(p.unfilled, 14);
  assert.equal(plan.totals.spend, 5_000);
});

test("missing, stock-censored and explicit zero observations have different semantics", () => {
  const input = flat(0);
  const zero = buildStockPlan([single], date, input, settings).rows[0];
  assert.equal(zero.state, "no_demand"); assert.equal(zero.suggested, 0);
  assert.equal(zero.estimate?.horizonMae, 0);
  input.demand[0].observed = false;
  input.demand.pop();
  const unknown = buildStockPlan([single], date, input, settings).rows[0];
  assert.equal(unknown.observedDays, historyDays - 2);
  assert.equal(unknown.censoredDays, 1); assert.equal(unknown.missingDays, 1);
  assert.equal(unknown.estimate, null); assert.equal(unknown.funded, null);
  assert.equal(buildStockPlan([{ ...single, lead: 50 }], date, flat(4), settings).rows[0].state, "long_horizon");
});

test("weekday selection and holdout use past observations only; buffering increases monotonically with percentile", () => {
  const series = Array.from({ length: historyDays }, (_, i) => [3, 9, 2, 2, 2, 8, 2][i % 7]);
  const a = estimate(series, 18, 90);
  assert.equal(a.model, "weekday"); assert.equal(a.horizonMae, 0); assert(a.baselineMae > a.tuneMae);
  assert.equal(a.validationWindows, historyDays - 18 - 42 + 1);
  const shifted = series.map((v, i) => i < 65 ? v : 99999);
  assert.deepEqual(forecastPrefix(series, 65, 20, "weekday"), forecastPrefix(shifted, 65, 20, "weekday"));
  const noisy = series.map((x, i) => x + (i * 7 % 13));
  const p80 = estimate(noisy, 42, 80), p95 = estimate(noisy, 42, 95);
  assert(p95.buffered.every((v, i) => v >= p80.buffered[i] && (i === 0 || v >= p95.buffered[i - 1])));
  assert(p95.buffered.every((v, i) => v >= p95.expected[i]));
});

test("cash allocation never breaks packs, minimum, priority or exact cents across budgets", () => {
  const standard = demo();
  assert.equal(standard.totals.spend, 810000); assert.equal(standard.totals.remaining, 90000);
  assert.equal(standard.rows[0].sku, "SKU-101"); assert.equal(standard.rows[0].funded, 36); assert.equal(standard.rows[0].earlyShort, 9);
  for (let budget = 0; budget < 3_000_000; budget += 12379) {
    const p = demo({ budget });
    assert.equal(p.rows.reduce((sum, r) => sum + r.spend, 0) + p.totals.remaining, budget);
    assert(p.totals.remaining >= 0);
    for (const r of p.rows) if (r.funded) {
      assert(r.funded >= r.policy.minimum && r.funded % r.policy.pack === 0 && r.funded <= r.suggested!);
      assert.equal(r.spend, r.funded * r.unitCost);
    }
  }
  const zeroCost = buildStockPlan([{ ...single, unitCost: 0 }], date, flat(5), settings);
  assert.equal(zeroCost.totals.unpriced, 1); assert.equal(zeroCost.rows[0].funded, 0);
  assert.equal(zeroCost.rows[0].quote, null);
});

test("demand input rejects future facts, unknown SKUs, duplicate order/demand rows and invalid settings", () => {
  const [demand, incoming] = samplePlanFiles;
  const check = (csv: string) => parsePlanFiles([{ ...demand, csv }], keys, date);
  assert.throws(() => check("date,sku,units,availability\n2026-11-19,SKU-101,2,observed"), /sonra olamaz/);
  assert.throws(() => check(demand.csv.replace("SKU-101", "SKU-BOGUS")), /stok kesiminde bulunamadı/);
  assert.throws(() => check(demand.csv + demand.csv.split("\n")[1]), /ikinci kez/);
  assert.throws(() => check(demand.csv.replace("observed", "unknown")), /availability/);
  assert.throws(() => parsePlanFiles([demand, { ...incoming, csv: incoming.csv + incoming.csv.split("\n")[1] }], keys, date), /ikinci kez/);
  assert.throws(() => readSettings({ ...settings, budget: 1.5 }), /Bütçe/);
  assert.throws(() => readSettings({ ...settings, percentile: 99 }), /yüzdeliği/);
});

test("plan export keeps missing quantity blank, explicit zero and version and neutralizes formula names", () => {
  const p = demo();
  p.rows[0].product = "=2+2";
  const text = planCsv({ report: p, source: { revision: "revision", date, file: "stock.csv", skuCount: 6 }, digest: "sample", dataDigest: "sample", files: [] });
  assert.match(text, /"'=2\+2"/);
  const [head, ...rows] = readCsv(text);
  const skuIndex = head.indexOf("sku"), suggested = head.indexOf("suggested_units"), spend = head.indexOf("basket_try");
  assert.equal(rows.find((r) => r[skuIndex] === "SKU-301")?.[suggested], "");
  assert.equal(rows.find((r) => r[skuIndex] === "SKU-401")?.[suggested], "0");
  assert.equal(rows.find((r) => r[skuIndex] === sku)?.[spend], "8100.00");
});

test("the demand format fits a complete 300-SKU window without relaxing legacy CSV caps", () => {
  const SKUs = Array.from({ length: 300 }, (_, i) => `${"A".repeat(37)}${String(i).padStart(3, "0")}`);
  const raw = ["date,sku,units,availability", ...SKUs.flatMap((key) => Array.from({ length: historyDays }, (_, i) => `"${addDays(date, i + 1 - historyDays)}","${key}","100000","observed"`))].join("\r\n");
  assert.throws(() => readCsv(raw), /580 KB/);
  const files = [{ kind: "demand", name: "history.csv", csv: raw }];
  assert.equal(parsePlanFiles(files, new Set(SKUs), date).inputs.demand.length, 300 * historyDays);
  assert.throws(() => parsePlanFiles([{ ...files[0], csv: raw + `\n${date},${SKUs[0]},1,observed` }], new Set(SKUs), date), /29.400/);
});
