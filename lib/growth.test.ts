import assert from "node:assert/strict";
import { test } from "node:test";
import { analysisMode } from "./analysis/query";
import { readCsv } from "./csv";
import { basketAnalysis, basketSkuCap } from "./growth/baskets";
import { maxCostRows, readCostCommand } from "./growth/cost-plan";
import { portfolioAnalysis } from "./growth/portfolio";
import { growthContext, growthHref, growthOptions, growthParams, type GrowthPath, type GrowthTool } from "./growth/query";
import { growthReport } from "./growth/report";
import { demoCosts, readGrowthSample } from "./growth/sample";
import { openBook } from "./ledger/book";
import type { Sale, StoredRow } from "./ledger/model";

const scope = { version: 2, from: "2026-11-05", to: "2026-11-18", channel: "all" } as const;
const pair = { left: "SKU-G01", right: "SKU-G02", channel: "Trendyol" } as const;
const one = { id: "T-G-710-1", channel: "Trendyol", date: "2026-11-14", amount: "114,00" } as const;
const two = { id: "W-G-902-1", channel: "Web mağazası", date: "2026-11-10", amount: "126.00" } as const;
const input = { action: "preview", scope, document: "DEMO-BELGE", rows: [one, two] };
function sample<K extends GrowthTool>(tool: K, opt: GrowthPath = { scope }) {
  const r = readGrowthSample(tool, growthParams(tool, opt));
  if (r.format !== "json" || r.view.kind !== tool) throw new Error("Expected matching JSON view");
  return r.view as Extract<typeof r.view, { kind: K }>;
}
function csvRows(csv: string) {
  const [header, ...items] = readCsv(csv);
  assert.ok(items.every((r) => r.length === header.length));
  return items.map((r) => Object.fromEntries(header.map((h, i) => [h, r[i]])));
}
function csv(tool: GrowthTool, opt: GrowthPath) {
  const search = growthParams(tool, opt); search.set("format", "csv");
  const result = readGrowthSample(tool, search);
  if (result.format !== "csv") throw new Error("Expected CSV");
  return result;
}
function sale(id: string, sku: string, order: string, gross: number, extras: Partial<Sale> = {}): StoredRow {
  return { event: { kind: "sale", id, orderId: order, lineId: id, date: scope.from, channel: "Trendyol", sku, product: sku, units: 1, gross, discount: 0, ...extras }, origin: { file: "control.csv", row: 2 }, version: 1 };
}

test("growth scope, axes and proof are rejected rather than reinterpreted when ambiguous", () => {
  assert.equal(growthOptions("portfolio", new URLSearchParams()).scope, null);
  for (const text of ["version=2", "format=csv", "page=0", "min=3", "q=test", "sku=SKU-G01&skuChannel=Trendyol"]) assert.throws(() => growthOptions("portfolio", new URLSearchParams(text)), { status: 400 });
  const q = growthParams("baskets", { scope, pair });
  q.set("right", pair.left); assert.throws(() => growthOptions("baskets", q), { status: 400 });
  q.set("right", pair.right); q.set("min", "02"); assert.throws(() => growthOptions("baskets", q), { status: 400 });
  q.delete("min"); q.set("channel", "Hepsiburada"); assert.throws(() => growthOptions("baskets", q), { status: 400 });
  q.set("channel", "all"); q.append("view", "baskets"); assert.throws(() => growthOptions("baskets", q), { status: 400 });
  assert.throws(() => sample("costs", { scope: { ...scope, from: "2026-08-01" } }), { status: 400 });
  assert.throws(() => sample("portfolio", { scope: { ...scope, version: 3 } }), { status: 404 });
  const pin = new URL(growthHref("baskets", { workspace: "only-a" }, { scope, pair }), "https://meridian.test").searchParams;
  assert.equal(analysisMode(pin, "only-b", true), "mismatch");
  assert.equal(analysisMode(pin, "only-a", true), "private");
  pin.delete("workspace"); assert.equal(analysisMode(pin, "only-a", true), "invalid");
  pin.set("demo", "1"); assert.equal(analysisMode(pin, "only-a", true), "demo");
});

