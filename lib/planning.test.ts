import assert from "node:assert/strict";
import { test } from "node:test";
import { readCsv } from "./csv";
import { openBook } from "./ledger/book";
import type { LedgerScope } from "./ledger/contracts";
import type { LedgerEvent, StoredRow } from "./ledger/model";
import { modelCsv } from "./planning/export";
import { bundleModel, emptyBundle, exampleBundle, goalModel } from "./planning/model";
import { calendarMonth, planContext, planHref, planningOptions, planParams, type PlanPath, type PlanTool } from "./planning/query";
import { boardPath, planningReport, type PlanBoard } from "./planning/report";
import { readPlanningSample } from "./planning/sample";

const scope: LedgerScope = { version: 2, from: "2026-11-05", to: "2026-11-18", channel: "all" };
const demo = { demo: true } as const, cut = scope.to;
function board<K extends PlanTool>(kind: K, path?: PlanPath) {
  const r = readPlanningSample(kind, planParams(kind, path));
  if (r.format !== "json" || r.view.kind !== kind) throw new Error("Wrong plan board");
  return r.view as Extract<PlanBoard, { kind: K }>;
}
const control = (event: LedgerEvent, row: number): StoredRow => ({ event, version: 1, origin: { file: "control.csv", row } });
function csvRows(csv: string) {
  const [header, ...rows] = readCsv(csv);
  assert.ok(rows.every((r) => r.length === header.length));
  return rows.map((r) => Object.fromEntries(header.map((key, i) => [key, r[i]])));
}

test("planning pins are complete, bounded, view specific and reject dates beyond the goal cutoff", () => {
  assert.throws(() => planningOptions("rhythm", new URLSearchParams("version=2")), { status: 400 });
  assert.throws(() => planningOptions("rhythm", new URLSearchParams("format=csv")), { status: 400 });
  assert.throws(() => board("rhythm", { scope, sku: "SKU-G01" }), { status: 400 });
  assert.throws(() => board("rhythm", { scope, day: "2026-11-19" }), { status: 400 });
  assert.throws(() => board("bundle", { scope, pair: { a: "SKU-G01", b: "SKU-G02" } }), { status: 400 });
  assert.throws(() => board("bundle", { scope: { ...scope, channel: "Trendyol" }, pair: { a: "SKU-G01", b: "SKU-G01" } }), { status: 400 });
  const q = planParams("goals", { scope, cut });
  q.append("through", cut); assert.throws(() => planningOptions("goals", q), { status: 400 });
  assert.throws(() => board("rhythm", { scope: { ...scope, from: "2026-08-01" } }), { status: 400 });
  assert.throws(() => board("rhythm", { scope: { ...scope, version: 3 } }), { status: 404 });
  assert.throws(() => board("goals", { scope }), { status: 400 });
  assert.throws(() => board("goals", { scope, cut: "2026-11-11", day: "2026-11-12" }), { status: 400 });
  assert.throws(() => board("goals", { scope: { ...scope, to: "2026-11-30" }, cut: "2026-11-19" }), { status: 400 });
  assert.deepEqual(calendarMonth("2028-02-29"), { from: "2028-02-01", to: "2028-02-29" });
  assert.deepEqual(calendarMonth("2026-12-19"), { from: "2026-12-01", to: "2026-12-31" });
});

test("weekday means use observed selling days, not fill zeros or count cross-channel orders together", () => {
  const r = board("rhythm"), old = board("rhythm", { scope: { ...scope, version: 1 } });
  assert.deepEqual(r.totals, { lines: 40, units: 41, sales: 966300, orders: 23 });
  assert.equal(r.observed, 14); assert.equal(r.peak, "2026-11-05");
  assert.deepEqual(r.days, old.days, "refund and costs do not change sale dates");
  assert.deepEqual(r.groups.map((g) => [g.observed, g.possible, g.mean]), [[2, 2, 1.5], [2, 2, 2], [2, 2, 3], [2, 2, 4.5], [2, 2, 3], [2, 2, 4], [2, 2, 2.5]]);
  const split = board("rhythm", { scope: { ...scope, from: "2026-11-03", to: "2026-11-06", channel: "Trendyol" } });
  assert.equal(split.totals?.orders, 4);
  assert.equal(split.days.reduce((n, d) => n + (d.totals?.orders ?? 0), 0), 5, "split order appears on both days but is one in scope");
  assert.equal(split.days.find((d) => d.date === "2026-11-04")?.state, "missing");
});

