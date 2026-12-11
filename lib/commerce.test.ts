import assert from "node:assert/strict";
import { test } from "node:test";
import { detectAnomalies, expenseKeys, forecastInventory, getPeriod, makeReport, reconcile, simulate, summarize, type Entry } from "./commerce";
import { demo } from "./demo";
import { csvSample, importCsv, reportCsv } from "./csv";
import { makeActions } from "./actions";

const order: Entry = {
  date: "2026-11-18", sku: "EX-003", channel: "Trendyol", orders: 2, units: 2,
  gross: 15701, refunds: 800, cogs: 5500, fees: 2300, shipping: 500, advertising: 751, taxes: 1200, other: 50,
};

test("profit deducts every expense in kuruş; margin is based on net sales", () => {
  const t = summarize([order]);
  assert.equal(t.netSales, 14901);
  assert.equal(t.profit, 4600);
  assert.equal(t.margin, 4600 / 14901 * 100);
  assert.equal(summarize([{ ...order, gross: 0, orders: 0, refunds: 10000 }]).margin, 0);
  assert.equal(summarize([{ ...order, gross: 0, orders: 0, refunds: 10000 }]).profit, -20301);
});

test("UTC periods compare disjoint equally sized windows, including leap days", () => {
  assert.deepEqual(getPeriod("2024-03-02", 7), { start: "2024-02-25", end: "2024-03-02", previousStart: "2024-02-18", previousEnd: "2024-02-24" });
});

test("daily, product, and channel ledgers reconcile with filtered totals exactly", () => {
  for (const days of [1, 7, 30, 90] as const) {
    for (const channel of ["all", "Trendyol", "Hepsiburada", "Web mağazası"] as const) {
      const report = makeReport(demo, days, channel);
      assert.equal(report.daily.length, days);
      assert.ok(report.hasPrevious);
      for (const key of ["gross", "profit", "netSales", "orders", "units", ...expenseKeys] as const) {
        for (const breakdown of [report.daily, report.products, report.channelResults]) {
          assert.equal(breakdown.reduce((total, line) => total + line[key], 0), report.totals[key]);
        }
      }
    }
  }
});

test("demo identifies shipping as the largest expense share change and produces three independent actions", () => {
  const report = makeReport(demo, 30, "all");
  const results = detectAnomalies(report.products);
  assert.equal(results.length, 1);
  assert.equal(results[0].sku, "CLD-101");
  assert.equal(results[0].driver.key, "shipping");
  assert.ok(results[0].marginChange! <= -5);
  assert.equal(detectAnomalies([{ ...results[0], orders: 11 }]).length, 0);
  assert.deepEqual(makeActions(demo, report, "all").map((action) => action.type), ["margin", "stock", "payment"]);
});

test("coverage and reorder use total units over the trailing 28 days", () => {
  const p = forecastInventory(demo)[0];
  assert.equal(p.name, "Forma Termos");
  assert.equal(p.status, "risk");
  assert.equal(p.stockout, "2026-11-23");
  assert.equal(p.reorder, Math.ceil(p.rate! * (p.lead + 7) - p.onHand));
});

test("reconciliation treats absent and zero received amounts differently", () => {
  const results = reconcile(demo, getPeriod(demo.endDate, 30), "all");
  assert.equal(results.find((item) => item.id === "TY-261117-04")?.difference, -474800);
  assert.equal(results.find((item) => item.id === "WEB-261115-01")?.status, "pending");
  const zero = reconcile({ ...demo, settlements: [{ ...demo.settlements[0], received: 0 }] }, getPeriod(demo.endDate, 30), "all");
  assert.equal(zero[0].status, "difference");
  assert.equal(zero[0].difference, -zero[0].expected!);
  assert.equal(reconcile(demo, getPeriod(demo.endDate, 30), "Hepsiburada").some((line) => line.channel !== "Hepsiburada"), false);
});

test("reconciliation exposure comes from the matching channel and sales window, not from the payout date", () => {
  const [ref] = demo.settlements;
  assert.notEqual(ref.matching, "reference");
  if (ref.matching === "reference") throw new Error("expected demo sales period");
  const window = getPeriod(demo.endDate, 7);
  const [line] = reconcile({ ...demo, settlements: [ref] }, window, "Trendyol");
  const matching = demo.entries.filter((e) => e.channel === ref.channel && e.date >= ref.salesStart && e.date <= ref.salesEnd);
  assert.equal(line.basis.lineCount, matching.length);
  assert.equal(line.expected, matching.reduce((sum, row) => sum + row.gross - row.refunds - row.fees, 0));
  const updated = reconcile({ ...demo, entries: demo.entries.map((e) => e === matching[0] ? { ...e, gross: e.gross + 100 } : e), settlements: [ref] }, window, "Trendyol");
  assert.equal(updated[0].difference, line.difference! - 100);
});

test("baseline scenario reproduces profit and ad/stock changes affect the correct outputs", () => {
  const product = makeReport(demo, 30, "all").products[0];
  const input = { priceChange: 0, elasticity: -1, addedStock: 0, advertisingChange: 0, applyStockLimit: false };
  const result = simulate(product, input);
  assert.equal(result.profit, product.profit);
  assert.equal(result.gross, product.gross);
  assert.equal(simulate(product, { ...input, advertisingChange: 2000000 }).profit, product.profit - 2000000);
  const limited = simulate(product, { ...input, addedStock: 15, applyStockLimit: true });
  assert.equal(limited.cash, product.unitCost! * 15);
  assert.equal(limited.sold, Math.min(product.onHand! + 15, product.units));
  assert.equal(simulate(product, { ...input, priceChange: 10 }).demand, Math.round(product.units * .9));
});

test("CSV validates duplicate, date, amount and inconsistent product fields", () => {
  const file = importCsv(`\uFEFF${csvSample.replace("Örnek Termos", '"Örnek Termos"')}`);
  assert.equal(file.entries.length, 3);
  assert.equal(file.entries[2].gross, 96050);
  assert.equal(file.entries[2].cogs, 42030);
  assert.equal(file.endDate, "2026-11-18");
  assert.equal(file.settlements.length, 0);
  assert.equal(forecastInventory(file).length, 0);
  assert.throws(() => importCsv(csvSample + csvSample.split("\n")[1]), /yalnızca bir toplu kayıt/);
  assert.throws(() => importCsv(csvSample.replace("2026-11-18", "2026-02-30")), /geçersiz|Tarih/);
  assert.throws(() => importCsv(csvSample.replace("960.50", "-960.50")), /Tutarlar/);
  assert.throws(() => importCsv(csvSample.replace("Örnek Termos", "Farklı ad")), /tek bir ürün adı/);
});

test("comparison is withheld when the imported history does not cover the previous window", () => {
  const file = importCsv(csvSample.replace("2026-11-17", "2026-10-14"));
  const report = makeReport(file, 30, "all");
  assert.ok(report.previous.orders > 0);
  assert.equal(report.hasPrevious, false);
  assert.ok(report.products.every((p) => p.marginChange === null));
});

test("CSV export escapes quotes and neutralizes spreadsheet formulas without changing financial amounts", () => {
  const file = importCsv(csvSample.replace("Örnek Çanta", '"=1+1, ""alıntı"""'));
  const result = reportCsv(makeReport(file, 30, "all"));
  assert.ok(result.includes('"\'=1+1, ""alıntı"""'));
  assert.ok(result.includes("960.50"));
});
