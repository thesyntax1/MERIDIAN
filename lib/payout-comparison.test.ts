import assert from "node:assert/strict";
import { test } from "node:test";
import { readCsv } from "./csv";
import { buildPayoutComparison, comparisonParams, payoutComparisonCsv, payoutComparisonHeadline, payoutComparisonPage, payoutComparisonValues } from "./command/payout-comparison";
import { readPayoutComparison } from "./command/input";
import { demoPayoutComparison } from "./command/sample";
import { openBook } from "./ledger/book";
import { ledgerHeaders, readLedgerPackage } from "./ledger/input";
import { groupKey, type LedgerKind, type StoredRow } from "./ledger/model";
import { reconcileLedger } from "./ledger/reconcile";
import { sampleFiles } from "./ledger/sample";

const to = "2026-11-18", pick = { key: "recovery:ty:TY-1114-A", before: 1, after: 2, to, page: 1 };
const base = readLedgerPackage(sampleFiles).rows.map((row) => ({ ...row, version: 1 }));
const rows = (kind: LedgerKind, text: string, version = 2, name = `${kind}-comparison.csv`): StoredRow[] =>
  readLedgerPackage([{ kind, name, csv: `${ledgerHeaders[kind].join(",")}\n${text}\n` }]).rows.map((row) => ({ ...row, version }));
const bank = rows("transfer", `CHECK-NEW,${to},Trendyol,TY-1114-A,4.00`);
const extended = openBook([...base, ...bank]);

test("same-cutoff payout comparison reconciles both stage changes separately and explains exactly one bank addition", async () => {
  const result = buildPayoutComparison(extended, pick);
  assert.deepEqual(payoutComparisonValues(result).map((m) => [m.key, m.before, m.after, m.change]), [
    ["expected", 81325, 81325, 0], ["posted", 79635, 79635, 0], ["bank", 79235, 79635, 400],
    ["platformDelta", -1690, -1690, 0], ["bankDelta", -400, 0, 400], ["unresolvedLines", 3, 3, 0],
  ]);
  assert.equal(payoutComparisonHeadline(result), "Recorded bank and statement totals now agree");
  assert.deepEqual(result.records.map((r) => [r.id, r.kind, r.version, r.payoutAmount, r.role, r.addition]), [["CHECK-NEW", "transfer", 2, 400, "payout", "imported"]]);
  for (const [book, snapshot] of [[openBook(base), result.before], [extended, result.after]] as const) {
    assert.deepEqual(snapshot, reconcileLedger(book, { from: "2000-01-01", to }, "Trendyol").batches.get(groupKey("Trendyol", result.id))?.summary);
  }
  const sample = await demoPayoutComparison.read(pick, new AbortController().signal);
  assert.deepEqual(payoutComparisonValues(sample), payoutComparisonValues(result));
  assert.equal(sample.records.items[0].id, "DEMO-BANK-ADD");
});

test("bank and statement alignment caused by statement rows does not masquerade as a changed bank total", () => {
  const adjusted = openBook([...base, ...rows("statement", `CHECK-ST,${to},Trendyol,TY-1114-A,,,-4.00`)]);
  const result = buildPayoutComparison(adjusted, pick);
  assert.equal(result.after.bankDelta, 0);
  assert.equal(result.after.platformDelta, -2090);
  assert.equal(result.before?.bank, result.after.bank);
  assert.equal(result.records[0].kind, "statement");
  assert.equal(payoutComparisonHeadline(result), "Bank and statement now agree; bank total is unchanged");
});

test("fixed cuts ignore later-dated and subsequent-version records, preserving a stable download", () => {
  const oldCut = buildPayoutComparison(extended, { ...pick, to: "2026-11-17" });
  assert.equal(oldCut.before?.bankDelta, -400);
  assert.equal(oldCut.after.bankDelta, -400);
  assert.equal(oldCut.outside, 1);
  assert.equal(oldCut.records.length, 0);
  assert.equal(payoutComparisonHeadline(oldCut), "No payout evidence changed through this date");
  const v3 = openBook([...extended.rows, ...rows("transfer", `CHECK-V3,${to},Trendyol,TY-1114-A,99.00`, 3)]);
  assert.equal(payoutComparisonCsv(buildPayoutComparison(v3, pick), "private"), payoutComparisonCsv(buildPayoutComparison(extended, pick), "private"));
});

