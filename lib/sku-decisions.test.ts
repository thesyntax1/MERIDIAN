import assert from "node:assert/strict";
import { test } from "node:test";
import { readCsv } from "./csv";
import { averageSoldPrice, decisionReport } from "./decision/bridge";
import { bridgeCsv, priceCsv, readPriceSheet, writePriceSheet, type PriceContext } from "./decision/exports";
import { decisionHref, decisionMode, decisionOptions, decisionScope, earlierPeriod, exampleDecisionScope, exampleDecisionSku, periodDays, skuEvidenceHref } from "./decision/location";
import { comparePrices, parsePriceInput, planDraft, priceLimits, samplePriceInput, volumeDraft, type PricePlan } from "./decision/price";
import { readExampleDecision } from "./decision/sample";
import { openBook } from "./ledger/book";
import { readLedgerPackage } from "./ledger/input";
import type { StoredRow } from "./ledger/model";
import { sampleFiles } from "./ledger/sample";

const scope = exampleDecisionScope;
const options = { pinned: true, page: 1, q: "", focus: exampleDecisionSku };
const input = readLedgerPackage(sampleFiles).rows.map((r) => ({ ...r, version: 1 }));
const book = openBook(input);
const row = (event: StoredRow["event"]): StoredRow => ({ event, origin: { file: "sku-check.csv", row: 2 }, version: 2 });
const demoContext: PriceContext = { scope, focus: exampleDecisionSku, boundary: { demo: true } };
const privateContext: PriceContext = { ...demoContext, boundary: { workspace: "private-a" } };
const url = (path: string) => new URL(path, "https://meridian.test");
const formatCsv = (text: string) => {
  const [header, ...rows] = readCsv(text);
  assert.ok(rows.every((r) => r.length === header.length));
  return rows.map((r) => Object.fromEntries(header.map((h, i) => [h, r[i]])));
};

test("SKU bridge uses two exactly adjacent inclusive windows and reconciles signed actual component differences", () => {
  const report = decisionReport(book, scope, 1, options);
  assert.equal(report.days, 7);
  assert.deepEqual(report.first, { from: "2026-11-05", to: "2026-11-11" });
  const sku = report.selected!;
  assert.deepEqual([sku.previous?.result, sku.current?.result, sku.delta, sku.blocked], [49825, -2565, -52390, null]);
  assert.equal(sku.rows.reduce((sum, r) => sum + r.delta!, 0), sku.delta);
  assert.deepEqual(sku.driver, { key: "gross", label: "Brüt satış", before: 115000, after: 0, delta: -115000 });
  assert.deepEqual(sku.rows.find((r) => r.key === "refund"), { key: "refund", label: "Net iade etkisi", before: -14025, after: -2565, delta: 11460 });
  assert.ok(sku.rows.every(({ key }) => key !== "reserve" && key !== "withholding"));
  assert.equal(sku.current?.soldUnits, 0);
  assert.equal(sku.current?.costedLines, 1, "prior COGS provides context without shifting date");
  assert.equal(averageSoldPrice(sku.previous), 27750);
  assert.equal(averageSoldPrice(sku.current), null);
  assert.deepEqual(readExampleDecision(new URLSearchParams()).selected, sku);
});

test("SKU comparison blocks missing windows and missing costs, including costs after the earlier cutoff", () => {
  const options2 = { ...options, focus: { sku: "SKU-T04", channel: "Trendyol" as const } };
  const sku = decisionReport(book, scope, 1, options2).selected!;
  assert.equal(sku.blocked, "missing_cost");
  assert.deepEqual([sku.previous?.result, sku.previous?.missingCostLines, sku.current?.result, sku.current?.missingCostLines, sku.delta], [12000, 1, 6925, 0, null]);
  assert.ok(sku.rows.every(({ delta }) => delta === null));
  const late = row({ kind: "charge", id: "COST-A", date: "2026-11-12", category: "cogs", saleId: "S-05", channel: "Trendyol", amount: 0, cash: "external" });
  assert.equal(decisionReport(openBook([...input, late]), { ...scope, version: 2 }, 2, options2).selected?.blocked, "missing_cost");
  const onTime = row({ ...late.event, date: "2026-11-11" });
  assert.equal(decisionReport(openBook([...input, onTime]), { ...scope, version: 2 }, 2, options2).selected?.delta, -5075);
  const missing = decisionReport(book, scope, 1, { ...options, focus: { ...exampleDecisionSku, sku: "SKU-T05" } }).selected!;
  assert.equal(missing.blocked, "no_movement");
  assert.equal(missing.previous, null);
  assert.equal(missing.current?.result, -1000);
  assert.equal(missing.delta, null);
  assert.deepEqual(earlierPeriod({ from: "2024-03-01", to: "2024-03-02" }), { from: "2024-02-28", to: "2024-02-29" });
  assert.equal(earlierPeriod({ from: "2000-01-01", to: "2000-01-01" }), null);
  assert.equal(periodDays({ from: "2026-10-24", to: "2026-10-27" }), 4);
});

