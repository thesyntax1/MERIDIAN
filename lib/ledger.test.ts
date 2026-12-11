import assert from "node:assert/strict";
import { test } from "node:test";
import controls from "../fixtures/finance/trendyol-pilot/controls.json";
import { mergeLedger, openBook } from "./ledger/book";
import { batchEvidence } from "./ledger/evidence";
import { evidenceCsv, profitCsv, tryText } from "./ledger/export";
import { readLedgerPackage } from "./ledger/input";
import { groupKey, keyOf, maxAmountCents, maxLedgerEvents, type LedgerEvent, type LedgerFile } from "./ledger/model";
import { calculateProfit } from "./ledger/profit";
import { reconcileLedger } from "./ledger/reconcile";
import { sampleFiles } from "./ledger/sample";

const rows = () => readLedgerPackage(sampleFiles).rows.map((row) => ({ ...row, version: 1 }));
const scope = { from: controls.from, to: controls.to, channel: "Trendyol", version: 1 } as const;
const key = (id: string) => groupKey("Trendyol", id);
const origin = { file: "other.csv", row: 2 };
const row = (event: LedgerEvent) => ({ origin, event, version: 2 });
const pick = <T extends object>(source: T, keys: string[]) => Object.fromEntries(keys.map((k) => [k, source[k as keyof T]]));

function edit(input: ReturnType<typeof rows>, id: string, changes: object) {
  return input.map((row) => row.event.id !== id ? row : { ...row, event: { ...row.event, ...changes } });
}

test("synthetic reconciliation and profit match independently written control totals in kuruş", () => {
  const book = openBook(rows());
  const profit = calculateProfit(book, scope, scope.channel);
  assert.deepEqual(pick(profit.totals, Object.keys(controls.profit)), controls.profit);
  assert.equal(profit.totals.costedLines, 6);
  assert.equal(profit.totals.margin, null);
  assert.equal(profit.totals.returnedUnits, 1);
  assert.equal(profit.skus.reduce((sum, p) => sum + p.result!, 0) - profit.channels[0].overhead, profit.totals.result);
  const cash = reconcileLedger(book, scope, scope.channel);
  assert.equal(cash.totals.bankInPeriod, controls.bankInPeriod);
  assert.equal(cash.totals.openCredits, controls.openCredits);
  assert.equal(cash.totals.openDebits, controls.openDebits);
  assert.equal(cash.batches.size, Object.keys(controls.batches).length);
  for (const [id, control] of Object.entries(controls.batches)) {
    assert.deepEqual(pick(cash.batches.get(key(id))!.summary, Object.keys(control)), control);
  }
  assert.equal(cash.totals.comparablePlatform, 4);
  assert.equal(cash.totals.comparableBank, 3);
  assert.equal(cash.totals.platformBelow, 1690);
  assert.equal(cash.totals.bankBelow, 400);
});

test("source decomposition accounts for every cent, even at net zero; incomplete stages remain null", () => {
  const book = openBook(rows());
  const { batches } = reconcileLedger(book, scope, "all");
  for (const { lines, summary } of batches.values()) {
    if (summary.platformDelta === null) assert(lines.every((line) => line.delta === null));
    else assert.equal(lines.reduce((sum, line) => sum + (line.delta ?? 0), 0), summary.platformDelta);
  }
  const a = batches.get(key("TY-1114-A"))!;
  assert.deepEqual(a.lines.filter((line) => line.issues.length).map((line) => line.delta), [-1200, -489, -1]);
  assert.equal(a.lines.find((line) => line.key === "unlinked")!.expected, null);
  const b = batches.get(key("TY-1116-B"))!;
  assert.deepEqual(b.lines.filter((line) => line.issues.length).map((line) => line.delta).sort((x, y) => x! - y!), [-200, 200]);
  assert.equal(b.summary.unresolvedLines, 2);
  assert.equal(b.summary.status, "line_review");
});