test("ABC remains tied to discount-adjusted sales and its posted profit reconciles without spreading overhead", () => {
  const data = sample("portfolio", { scope, sku: { sku: "SKU-G01", channel: "Hepsiburada" } });
  assert.deepEqual([data.summary.basis, data.summary.net, data.summary.assigned, data.summary.unassigned, data.summary.total], [966300, 958300, 469670, 2500, 467170]);
  assert.equal(data.summary.assigned! - data.summary.unassigned, data.summary.total);
  assert.deepEqual(data.groups.map((g) => [g.band, g.count, g.basis]), [["A", 5, 789000], ["B", 3, 138000], ["C", 4, 39300], ["none", 2, 0]]);
  assert.equal(data.selected?.product, "Ofis Termosu");
  assert.ok(data.proof.items.every((r) => r.row.event.channel === "Hepsiburada"));
  const noSales = sample("portfolio", { scope, segment: "none" });
  assert.equal(noSales.items.count, 2);
  assert.deepEqual(noSales.items.items.find((r) => r.sku === "SKU-GOLD")?.result, -3500);
  assert.equal(noSales.items.items.find((r) => r.sku === "SKU-G00")?.result, 0);
  assert.deepEqual(noSales.summary, data.summary);
  const v1 = sample("portfolio", { scope: { ...scope, version: 1 } });
  assert.deepEqual(v1.groups, data.groups, "a later refund does not change ABC's basis");
  assert.equal(v1.summary.total! - data.summary.total!, 7000);
});

test("ABC ties cross an edge together, with exact thresholds and no class for zero basis", () => {
  const make = (values: number[]) => openBook(values.map((v, i) => sale(`ID${i}`, `SKU${i}`, `O${i}`, v)));
  const opts = growthOptions("portfolio", growthParams("portfolio", { scope }));
  const ctx = growthContext(opts, 2, scope, scope.to);
  const a = portfolioAnalysis(make([80000, 15000, 5000, 0]), ctx, opts).board;
  assert.deepEqual(a.items.items.map((r) => r.segment), ["A", "B", "C", "none"]);
  const b = portfolioAnalysis(make([75000, 10000, 10000, 4000, 1000]), ctx, opts).board;
  assert.deepEqual(b.items.items.map((r) => [r.segment, r.rank, r.cumulative]), [["A", 1, 75], ["A", 2, 95], ["A", 2, 95], ["C", 4, 99], ["C", 5, 100]]);
});

test("same-channel basket rates count unique orders, even when SKU or order IDs repeat", () => {
  const d = sample("baskets", { scope, pair });
  assert.deepEqual(d.totals, { accepted: 22, multi: 14, split: 1, wide: 0 });
  assert.deepEqual([d.selected?.together, d.selected?.orders, d.selected?.first.orders, d.selected?.second.orders], [4, 12, 7, 5]);
  assert.equal(d.selected?.givenFirst, 4 / 7 * 100);
  assert.equal(d.selected?.givenSecond, 80);
  assert.equal(d.selected?.lift, (4 * 12) / (7 * 5));
  assert.equal(d.selected?.thin, true);
  assert.deepEqual(d.proof.items.map(({ id, lineCount }) => [id, lineCount]), [["G-704", 2], ["G-703", 2], ["G-702", 2], ["G-701", 3]]);
  assert.ok(d.proof.items.every((r) => r.channel === "Trendyol"));
  assert.deepEqual(sample("baskets", { scope: { ...scope, version: 1 } }).items, sample("baskets").items);
  assert.equal(sample("baskets", { scope, minimum: 5 }).items.count, 0);
  assert.throws(() => sample("baskets", { scope, pair, minimum: 5 }), { status: 404 });
});

test("over-wide or split baskets never enter denominators; JSON proofs are bounded but exports are complete", () => {
  const huge = Array.from({ length: basketSkuCap + 1 }, (_, i) => sale(`W${i}`, `W-SKU${i}`, "wide", 100));
  const repeated = Array.from({ length: 13 }, (_, i) => sale(`R${i}`, pair.left, "repeat", 100));
  const rows = [...huge, ...repeated, sale("RE-B", pair.right, "repeat", 100), sale("A1", pair.left, "second", 100), sale("B1", pair.right, "second", 100),
    sale("C1", pair.right, "split", 100), sale("C2", pair.left, "split", 100, { date: "2026-11-04" })];
  const book = openBook(rows), params = growthParams("baskets", { scope, pair });
  const opts = growthOptions("baskets", params), ctx = growthContext(opts, 2, scope, scope.to);
  const d = basketAnalysis(book, ctx, opts).board;
  assert.deepEqual(d.totals, { accepted: 2, multi: 2, split: 1, wide: 1 });
  assert.equal(d.selected?.lift, 1);
  const bounded = d.proof.items.find((b) => b.id === "repeat")!;
  assert.equal(bounded.lineCount, 14); assert.equal(bounded.lines.length, 12);
  params.set("format", "csv");
  const exported = growthReport(book, ctx, growthOptions("baskets", params), { demo: true });
  assert.ok(exported.format === "csv");
  assert.equal(csvRows(exported.csv).filter((r) => r.section === "pair_evidence" && r.order_id === "repeat").length, 14);
});

