import assert from "node:assert/strict";
import { test } from "node:test";
import { exampleDecisionScope, exampleDecisionSku } from "./decision/location";
import { applyMarketCost, matchesSnapshot, startLinkedPlan } from "./expansion/basis";
import { basisContext, basisParams, basisSourceHref, expansionHref, linkedExamplePin, marketPin, readBasisPin } from "./expansion/basis-location";
import { readSampleMarketBasis } from "./expansion/basis-sample";
import { evaluateBasket, projectMarket, proposeBasket } from "./expansion/calculate";
import { launchReview, launchText } from "./expansion/launch";
import { checks, parsePlanJson, readPlan, type ExpansionPlan, type Market } from "./expansion/model";
import { expansionCsv } from "./expansion/presentation";
import { sampleExpansion } from "./expansion/sample";

const owner = "1f04d115-b196-4cce-805c-ef138547c111";
const cut = linkedExamplePin.scope;
const sample = readSampleMarketBasis(linkedExamplePin);
const on = "2026-11-18";
const quote = { micros: 20_000, on: "2026-11-17", ref: "Örnek teklif-1" };
const linked = (workspace?: string) => startLinkedPlan(sample, applyMarketCost(sample, "TRY", on, null), true, workspace);
const projection = (plan: ExpansionPlan) => plan.markets.map((market) => projectMarket(plan, market));

test("the cost bridge requires a pinned single SKU and channel, and never reinterprets private links as demo", () => {
  const params = basisParams(linkedExamplePin);
  assert.deepEqual(readBasisPin(params), linkedExamplePin);
  const location = (href: string) => new URL(href, "https://meridian.test").searchParams;
  const path = expansionHref(linkedExamplePin, { workspace: owner }), intended = location(path);
  assert.equal(basisContext(intended, undefined, false).mode, "loading");
  assert.equal(basisContext(intended, undefined, true).mode, "mismatch");
  assert.equal(basisContext(intended, owner.replace("c111", "c222"), true).mode, "mismatch");
  assert.deepEqual(basisContext(intended, owner, true), { mode: "linked", location: { pin: linkedExamplePin, boundary: { workspace: owner } } });
  assert.deepEqual(basisContext(location(expansionHref(linkedExamplePin, { demo: true })), owner, true), { mode: "linked", location: { pin: linkedExamplePin, boundary: { demo: true } } });
  assert.equal(basisContext(params, owner, true).mode, "invalid");
  assert.equal(basisContext(new URLSearchParams(`${intended}&demo=1`), owner, true).mode, "invalid");
  assert.equal(basisContext(new URLSearchParams(`${intended}&cost=21000`), owner, true).mode, "invalid");
  for (const extra of ["sku=SKU-G02", "version=3", "workspace=" + owner]) assert.equal(basisContext(new URLSearchParams(`${intended}&${extra}`), owner, true).mode, "invalid");
  for (const [key, value] of [["basis", "elsewhere"], ["sku", "?"], ["channel", "all"], ["version", "02"], ["from", "2026-08-01"], ["to", "2026-02-29"]]) {
    const p = new URLSearchParams(params); p.set(key, value);
    assert.throws(() => readBasisPin(p), { status: 400 });
  }
  const back = basisSourceHref(linkedExamplePin, { workspace: owner });
  assert.equal(new URL(back, "https://meridian.test").hash, "#portfoy-dayanak");
  for (const [k, v] of [["workspace", owner], ["version", "2"], ["channel", "Trendyol"], ["skuChannel", "Trendyol"], ["from", cut.from], ["to", cut.to], ["sku", linkedExamplePin.sku]]) assert.equal(location(back).get(k), v);
  assert.doesNotMatch(path, /21000|Kamp|cost=/);
});