test("posting period, as-of history and bank deposits use different clocks", () => {
  const book = openBook(rows());
  const first = { from: "2026-11-06", to: "2026-11-08" };
  const before = calculateProfit(book, first, "all").totals;
  assert.equal(before.refunds, 0);
  assert.equal(before.charges.cogs, 65500);
  const returnOnly = calculateProfit(book, { from: "2026-11-09", to: "2026-11-09" }, "all").totals;
  assert.equal(returnOnly.orders, 0);
  assert.equal(returnOnly.netSales, -14025);
  assert.equal(returnOnly.charges.cogs, -11000);
  assert.equal(returnOnly.result, -6235);
  const day = reconcileLedger(book, { from: "2026-11-15", to: "2026-11-15" }, "all");
  const a = day.batches.get(key("TY-1114-A"))!.summary;
  assert.equal(a.posted, 79635); // previous day's statement is included for a batch touched today
  assert.equal(a.bank, 50000);
  assert.equal(a.bankDelta, -29635); // does not see tomorrow's second transfer
  assert.equal(day.totals.bankInPeriod, 50000);
  assert.equal(day.batches.has(key("TY-1117-C")), false);
  assert.equal(day.open.some(({ row }) => row.event.id === "S-05"), true);
});

test("refunds and reversals enforce same sale/channel, balance per date, and original caps", () => {
  const input = rows();
  assert.throws(() => openBook(edit(input, "R-02", { amount: 100_000 })), { code: "refund-balance" });
  assert.throws(() => openBook(edit(input, "R-01", { units: 4 })), { code: "refund-balance" });
  assert.throws(() => openBook(edit(input, "R-03", { amount: 14026 })), { code: "refund-reversal" });
  assert.throws(() => openBook(edit(input, "R-03", { saleId: "S-02" })), { code: "refund-reversal" });
  assert.throws(() => openBook(edit(input, "R-01", { channel: "Hepsiburada" })), { code: "sale-anchor" });
  assert.throws(() => openBook(edit(input, "R-02", { date: "2026-11-05" })), { code: "sale-anchor" });
  assert.throws(() => openBook(edit(input, "C-04", { amount: -33001 })), { code: "cogs-balance" });
  const extraOverCap = row({ kind: "refund", id: "R-04", channel: "Trendyol", date: "2026-11-13", saleId: "S-01", units: 0, amount: 68_000 });
  assert.throws(() => openBook([...input, extraOverCap]), { code: "refund-balance" }); // later refund cancellation does not cure history
});

test("split assignments cannot spend a source twice; external expenses are not platform deductions", () => {
  const input = rows();
  assert.throws(() => openBook(edit(input, "A-06", { amount: 26001 })), { code: "allocation-balance" });
  assert.throws(() => openBook(edit(input, "A-06", { amount: -26000 })), { code: "allocation-sign" });
  assert.throws(() => openBook(edit(input, "A-06", { date: "2026-11-01" })), { code: "allocation-anchor" });
  assert.throws(() => openBook(edit(input, "A-04", { sourceId: "C-01" })), { code: "allocation-cash" });
  assert.throws(() => openBook(edit(input, "A-08", { batchId: "OTHER" })), { code: "allocation-reversal" });
  assert.throws(() => openBook(edit(input, "A-08", { amount: -25001 })), { code: "allocation-reversal" });
  assert.throws(() => openBook(edit(input, "A-07", { amount: 25001 })), { code: "allocation-balance" }); // exceeds limit on 15th even if reversed on 16th
});

test("observation-only batches compare statements to bank without fabricating expected amounts", () => {
  const input = rows();
  const sample: LedgerEvent[] = [
    { kind: "statement", channel: "Hepsiburada", id: "ST-01", date: scope.to, batchId: "TY-1114-A", sourceKind: "sale", sourceId: "S-01", amount: -1200 },
    { kind: "transfer", channel: "Hepsiburada", id: "BK-01", date: scope.to, batchId: "TY-1114-A", amount: -1400 },
  ];
  const mixed = openBook([...input, ...sample.map(row)]);
  const cash = reconcileLedger(mixed, scope, "Hepsiburada");
  assert.equal(cash.batches.size, 1);
  const { summary, lines } = cash.batches.get(groupKey("Hepsiburada", "TY-1114-A"))!;
  assert.equal(summary.expected, null);
  assert.equal(summary.platformDelta, null);
  assert.equal(summary.bankDelta, -200);
  assert.deepEqual(lines[0].issues, ["unknown_source", "missing_allocation"]);
  assert.equal(calculateProfit(mixed, scope, "Hepsiburada").totals.result, null);
  assert.equal(reconcileLedger(mixed, scope, "Trendyol").totals.bankInPeriod, controls.bankInPeriod);
});