test("scope coverage distinguishes an explicit zero, a later COGS and missing COGS", () => {
  const board = sample("costs", { scope, status: "all" });
  assert.deepEqual(board.counts, { all: 40, missing: 2, after: 1, costed: 37 });
  assert.equal(board.affectedSales, 60000);
  const late = sample("costs", { scope, status: "after" });
  assert.deepEqual(late.lines.items.map((r) => [r.sale.event.id, r.first?.event.date]), [["T-G-712-1", "2026-11-19"]]);
  const zero = sample("costs", { scope, status: "costed", q: "T-G-711-1" });
  assert.equal(zero.lines.items[0].first?.event.amount, 0);
  assert.deepEqual(sample("costs", { scope: { ...scope, version: 1 }, q: "T-G-711-1" }).lines.items.map((r) => r.state), ["missing"]);
});

test("cost preview is exact, accepts explicit zero only and does not fill already known or scope-external costs", () => {
  const p = demoCosts(input);
  assert.deepEqual([p.fingerprint, p.sum, p.delta, p.before.result, p.after.result, p.before.missing, p.after.missing], [null, 24000, -24000, 467170, 443170, 3, 1]);
  assert.equal(p.before.net, p.after.net);
  assert.equal(sample("costs").counts.missing, 2);
  const zero = demoCosts({ ...input, rows: [{ ...one, amount: "0" }] });
  assert.equal(zero.delta, 0); assert.equal(zero.after.missing, zero.before.missing - 1);
  for (const amount of ["", "1.000,00", "-500", "1e3", "12.345"]) assert.throws(() => demoCosts({ ...input, rows: [{ ...one, amount }] }), { status: 400 });
  assert.throws(() => demoCosts({ ...input, rows: [one, one] }), { status: 400 });
  assert.throws(() => demoCosts({ ...input, rows: Array(maxCostRows + 1).fill(one) }), { status: 400 });
  assert.throws(() => demoCosts({ ...input, rows: [{ ...one, date: "2026-11-13" }] }), { status: 400 });
  assert.throws(() => demoCosts({ ...input, scope: { ...scope, to: "2026-11-20" }, rows: [{ ...one, date: "2026-11-20" }] }), { status: 400 });
  assert.throws(() => demoCosts({ ...input, scope: { ...scope, from: "2026-11-15" }, rows: [one] }), { status: 404 });
  assert.throws(() => demoCosts({ ...input, rows: [{ ...one, id: "T-G-712-1", date: scope.to }] }), { status: 409 });
  assert.throws(() => demoCosts({ ...input, rows: [{ ...one, id: "T-G-711-1", date: "2026-11-16" }] }), { status: 409 });
  assert.throws(() => readCostCommand({ ...input, action: "commit", fingerprint: "a".repeat(64), consent: false }), { status: 400 });
  assert.throws(() => demoCosts({ ...input, action: "commit", fingerprint: "a".repeat(64), consent: true }), { status: 409 });
});

test("growth exports preserve full filtered scope, signed money, evidence and spreadsheet text protection", () => {
  const a = csv("portfolio", { scope }), b = csv("portfolio", { scope, page: 2 });
  assert.equal(a.csv, b.csv);
  const r = csvRows(a.csv);
  assert.equal(r.filter((row) => row.section === "products").length, 14);
  assert.ok(r.every((row) => row.path.includes("demo=1") && !row.path.includes("workspace=")));
  assert.equal(r.find((row) => row.sku === "SKU-GOLD")?.result_try, "-35.00");
  const proof = csvRows(csv("baskets", { scope, pair }).csv).filter((r) => r.section === "pair_evidence");
  assert.equal(proof.length, 9);
  const costs = csvRows(csv("costs", { scope, q: "T-G-711-1", status: "costed" }).csv);
  assert.equal(costs.find((r) => r.section === "first_cogs_source")?.amount_try, "0.00");
  const opts = growthOptions("portfolio", new URLSearchParams(`${growthParams("portfolio", { scope })}&format=csv`));
  const dangerous = growthReport(openBook([sale("S1", "SKU", "O", 1000, { product: "=1+2" })]), growthContext(opts, 2, scope, scope.to), opts, { workspace: "only-a" });
  assert.ok(dangerous.format === "csv");
  assert.equal(csvRows(dangerous.csv).find((r) => r.section === "products")?.label, "'=1+2");
});
