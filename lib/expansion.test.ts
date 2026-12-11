import assert from "node:assert/strict";
import { test } from "node:test";
import { evaluateBasket, projectMarket, proposeBasket, rankMarkets, rateUsable, sensitivityMatrix } from "./expansion/calculate";
import { emptyProofs, expansionFileBytes, expansionLimits, expansionRules, inputDecimal, newPlan, parsePlanJson, planDay, readMarket, readPlan, scaledNumber, updatedProofs, type ExpansionPlan, type Market, type Region } from "./expansion/model";
import { expansionCsv, planMoney } from "./expansion/presentation";
import { sampleExpansion } from "./expansion/sample";

const day = "2026-11-18";
function scenario(id: string, region: Region, extra: Partial<Market> = {}): Market {
  return { id, name: id, region, route: "store", currency: "USD", rate: null, units: 10, price: 1000,
    taxBps: 0, feeBps: 0, returnBps: 0, ship: 0, duty: 0, acquisition: 0, returnCost: 0, launch: 0, proofs: emptyProofs(), ...extra };
}
const rows = (plan: ExpansionPlan) => plan.markets.map((market) => projectMarket(plan, market));

test("cross-border sample has independently checked integer contributions, break-even, cash, and planning bounds", () => {
  const p = sampleExpansion();
  const result = rows(p);
  const target = [
    ["de-web", 56021, 3806646, 39823, 2510869, 7133863, 2294, 2602, 13, 17],
    ["us-market", 48871, 3348362, 32510, 1875888, 10126386, 3043, 3488, 22, 33],
    ["gb-direct", 5009, -1074411, -6677, -1834011, 9028027, 3831, 4399, 280, null],
    ["tr-web", 15090, 479500, 11490, 299500, 2691125, 67671, 72600, 19, 24],
    ["jp-partner", 63710, 3047595, 46834, 2035054, 5560629, 3649, 4178, 13, 17],
  ];
  for (let i = 0; i < result.length; i++) {
    const { market, normal: n, stress: s, reserve } = result[i];
    assert.ok(n && s);
    const val = (t: typeof n.priceFloor) => t.kind === "value" ? t.value : null;
    assert.deepEqual([market.id, n.unit, n.total, s.unit, s.total, reserve, val(n.priceFloor), val(s.priceFloor), val(n.ordersFloor), val(s.ordersFloor)], target[i]);
    for (const e of [n,s]) assert.equal(e.net - Object.values(e.expenses).reduce((a,b)=>a+b,0)+e.rounding,e.unit);
  }
  assert.deepEqual(rankMarkets(result).map(({ market }) => market.id), ["de-web", "us-market", "tr-web", "gb-direct", "jp-partner"]);
  const selected = evaluateBasket(p, result);
  assert.deepEqual(selected.totals, { reserve: 17260249, normal: 7155008, stress: 4386757, units: 170 });
  assert.ok(selected.overBudget && selected.overUnits);
  assert.deepEqual(proposeBasket(p, result).ids, ["de-web", "tr-web"]);
});

test("break-even solves the rational formula at the next price step, not a rounded quantity or financed forecast", () => {
  const p = sampleExpansion(), m = p.markets[0];
  const value = projectMarket(p, m).normal?.priceFloor;
  assert.deepEqual(value, { kind: "value", value: 2294 });
  assert.ok(projectMarket(p, { ...m, price: 2294 }).normal!.total >= 0);
  assert.ok(projectMarket(p, { ...m, price: 2293 }).normal!.total < 0);
  const weak = projectMarket(p, { ...m, returnBps: 10_000 });
  assert.equal(weak.stress?.returnsBps, 10_000);
  assert.equal(weak.normal?.net, 0);
  assert.equal(weak.normal?.marginBps, null);
  assert.deepEqual(weak.normal?.priceFloor, { kind: "unavailable" });
  assert.deepEqual(weak.normal?.ordersFloor, { kind: "unavailable" });
  const zero = { ...newPlan("USD", day), cost: 0, returnShockBps: 0 };
  const clean = projectMarket(zero, scenario("zero", "US", { units: 1, price: 1, launch: expansionLimits.capital }));
  assert.deepEqual(clean.normal?.ordersFloor, { kind: "beyond", limit: 100_000 });
  assert.deepEqual(clean.normal?.priceFloor, { kind: "beyond", limit: expansionLimits.price });
});