test("search and page size only change the chooser; identical SKU IDs in different channels never merge", () => {
  const extra = row({ kind: "sale", sku: "SKU-T01", id: "S-01", channel: "Hepsiburada", date: scope.to, orderId: "OTHER", lineId: "L-1", product: "Başka Kanal", units: 1, gross: 1234, discount: 0 });
  const withOther = openBook([...input, extra]);
  const s = { ...scope, version: 2 };
  const all = decisionReport(withOther, s, 2, options);
  assert.equal(all.products.items.filter((t) => t.sku === "SKU-T01").length, 2);
  assert.deepEqual(all.selected, decisionReport(withOther, s, 2, { ...options, q: "no such sku", page: 123 }).selected);
  assert.equal(decisionReport(withOther, s, 2, { ...options, q: "baska kanal" }).products.count, 1);
  const other = decisionReport(withOther, s, 2, { ...options, focus: { sku: "SKU-T01", channel: "Hepsiburada" } }).selected!;
  assert.equal(other.current?.result, 1234);
  assert.equal(other.previous, null);
  const bank = row({ kind: "transfer", id: "UNRELATED-BANK", channel: "Trendyol", date: scope.to, batchId: "TY-1114-A", amount: 400 });
  assert.deepEqual(decisionReport(openBook([...input, bank]), s, 2, options).selected, all.selected);
});

test("SKU pins enforce a single source boundary, date scope, version and concrete SKU channel", () => {
  const path = decisionHref({ scope, workspace: "same", focus: exampleDecisionSku, q: "Kamp Termosu", page: 2 });
  const query = url(path).searchParams;
  assert.equal(decisionMode(query, "same", true), "private");
  assert.equal(decisionMode(query, "different", true), "mismatch");
  assert.equal(decisionMode(query, undefined, true), "mismatch");
  assert.equal(decisionMode(query, undefined, false), "loading");
  assert.equal(decisionMode(new URLSearchParams("sku=T1"), undefined, true), "invalid");
  assert.equal(decisionMode(new URLSearchParams("demo=1&workspace=same"), "same", true), "invalid");
  query.delete("workspace");
  const opts = decisionOptions(query);
  assert.deepEqual(decisionScope(opts, 2, "2026-11-30"), scope);
  assert.deepEqual(opts.focus, exampleDecisionSku);
  assert.equal(opts.page, 2);
  const evidence = url(skuEvidenceHref(scope, { workspace: "same" }, exampleDecisionSku));
  assert.deepEqual(Object.fromEntries(evidence.searchParams), { ...scope, version: "1", channel: "Trendyol", workspace: "same", sku: "SKU-T01", tab: "profit" });
  for (const bad of ["version=1", "page=1", "sku=AAA", "amount=1", "version=1&version=2"]) assert.throws(() => decisionOptions(new URLSearchParams(bad)), { status: 400 });
  const wrong = new URLSearchParams(query); wrong.set("channel", "Hepsiburada");
  assert.throws(() => decisionOptions(wrong), { status: 400 });
  const future = new URLSearchParams(query); future.set("version", "3");
  assert.throws(() => decisionScope(decisionOptions(future), 2, "2026-11-30"), { status: 404 });
});

test("A/B price scenario distinguishes contribution, fixed cost and shared volume; sample thresholds are exact", () => {
  const result = comparePrices(samplePriceInput);
  assert.deepEqual([result.a.evaluatedUnitPrice, result.a.deductionUnit, result.a.contribution, result.a.quantities.base.earnings], [3490, 664, 26, -23700]);
  const b = result.b!;
  assert.deepEqual([b.evaluatedUnitPrice, b.deductionUnit, b.contribution, b.quantities.base.earnings], [4490, 854, 836, 16800]);
  assert.deepEqual([b.breakEvenPrice.value, b.targetPrice.value, b.breakEvenUnits.value, b.targetUnits.value], [4575, 5315, 30, 66]);
  assert.deepEqual([b.quantities.low.earnings, b.quantities.high.earnings, result.delta], [-8280, 41880, 40500]);
});