test("the cost is the unit-weighted sale cohort at the cutoff, not period result, refunds, or mixed channels", () => {
  assert.deepEqual([sample.product, sample.lines, sample.units, sample.covered, sample.total, sample.unit, sample.state], ["Kamp Termosu", 8, 8, 8, 168_000, 21_000, "recorded"]);
  assert.equal(sample.proofCount, 8);
  assert.ok(sample.proof.every((p) => p.id.startsWith("C-T-") && p.sale.startsWith("T-") && p.file === "ornek-portfoy-giderleri.csv" && p.record > 0 && p.version === 1));
  const variant = (sku: string, options: Partial<typeof cut> = {}) => readSampleMarketBasis(marketPin("portfolio", { ...cut, ...options }, sku)!);
  const other = variant("SKU-G01", { channel: "Hepsiburada" });
  assert.deepEqual([other.product, other.lines, other.total, other.unit], ["Ofis Termosu", 4, 84_000, 21_000]);
  assert.ok(other.proof.every((p) => p.id.startsWith("C-H-")));
  const weighted = variant("SKU-G02");
  assert.equal(weighted.units, weighted.lines + 1); assert.equal(weighted.unit, 4400);
  assert.ok(weighted.proof.every((p) => p.on >= cut.from));
  const missing = variant("SKU-G03");
  assert.deepEqual([missing.state, missing.covered, missing.lines, missing.total, missing.unit], ["missing", 4, 5, 11_200, null]);
  assert.throws(() => applyMarketCost(missing, "TRY", on, null), /Tam maliyet/);
  const later = variant("SKU-G03", { to: "2026-11-19" });
  assert.equal(later.unit, 2800); assert.equal(later.proof[0].sale, "T-G-712-1");
  const none = variant("SKU-GOLD");
  assert.deepEqual([none.state, none.unit, none.total], ["no-sales", null, null]);
  const zero = variant("SKU-G00", { channel: "Hepsiburada" });
  assert.equal(applyMarketCost(zero, "TRY", on, null).cost, 0); assert.equal(zero.proof[0].cents, 0);
  const decision = marketPin("decision", { ...exampleDecisionScope, channel: exampleDecisionSku.channel }, exampleDecisionSku.sku)!;
  assert.equal(readSampleMarketBasis(decision).state, "no-sales", "a refund-only period cannot borrow the growth demo's sale cohort");
  assert.ok(basisSourceHref(decision, { demo: true }).startsWith("/urun-kararlari?"));
  assert.throws(() => readSampleMarketBasis({ ...decision, scope: { ...decision.scope, version: 2 } }), { status: 404 });
});

test("conversion is explicit, directional and rounded once, with date, precision and amount guards", () => {
  assert.equal(applyMarketCost(sample, "EUR", on, quote).cost, 420);
  const jpy = applyMarketCost(sample, "JPY", on, { ...quote, micros: 3_672_000 });
  assert.equal(jpy.cost, 771);
  const tiny = { ...sample, lines: 1, covered: 1, units: 3, total: 500 };
  assert.equal(applyMarketCost(tiny, "JPY", on, { ...quote, micros: 300_000 }).cost, 1, "0.5 yen rounds to one before TRY minor-unit rounding can distort it");
  assert.throws(() => applyMarketCost(tiny, "EUR", on, { ...quote, micros: 1 }), /sıfıra yuvarlıyor/);
  assert.throws(() => applyMarketCost(sample, "GBP", on, null), /yönlü TRY kuru/);
  assert.throws(() => applyMarketCost(sample, "TRY", on, quote), /ayrı maliyet kuru/);
  assert.throws(() => applyMarketCost(sample, "EUR", "2026-11-17", quote), /kaynak kesiminden önce/);
  assert.throws(() => applyMarketCost(sample, "EUR", on, { ...quote, on: "2026-11-19" }), /ileri/);
  assert.throws(() => applyMarketCost(sample, "EUR", on, { ...quote, on: "2026-11-10" }), /7 günden eski/);
  assert.throws(() => applyMarketCost(sample, "EUR", on, { ...quote, ref: "  " }), /notu/);
  assert.throws(() => applyMarketCost(sample, "EUR", on, { ...quote, micros: 1_000_000_000 }), /tutar|aralık/);
  assert.equal(applyMarketCost(sample, "EUR", on, { ...quote, on: "2026-11-11" }).cost, 420);
});