test("SKU calendar separates zero-price evidence, other SKUs, and absent channel sales", () => {
  const path = { scope: { ...scope, channel: "Hepsiburada" as const }, sku: "SKU-G00", metric: "sales" as const, day: "2026-11-15" };
  const r = board("rhythm", path);
  assert.equal(r.product, "Hediye Klips");
  assert.deepEqual([r.observed, r.other, r.peak], [1, 5, "2026-11-15"]);
  assert.equal(r.days.find((d) => d.date === path.day)?.totals?.sales, 0);
  assert.equal(r.days.find((d) => d.date === "2026-11-05")?.state, "other");
  assert.equal(r.days.find((d) => d.date === "2026-11-06")?.state, "missing");
  assert.deepEqual(r.proof.items.map((p) => [p.row.event.id, p.impact]), [["H-G-805-2", 0]]);
  const query = planParams("rhythm", path); query.set("format", "csv");
  const out = readPlanningSample("rhythm", query); assert.ok(out.format === "csv");
  const csv = csvRows(out.csv);
  assert.equal(csv.filter((d) => d.section === "calendar").length, 14);
  assert.equal(csv.find((d) => d.section === "calendar" && d.date === path.day)?.discounted_try, "0.00");
  assert.equal(csv.find((d) => d.section === "calendar" && d.date === "2026-11-06")?.discounted_try, "");
  assert.equal(csv.find((d) => d.section === "evidence")?.record_file, "ornek-portfoy-satislari.csv");
});

test("bundle basis weights sales by units, pins channel and withholds incomplete recorded unit costs", () => {
  const b = board("bundle");
  assert.equal(b.scope.channel, "Trendyol");
  assert.deepEqual(b.products?.map((p) => [p.product, p.units, p.lines, p.orders, p.unitPrice, p.unitCost]), [["Kamp Termosu", 8, 8, 7, 47000, 21000], ["Termos Kılıfı", 6, 5, 5, 12500, 4400]]);
  assert.equal(b.proof.count, 26); assert.equal(b.proof.items.length, 10);
  const incomplete = board("bundle", { scope: b.scope, pair: { a: "SKU-G03", b: "SKU-G04" } });
  assert.ok(incomplete.products?.every((p) => p.unitCost === null && p.lines > p.covered));
  assert.throws(() => board("bundle", { scope: { ...scope, channel: "Hepsiburada" }, pair: b.pair }), { status: 404 });
  const gift = board("bundle", { scope: { ...scope, channel: "Hepsiburada" }, pair: { a: "SKU-G00", b: "SKU-G04" } });
  assert.deepEqual([gift.products?.[0].unitPrice, gift.products?.[0].unitCost], [0, 0]);
  const query = planParams("bundle", boardPath(b)); query.set("format", "csv");
  const out = readPlanningSample("bundle", query); query.set("proofPage", "3");
  assert.deepEqual(readPlanningSample("bundle", query), out);
  assert.ok(out.format === "csv");
  assert.equal(csvRows(out.csv).filter((r) => r.section === "evidence").length, 26);
});

test("discount solver uses exact cent boundaries and separates new order contribution from cannibalization", () => {
  const m = bundleModel(exampleBundle);
  assert.deepEqual([m.normalContribution, m.contribution, m.effect, m.cutoff, m.floorPrice, m.maxDiscount, m.plannedNew, m.newNeeded], [25150, 19910, 25440, 30778, 49667, 9833, 8, 7]);
  assert.deepEqual(m.sensitivity, { allNew: 427840, assumed: 25440, allReplaced: -175760 });
  const tryAt = (price: number) => bundleModel({ ...exampleBundle, price: (price / 100).toFixed(2) });
  assert.ok(tryAt(m.cutoff! - 1).contribution < 0); assert.equal(tryAt(m.cutoff!).contribution, 0);
  assert.equal(tryAt(m.floorPrice! - 1).contribution, m.input.floor - 1); assert.equal(tryAt(m.floorPrice!).contribution, m.input.floor);
  assert.ok(bundleModel({ ...exampleBundle, volume: "22" }).effect < 0);
  assert.ok(bundleModel({ ...exampleBundle, volume: "23" }).effect >= 0);
  assert.equal(bundleModel({ ...exampleBundle, costA: "999" }).cutoff, null);
  assert.equal(bundleModel({ ...exampleBundle, price: "300" }).newNeeded, null);
  assert.equal(bundleModel({ ...exampleBundle, price: "595", replaced: "0", budget: "0" }).newNeeded, 0);
  assert.equal(bundleModel({ ...exampleBundle, price: "0,05" }).commission, 1);
  for (const invalid of [emptyBundle, { ...exampleBundle, fee: "50,01" }, { ...exampleBundle, replaced: "25" }, { ...exampleBundle, price: "600" }, { ...exampleBundle, costA: "1.234,50" }, { ...exampleBundle, price: "1e2" }]) assert.throws(() => bundleModel(invalid));
  const csv = csvRows(modelCsv("bundle", demo, boardPath(board("bundle")), bundleModel({ ...exampleBundle, volume: "16" })));
  assert.equal(csv.find((row) => row.key === "effect")?.value, "-1338.40");
  assert.ok(csv.every((row) => row.source_path.includes("demo=1") && !row.source_path.includes("529")));
});