test("same-currency, zero-decimal, six-decimal directional quotes and age boundaries are distinct", () => {
  const p = { ...newPlan("USD", day), rateShockBps: 2_000, returnShockBps: 0 };
  const jpy = scenario("j", "JP", { currency: "JPY", price: 1_000, rate: { micros: 6_713, on: "2026-11-11", ref: "Synthetic" } });
  assert.equal(projectMarket(p,jpy).normal?.unit, 671);
  assert.equal(projectMarket(p,jpy).stress?.unit, 537);
  assert.equal(projectMarket(p,jpy).rate, "current");
  const old = projectMarket(p, { ...jpy, rate: { ...jpy.rate!, on: "2026-11-10" } });
  assert.equal(old.rate,"stale"); assert.ok(old.normal); assert.equal(rateUsable(old), false);
  assert.equal(evaluateBasket(p,[old],[jpy.id]).totals,null);
  for (const r of [null, { ...jpy.rate!, on: "2026-11-19" }]) {
    const x = projectMarket(p,{ ...jpy, rate:r });
    assert.equal(x.rate, r ? "future" : "missing"); assert.equal(x.normal,null); assert.equal(x.stress,null); assert.equal(x.reserve,null);
  }
  const usd = projectMarket(p, scenario("u", "US"));
  assert.equal(usd.rate,"same"); assert.deepEqual(usd.stress,usd.normal);
  const yen = projectMarket(newPlan("JPY", day), scenario("u", "US", { price: 123, rate: { micros: 160_000_000, on: day, ref: "Synthetic" } }));
  assert.equal(yen.normal?.unit,197);
  assert.equal(planMoney(6180,"JPY").replace(/\s/g," "), "JPY 6.180");
});

test("subset selection optimizes the actual stress total under two caps and excludes duplicate markets", () => {
  const p = { ...newPlan("USD", day), budget: 8_000, capacity: 20, returnShockBps: 0,
    markets: [scenario("a", "US", { price: 1700, launch: 7000 }), scenario("b", "CA", { launch: 4000 }), scenario("c", "AU", { launch: 4000 })] };
  assert.deepEqual(proposeBasket(p, rows(p)), { ids: ["b","c"], reserve: 8000, normal: 12000, stress: 12000, units: 20 });
  assert.deepEqual(proposeBasket({ ...p, capacity: 15 }, rows(p)).ids, ["a"]);
  assert.deepEqual(proposeBasket({ ...p, budget: 3_999 }, rows(p)).ids, []);
  const twoSame = { ...p, markets: [p.markets[0], p.markets[1], { ...p.markets[2], region: "CA" as const }], selected: ["b","c"] };
  assert.deepEqual(proposeBasket(twoSame, rows(twoSame)).ids, ["a"]);
  assert.equal(evaluateBasket(twoSame,rows(twoSame)).totals,null);
  assert.deepEqual(evaluateBasket(twoSame,rows(twoSame)).duplicates,["CA"]);
  const tie = { ...p, capacity: 10, markets: [p.markets[2],p.markets[1]] };
  assert.deepEqual(proposeBasket(tie, rows(tie)).ids,["b"]);
});

test("the largest accepted values still produce safe integer periods and reserves", () => {
  const m = expansionLimits.price;
  const plan = readPlan({ ...newPlan("USD",day), cost:m, markets:[scenario("max", "JP", { currency: "JPY", price:m, units:500,
    rate: { micros: expansionLimits.rate, on:day, ref:"synthetic" }, taxBps:10_000, feeBps:10_000, returnBps:10_000, ship:m, duty:m, acquisition:m, returnCost:m, launch:expansionLimits.capital })] });
  const row = rows(plan)[0];
  assert.ok(Number.isSafeInteger(row.stress?.total));
  assert.ok(Number.isSafeInteger(row.reserve));
  assert.ok(row.reserve! > expansionLimits.capital);
});