test("linked snapshots round-trip without authenticating JSON, and a private plan never inherits example assumptions", () => {
  const demo = linked(), privatePlan = linked(owner);
  assert.equal(demo.source, "sample"); assert.equal(demo.markets.length, 5);
  assert.deepEqual(demo.selected, []); assert.ok(demo.markets.every((market) => Object.values(market.proofs).every((item) => item === null)));
  assert.deepEqual(proposeBasket(demo, projection(demo)), { ids: ["de-web", "tr-web"], units: 130, normal: 5_261_146, stress: 3_785_369, reserve: 8_849_988 });
  assert.deepEqual([privatePlan.source, privatePlan.owner, privatePlan.budget, privatePlan.capacity, privatePlan.markets.length], ["manual", owner, 0, 0, 0]);
  const nonTry = startLinkedPlan(sample, applyMarketCost(sample, "EUR", on, quote), true);
  assert.deepEqual([nonTry.base, nonTry.cost, nonTry.markets.length, nonTry.budget], ["EUR", 420, 0, 0]);
  for (const plan of [demo, privatePlan, nonTry, sampleExpansion()]) assert.deepEqual(parsePlanJson(JSON.stringify(plan)), plan);
  const { basis } = demo; assert.ok(basis && matchesSnapshot(sample, basis));
  assert.equal(matchesSnapshot({ ...sample, total: sample.total! + 1 }, basis), false, "even a total with the same rounded unit must match");
  assert.throws(() => readPlan({ ...demo, cost: demo.cost - 1 }), /eşleşmiyor/);
  assert.throws(() => readPlan({ ...demo, sku: "SKU-G02" }), /eşleşmiyor/);
  assert.throws(() => readPlan({ ...demo, basis: { ...basis, trusted: true } }), /beklenen alan/);
  assert.throws(() => readPlan({ ...privatePlan, owner: "foreign-placeholder" }), /çalışma alanı/);
  assert.throws(() => readPlan({ ...demo, followups: { nowhere: { lead: "Ekip", due: on } } }), /beklenen alan/);
  assert.throws(() => readPlan({ ...demo, followups: { "de-web": { lead: "Ekip\nTeyit", due: on } } }), /Sorumlu/);
  const csv = expansionCsv(demo);
  assert.match(csv, /plan_birim_maliyet.*kaynak_toplam_kurus/); assert.match(csv, /21000;"sentetik_defter_referansi";"Trendyol";2;"2026-11-05";"2026-11-18";8;168000/);
  assert.doesNotMatch(csv, /C-T-G-|ornek-portfoy-giderleri/);
});

function complete(plan: ExpansionPlan, id: string) {
  const proofs = Object.fromEntries(checks.map((key) => [key, { ref: `Sentetik ${key}`, on }])) as Market["proofs"];
  return readPlan({ ...plan, selected: [id], markets: plan.markets.map((m) => m.id === id ? { ...m, proofs } : m), followups: { [id]: { lead: "Operasyon ekibi", due: "2026-11-22" } } });
}
const stateOf = (plan: ExpansionPlan, verify = true) => {
  const basket = evaluateBasket(plan, projection(plan));
  const review = launchReview(plan, basket, verify);
  return { review, text: launchText(plan, basket, review, verify) };
};

test("launch review joins selected scenarios, evidence, ownership, two caps and cost verification without approving a launch", () => {
  const base = linked(), ready = complete(base, "de-web");
  assert.equal(stateOf(base).review.blocks[0].key, "empty");
  let { review, text } = stateOf(ready);
  assert.equal(review.ready, true); assert.equal(review.pending, 0); assert.equal(review.rows.length, 1);
  assert.match(text, /İncelemeye devredilebilir · Lansman onayı değil/);
  assert.match(text, /Sentetik girdi/); assert.match(text, /Operasyon ekibi · Takip: 22\.11\.2026/);
  assert.match(text, /Trendyol · Defter v2/); assert.match(text, /Kanal ücretleri: Sentetik fees/); assert.doesNotMatch(text, /ABD · Pazaryeri/);
  ({ review, text } = stateOf(ready, false));
  assert.equal(review.ready, false); assert.deepEqual(review.blocks.map((b) => b.key), ["basis"]); assert.match(text, /Beklemede.*Açık kontroller/); assert.match(text, /Dosya referansı, doğrulanmadı/);
  assert.deepEqual(stateOf({ ...ready, budget: 1, capacity: 1 }).review.blocks.map((b) => b.key), ["units", "budget"]);
  const duplicate = readPlan({ ...ready, markets: [...ready.markets, { ...ready.markets[0], id: "same-region" }], selected: ["de-web", "same-region"] });
  assert.equal(stateOf(duplicate).review.blocks[0].key, "scope");
  assert.match(stateOf(duplicate).text, /Birleşik tutar yok/);
  const unresolved = stateOf(complete(base, "jp-partner"));
  assert.deepEqual(unresolved.review.rows[0].tasks.map((t) => t.key), ["rate"]);
  assert.match(unresolved.text, /Kullanılabilir hesap yok/);
  assert.equal(stateOf(complete(base, "gb-direct")).review.rows[0].tasks[0].key, "economy");
  const stall = stateOf({ ...ready, on: "2026-11-23" });
  assert.deepEqual(stall.review.rows[0].tasks.map((t) => t.key), ["followup"]);
  const awaiting = stateOf({ ...base, selected: ["de-web"] });
  assert.deepEqual(awaiting.review.rows[0].tasks.map((t) => t.key), [...checks, "followup"]);
  const later = { ...ready, markets: ready.markets.map((m) => m.id === "de-web" ? { ...m, proofs: { ...m.proofs, fees: { ref: "Gelecek referans", on: "2026-11-19" } } } : m) };
  assert.equal(stateOf(later).review.rows[0].tasks[0].key, "fees");
  assert.doesNotMatch(stateOf(later).text, /Gelecek referans/);
});