test("goal tempo fixes a recorded cutoff, keeps planned days blank and suppresses partial margin comparisons", () => {
  const d = board("goals"), m = goalModel(d.basis, d.scope, d.cut, { net: "16000", result: "7500" });
  assert.deepEqual([d.cut, d.elapsed, d.left, d.basis.net, d.basis.result, d.basis.missingCost], [cut, 18, 12, 982800, 478820, 3]);
  assert.deepEqual([m.net?.scheduled, m.net?.gap, m.net?.delta, m.net?.required], [960000, 617200, 22800, 51434]);
  assert.deepEqual([m.result?.actual, m.result?.progress, m.result?.required], [478820, null, null]);
  assert.ok(d.days.filter((row) => row.state === "planned").every((row) => row.net === null && row.result === null));
  const csv = csvRows(modelCsv("goals", demo, boardPath(d), m));
  assert.equal(csv.find((row) => row.key === "missing_cost_lines")?.value, "3");
  assert.equal(csv.find((row) => row.key === "result_required")?.value, "");
  const closed = goalModel({ net: 0, result: -3000, missingCost: 0 }, scope, scope.to, { net: "10", result: "20" });
  assert.deepEqual([closed.net?.progress, closed.net?.gap, closed.net?.required, closed.result?.delta], [0, 1000, null, -5000]);
  const met = goalModel({ net: 10_00, result: 0, missingCost: 0 }, scope, scope.from, { net: "9", result: "" });
  assert.equal(met.net?.required, 0);
  assert.throws(() => goalModel(d.basis, d.scope, d.cut, { net: "0", result: "" }));
});

test("goals distinguish zero and unknown, include refund postings, exclude bank and sanitize evidence text", () => {
  const channel = "Trendyol", sale: LedgerEvent = { kind: "sale", id: "A", date: scope.from, channel, orderId: "O", lineId: "L", sku: "SKU", product: "=1+2", units: 1, gross: 5000, discount: 0 };
  const book = openBook([control(sale, 2), control({ kind: "refund", id: "R1", date: "2026-11-06", channel, saleId: "A", units: 0, amount: 300 }, 3),
    control({ kind: "refund", id: "R2", date: "2026-11-06", channel, saleId: "A", units: 0, amount: 300, reverses: "R1" }, 4),
    control({ kind: "charge", id: "C1", date: "2026-11-07", channel, saleId: "A", category: "cogs", amount: 2500, cash: "external" }, 5),
    control({ kind: "transfer", id: "BK", date: "2026-11-08", channel, batchId: "B", amount: 1000 }, 6)]);
  const path = { scope, cut, day: "2026-11-06" }, opts = planningOptions("goals", planParams("goals", path));
  const ctx = planContext(opts, 2, "2026-11-07", cut), r = planningReport(book, ctx, opts, demo);
  assert.ok(r.format === "json" && r.view.kind === "goals");
  assert.deepEqual(r.view.days.slice(0, 4).map((d) => [d.state, d.net, d.result]), [["recorded", 5000, 5000], ["recorded", 0, 0], ["recorded", null, -2500], ["missing", null, null]]);
  const output = planningReport(book, ctx, { ...opts, format: "csv" }, demo);
  assert.ok(output.format === "csv"); const evidence = csvRows(output.csv).filter((r) => r.section === "evidence");
  assert.ok(evidence.every((r) => r.label === "'=1+2"));
  assert.deepEqual(evidence.map((r) => r.value_try).sort(), ["-3.00", "3.00"]);
  assert.match(planHref("goals", { workspace: "only-a" }, path), /through=2026-11-18.*workspace=only-a/);
});