test("missing observations stay distinct from recorded zero, and comparisons can include balanced and newly visible payouts", () => {
  const book = openBook([...base, ...rows("transfer", `CHECK-ZERO,${to},Trendyol,TY-1117-C,0.00\nCHECK-OTHER,${to},Hepsiburada,TY-1117-C,7.25`)]);
  const result = buildPayoutComparison(book, { ...pick, key: "recovery:ty:TY-1117-C" });
  const bank = payoutComparisonValues(result).find((m) => m.key === "bank")!;
  assert.deepEqual([bank.before, bank.after, bank.change], [null, 0, null]);
  assert.equal(result.after.bankDelta, -15000);
  assert.equal(payoutComparisonHeadline(result), "Bank observation now present");
  const other = buildPayoutComparison(book, { ...pick, key: "recovery:hb:TY-1117-C" });
  assert.equal(other.before, null);
  assert.equal(other.after.bank, 725);
  const balanced = buildPayoutComparison(book, { ...pick, key: "recovery:ty:TY-1118-Z" });
  assert.equal(balanced.after.status, "amounts_equal");
  assert.equal(balanced.after.bank, 0);
  assert.throws(() => buildPayoutComparison(book, { ...pick, key: "recovery:web:TY-1117-C" }), { status: 404 });
});

test("imported sources and older context are not counted as new payout money", () => {
  const priorStatement = rows("statement", `WAIT-S,${to},Trendyol,LINKED-CASE,sale,SALE-FOUND,12.00`, 1);
  const foundSale = rows("sale", "SALE-FOUND,2026-11-16,Trendyol,ORDER-FOUND,1,SKU-F,Earlier sale,1,12.00,0.00");
  const newStatement = rows("statement", `CHECK-LINK,${to},Trendyol,TY-1118-D,sale,S-04,5.50`);
  const book = openBook([...base, ...priorStatement, ...foundSale, ...newStatement]);
  const source = buildPayoutComparison(book, { ...pick, key: "recovery:ty:LINKED-CASE" });
  assert.deepEqual([source.payoutRows, source.linkedRows], [0, 1]);
  assert.equal(payoutComparisonHeadline(source), "Payout evidence changed; stage totals are unchanged");
  assert.deepEqual(source.records.map((r) => [r.id, r.payoutAmount, r.addition]), [["SALE-FOUND", null, "imported"]]);
  const prior = buildPayoutComparison(book, { ...pick, key: "recovery:ty:TY-1118-D" });
  assert.deepEqual(prior.records.map((r) => [r.id, r.version, r.payoutAmount, r.addition]), [["CHECK-LINK", 2, 550, "imported"], ["S-04", 1, null, "older_context"]]);
});

test("comparison pages are bounded; full CSV includes every record with fixed provenance and formula-safe file names", () => {
  const more = rows("transfer", Array.from({ length: 25 }, (_, i) => `PAGE-${i},${to},Trendyol,TY-1114-A,0.01`).join("\n"), 2, "=QB, bank.csv");
  const cmp = buildPayoutComparison(openBook([...base, ...more]), pick);
  const second = payoutComparisonPage(cmp, 2).records, last = payoutComparisonPage(cmp, 50).records;
  assert.deepEqual([second.page, second.items.length, last.page, last.items.length, second.count], [2, 10, 3, 5, 25]);
  const [header, ...records] = readCsv(payoutComparisonCsv(cmp, "private"));
  assert.ok(records.every((r) => r.length === header.length));
  assert.equal(records.length, 31);
  const at = (key: string) => header.indexOf(key);
  const evidence = records.filter((r) => r[at("row_type")] === "evidence");
  assert.ok(evidence.every((r) => r[at("file")] === "'=QB, bank.csv" && r[at("source_mode")] === "private" && r[at("payout_amount_try")] === "0.01"));
  assert.equal(records.find((r) => r[at("metric")] === "bank")?.[at("change")], "0.25");
});

test("comparison query refuses invalid versions, dates, extra filters and ambiguous export inputs", () => {
  assert.deepEqual(readPayoutComparison(comparisonParams(pick), to), { ...pick, csv: false });
  assert.deepEqual(readPayoutComparison(comparisonParams(pick, true), to), { ...pick, csv: true });
  for (const patch of [{ before: "2" }, { before: "0" }, { after: "30001" }, { after: "2.0" }, { to: "2026-11-19" }, { to: "2026-02-30" }, { compare: "recovery:all:TY-1114-A" }, { review: pick.key }, { format: "csv" }, { workspace: "a" }]) {
    const q = comparisonParams(pick);
    for (const [key, value] of Object.entries(patch)) q.set(key, value!);
    assert.throws(() => readPayoutComparison(q, to), { status: 400 });
  }
  const dup = comparisonParams(pick); dup.append("before", "1");
  assert.throws(() => readPayoutComparison(dup, to), { status: 400 });
});