test("plan files round-trip and refuse invalid dates, unsupported keys, ids, currencies and digit precision", () => {
  const p = sampleExpansion();
  assert.deepEqual(parsePlanJson(`\uFEFF${JSON.stringify(p)}`),p);
  assert.equal(scaledNumber(" 41,123456 ",6,"Kur",expansionLimits.rate),41_123_456);
  assert.equal(scaledNumber("0.00",2,"Ücret",100),0);
  assert.equal(inputDecimal(10_250,2),"102,5");
  assert.equal(inputDecimal(6180,0),"6180");
  assert.throws(() => scaledNumber("12,5",0,"JPY",expansionLimits.price),/tam sayı/);
  for (const value of ["1e2","1.000,01","-1","1 000","0.0001"]) assert.throws(() => scaledNumber(value,2,"Fiyat",10_000));
  assert.throws(() => planDay("2026-02-29")); assert.equal(planDay("2028-02-29"), "2028-02-29");
  assert.throws(() => readPlan({ ...p, rules: `${expansionRules}-bad` }));
  assert.throws(() => readPlan({ ...p, base: "ETH" }));
  assert.throws(() => readPlan({ ...p, selected:["does-not-exist"] }));
  assert.throws(() => readPlan({ ...p, markets:p.markets.concat(p.markets[0]) }));
  assert.throws(() => readPlan({ ...p, accountId: "injected" }));
  assert.throws(() => readMarket({ ...p.markets[0], currency: p.base }, p.base));
  assert.throws(() => parsePlanJson(" ".repeat(expansionFileBytes + 1)), /64 KB/);
});

test("proofs are scoped to unchanged input and plan day; the CSV preserves currencies and nulls", () => {
  const p = sampleExpansion(), m = p.markets[0];
  assert.equal(projectMarket(p,m).reviewed,2);
  assert.equal(projectMarket({ ...p, on:"2026-11-17" },m).reviewed,1);
  assert.deepEqual(updatedProofs(m,{ ...m, price:3_550 }),m.proofs);
  assert.equal(updatedProofs(m,{ ...m, ship:5_000 }).logistics,null);
  assert.deepEqual(updatedProofs(m,{ ...m, route:"partner" }),emptyProofs());
  const plan = { ...p, title:'=2+2', markets:[{ ...m, name:' @a;"test"', rate:null }], selected:[m.id] };
  const csv = expansionCsv(plan);
  const [head,line] = csv.slice(1).trimEnd().split("\r\n");
  assert.ok(head.includes('"satis_kucuk_birim_basamagi"') && head.includes('"rapor_parasi"'));
  assert.match(line,/"'=2\+2"/);
  assert.match(line,/"' @a;""test"""/);
  assert.match(line,/"TRY";"de-web"/);
  assert.match(line,/"EUR";2;2;3690;80;;;;"missing"/);
  assert.equal(csv.charCodeAt(0),0xfeff);
});


test("sensitivity matrix reproduces the base and stress corners without applying FX to same-currency cases", () => {
  const plan = sampleExpansion(), de = plan.markets[0], row = projectMarket(plan,de);
  const matrix = sensitivityMatrix(plan, de);
  assert.deepEqual(matrix.cuts,[0,500,1000]);
  assert.deepEqual(matrix.returns,[0,250,500]);
  assert.equal(matrix.cells[0][0],row.normal?.total);
  assert.equal(matrix.cells[2][2],row.stress?.total);
  const direct = sensitivityMatrix(plan, plan.markets.find(({id})=>id==='tr-web')!);
  assert.deepEqual(direct.cuts,[0]);
  assert.equal(sensitivityMatrix(plan,{...de,rate:null}).cells[0][0],null);
});
