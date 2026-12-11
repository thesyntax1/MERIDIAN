import assert from "node:assert/strict";
import { test } from "node:test";
import { forecastInventory, getPeriod, makeReport, reconcile } from "./commerce";
import { csvSample } from "./csv";
import { combineImports, importTemplates, normalizeImport } from "./imports";

const inputs = () => [normalizeImport("sales", importTemplates.sales), normalizeImport("inventory", importTemplates.inventory), normalizeImport("payments", importTemplates.payments)];
const date = "2026-11-18";

test("order-line and product totals conserve cents and deduplicate a multi-product order", () => {
  const dataset = combineImports(inputs(), date);
  const report = makeReport(dataset, 30, "all");
  assert.equal(dataset.salesMode, "orders");
  assert.equal(report.totals.orders, 4);
  assert.equal(report.products.reduce((n, p) => n + p.orders, 0), 5);
  assert.equal(report.totals.gross, 3_088_150);
  assert.equal(report.totals.profit, report.products.reduce((n, p) => n + p.profit, 0));
  const trendyol = makeReport(dataset, 30, "Trendyol");
  assert.equal(trendyol.totals.orders, 3);
});

test("payout uses the explicit channel and reference; pending is not a zero payment", () => {
  const dataset = combineImports(inputs(), date);
  assert.equal(dataset.paymentDate, "2026-11-16");
  const window = getPeriod(dataset.paymentDate, 30);
  const results = reconcile(dataset, window, "all");
  const trend = results.find((x) => x.id === "TY-1001")!;
  assert.equal(trend.basis.lineCount, 2);
  assert.deepEqual(trend.basis.orderIds, ["SIP-101"]);
  assert.equal(trend.expected, 1_038_025);
  assert.equal(trend.received, 1_008_025);
  assert.equal(trend.difference, -30_000);
  assert.equal(results.find((x) => x.id === "WEB-2001")?.status, "pending");
  const unavailable = { ...dataset, entries: dataset.entries.filter((p) => p.payoutRef !== "TY-1001") };
  const unmatched = reconcile(unavailable, window, "Trendyol")[0];
  assert.equal(unmatched.expected, null);
  assert.equal(unmatched.difference, null);
  assert.equal(unmatched.status, "unmatched");
});

test("a payout is not classified as a shortage if the only matched sales date follows the payout", () => {
  const dataset = combineImports(inputs(), date);
  const outdated = { ...dataset, settlements: dataset.settlements.map((p) => ({ ...p, date: "2026-11-10" })) };
  assert.ok(reconcile(outdated, getPeriod(date, 30), "all").every((row) => row.basis.invalidDate && row.difference === null));
});

test("stock uses the supplied snapshot and withholds predictions without 28 days of history", () => {
  const dataset = combineImports(inputs(), date);
  const stock = forecastInventory(dataset);
  assert.equal(stock.find((p) => p.sku === "SKU-101")?.status, "risk");
  const missing = forecastInventory({ ...dataset, entries: dataset.entries.filter((e) => e.date > "2026-10-22") });
  assert.ok(missing.every((p) => p.status === "unknown" && p.reorder === null && p.stockout === null));
});

test("import checks duplicated order lines, snapshots, and payment references", () => {
  const sales = importTemplates.sales;
  assert.throws(() => normalizeImport("sales", sales + sales.split("\n")[1]), /yalnızca|bir kez/);
  assert.throws(() => normalizeImport("sales", sales.replace("2026-11-11,Trendyol,SIP-101,L2", "2026-11-13,Trendyol,SIP-101,L2")), /aynı satış tarihi/);
  assert.throws(() => normalizeImport("inventory", importTemplates.inventory.replace("2026-11-18,SKU-201", "2026-11-17,SKU-201")), /tek bir kesim/);
  assert.throws(() => normalizeImport("inventory", importTemplates.inventory.replace(",3,440,10", ",999999,999999999,10")), /hesap aralığını/);
  assert.throws(() => normalizeImport("payments", importTemplates.payments + importTemplates.payments.split("\n")[1]), /bir kez/);
  assert.equal(normalizeImport("sales", csvSample).count, 3);
});

test("normalization is stable across text representation and row order", () => {
  const lines = importTemplates.sales.trim().split("\n");
  const variation = "\uFEFF" + [lines[0], ...lines.slice(1).reverse()].join("\r\n").replace(",6000,", ",6000.00,");
  assert.deepEqual(normalizeImport("sales", variation), normalizeImport("sales", importTemplates.sales));
});