test("statement references with impossible dates stay in observed totals and trigger review", () => {
  const book = openBook(edit(rows(), "ST-01", { date: "2026-11-05" }));
  const { batches } = reconcileLedger(book, scope, "all");
  const a = batches.get(key("TY-1114-A"))!;
  assert.equal(a.summary.posted, 79635);
  assert(a.lines.find((line) => line.sourceId === "S-01")?.issues.includes("before_source"));
  const earlyScope = { ...scope, from: "2026-11-05", to: "2026-11-05" };
  const early = reconcileLedger(book, earlyScope, "all").batches.get(key("TY-1114-A"))!;
  assert.equal(early.summary.expected, null);
  assert.equal(early.summary.posted, 60000);
  assert(early.lines[0].issues.includes("unknown_source"));
  assert.equal(batchEvidence(book, early, earlyScope.to).length, 1);
});

test("idempotence ignores CSV order/decimal formatting, rejects conflicting stable IDs and duplicate sale lines", () => {
  const original = rows();
  const reordered = sampleFiles.map((file) => {
    const [head, ...lines] = file.csv.trim().split("\n");
    return { ...file, csv: [head, ...lines.reverse()].join("\r\n").replace(",900.00,40.00", ",900,40.0") };
  });
  const same = mergeLedger(original, readLedgerPackage(reordered.reverse()).rows);
  assert.equal(same.added.length, 0);
  assert.equal(same.duplicates, original.length);
  assert.throws(() => mergeLedger(original, edit(original, "S-01", { gross: 91000 })), { code: "conflict" });
  assert.throws(() => mergeLedger(original, [edit(original, "S-01", { id: "DIFF" })[0]]), { code: "line" });
  assert.deepEqual(openBook([...original].reverse()).rows.map(({ event }) => keyOf(event)), openBook(original).rows.map(({ event }) => keyOf(event)));
});

test("CSV import requires explicit digits, rejects sub-kuruş and invalid dates, and keeps audit record numbers", () => {
  function invalid(change: (csv: string) => string) {
    return [{ ...sampleFiles[0], csv: change(sampleFiles[0].csv) }];
  }
  assert.throws(() => readLedgerPackage(invalid((csv) => csv.replace("900.00", "900.0015"))), /sales\.csv · kayıt 2/);
  assert.throws(() => readLedgerPackage(invalid((csv) => csv.replace("900.00", "+900.00"))), { code: "row" });
  assert.throws(() => readLedgerPackage(invalid((csv) => csv.replace("2026-11-06", "2026-02-30"))), { code: "row" });
  assert.throws(() => readLedgerPackage(invalid((csv) => csv.replace("order_id", "order"))), { code: "header" });
  assert.throws(() => readLedgerPackage([{ ...sampleFiles[0], name: "../sales.csv" }]), { code: "file" });
  assert.throws(() => readLedgerPackage([sampleFiles[0], sampleFiles[0]]), { code: "kind" });
  const fixture: LedgerFile = { ...sampleFiles[0], csv: `\uFEFF${sampleFiles[0].csv}`.replace("Kamp Termosu", '"Termos, \"\"Kamp\"\""') };
  const [one] = readLedgerPackage([fixture]).rows;
  assert.equal(one.origin.row, 2);
  assert.equal(one.event.kind === "sale" && one.event.product, 'Termos, "Kamp"');
});

test("export pins cutoffs and provenance, neutralizes formula cells and preserves signed kuruş", () => {
  const input = edit(rows(), "S-03", { product: "=2+2" });
  const book = openBook(input);
  const profit = profitCsv(scope, calculateProfit(book, scope, "all"));
  assert.match(profit, /"'=2\+2"/);
  assert.match(profit, /TRY-LEDGER-1,1,2026-11-06,2026-11-18/);
  const batch = reconcileLedger(book, scope, "all").batches.get(key("TY-1116-B"))!;
  const evidence = batchEvidence(book, batch, scope.to);
  assert(evidence.some(({ row, role }) => row.event.id === "R-01" && role === "source")); // linked reversal cites original refund
  const csv = evidenceCsv(scope, batch, evidence);
  assert.match(csv, /"R-01",2026-11-09.*"refunds.csv",2,/);
  assert.equal(tryText(0), "0.00");
  assert.equal(tryText(null), "");
  assert.equal(tryText(-1), "-0.01");
  const max = maxAmountCents * maxLedgerEvents;
  assert(Number.isSafeInteger(max * 2));
  assert.equal(tryText(max), "29999999999700.00");
});