test("computed prices find the exact smallest kuruş, and units the smallest count, against independent integer arithmetic", () => {
  const oracle = (t: PricePlan, n: number) => {
    const net = BigInt(t.list - t.discount), rate = BigInt(t.commission + t.refundReserve);
    const fee = (net * rate + 9999n) / 10000n;
    return BigInt(n) * (net - fee - BigInt(t.cost + t.shipping + t.other)) - BigInt(t.fixed);
  };
  for (let i = 0; i < 200; i++) {
    const plan = { ...samplePriceInput.a, list: 1000 + i * 15, discount: 211, commission: i * 43, refundReserve: 300,
      cost: (103 * i) % 1300, shipping: (59 * i) % 600, other: i, fixed: (67 * i) % 15000 };
    const volumes = { low: 0, base: i % 31 + 1, high: i % 31 + 10, goal: 81 + i * 19 };
    const v = comparePrices({ a: plan, b: null, volumes }).a;
    assert.equal(BigInt(v.quantities.base.earnings), oracle(plan, volumes.base));
    for (const [p, goal] of [[v.breakEvenPrice, 0], [v.targetPrice, volumes.goal]] as const) {
      if (p.value === null) continue;
      assert.ok(oracle({ ...plan, list: p.value }, volumes.base) >= BigInt(goal));
      if (p.value > plan.discount + 1) assert.ok(oracle({ ...plan, list: p.value - 1 }, volumes.base) < BigInt(goal));
    }
    if (v.targetUnits.value !== null) {
      assert.ok(oracle(plan, v.targetUnits.value) >= BigInt(volumes.goal));
      if (v.targetUnits.value > 0) assert.ok(oracle(plan, v.targetUnits.value - 1) < BigInt(volumes.goal));
    }
    assert.equal(v.quantities.low.earnings, -plan.fixed || 0);
    assert.equal(v.quantities.low.margin, null);
  }
});

test("limits, all revenue deductions and unknown inputs are not coerced into a profitable case", () => {
  const target = { low: 0, base: 1, high: 4, goal: 10_000 };
  const a = { ...samplePriceInput.a, commission: 10_000, refundReserve: 0 };
  const fullRate = comparePrices({ a, b: null, volumes: target }).a;
  assert.equal(fullRate.targetPrice.value, null);
  assert.equal(fullRate.breakEvenUnits.value, null);
  const high = comparePrices({ a: { ...a, commission: 9999, fixed: priceLimits.periodCents, list: priceLimits.unitCents, cost: priceLimits.unitCents }, b: null,
    volumes: { ...target, goal: priceLimits.periodCents, high: priceLimits.units } }).a;
  assert.ok(high.targetPrice.outside && Number.isSafeInteger(high.targetPrice.value));
  assert.ok(Number.isSafeInteger(high.quantities.high.earnings));
  assert.throws(() => comparePrices({ a: { ...a, refundReserve: 1 }, b: null, volumes: target }), /%100/);
  assert.throws(() => comparePrices({ a: { ...a, list: a.discount }, b: null, volumes: target }), /indiriminden büyük/);
  assert.throws(() => comparePrices({ a, b: null, volumes: { ...target, low: 2 } }), /Adetler/);
  const draft = planDraft(samplePriceInput.a), vols = volumeDraft(samplePriceInput.volumes);
  assert.deepEqual(parsePriceInput(vols, draft, planDraft(samplePriceInput.b!)), samplePriceInput);
  for (const invalid of ["", "NaN", "1e8", "-1", "12.345", "1.234,90"]) assert.throws(() => parsePriceInput(vols, { ...draft, cost: invalid }, null), /maliyeti/);
});

test("scenario worksheet restores only inside the same workspace, SKU and immutable date/version context", () => {
  const data = writePriceSheet(privateContext, samplePriceInput);
  assert.deepEqual(readPriceSheet(privateContext, data), samplePriceInput);
  for (const ctx of [demoContext, { ...privateContext, boundary: { workspace: "other" } }, { ...privateContext, scope: { ...scope, version: 2 } }, { ...privateContext, focus: { ...exampleDecisionSku, sku: "SKU-T05" } }])
    assert.throws(() => readPriceSheet(ctx, data), /başka bir ürün/);
  assert.throws(() => readPriceSheet(privateContext, data.replace("SKU-PRICE-TRY-1", "SKU-PRICE-TRY-0")), /sürümü/);
  assert.throws(() => readPriceSheet(privateContext, "{}".repeat(8000)), /12 KB/);
  assert.throws(() => readPriceSheet(privateContext, data.replace('"list": 3990', '"list": -1')), /liste fiyatı/);
});

test("CSV keeps recorded and scenario reports distinct, labels demo, protects text and pins source paths", () => {
  const p = decisionReport(book, scope, 1, options);
  const actual = formatCsv(bridgeCsv(scope, p.first, demoContext.boundary, { ...p.selected!, product: '=TEST("name")' }));
  assert.equal(actual[0].product, "'=TEST(\"name\")");
  assert.deepEqual([actual[0].previous, actual[0].current, actual[0].effect, actual[0].source_mode], ["498.25", "-25.65", "-523.90", "synthetic"]);
  assert.equal(url(actual[0].previous_evidence_path).searchParams.get("to"), "2026-11-11");
  assert.equal(url(actual[0].current_evidence_path).searchParams.get("demo"), "1");
  const assumption = formatCsv(priceCsv(privateContext, samplePriceInput));
  assert.ok(assumption.every((r) => r.data_kind === "scenario_not_actual" && r.source_mode === "private"));
  assert.equal(assumption.find((r) => r.alternative === "b" && r.metric === "targetPrice")?.value, "53.15");
  assert.equal(assumption.find((r) => r.alternative === "b_minus_a")?.value, "405.00");
  assert.equal(url(assumption[0].context_path).searchParams.get("workspace"), "private-a");
});
