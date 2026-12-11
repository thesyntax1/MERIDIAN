import assert from "node:assert/strict";
import { test } from "node:test";
import { buildCloseSample, closeSample, closeSampleComparison, closeSampleDay } from "./close-intake-sample";
import { payoutComparisonSheet, payoutFollowUpPick, payoutReviewSheet } from "./command/payout-close";
import { buildPayoutComparison, payoutComparisonPage } from "./command/payout-comparison";
import { demoReview } from "./command/sample";
import { openBook } from "./ledger/book";
import { readLedgerPackage } from "./ledger/input";

const key = "recovery:ty:TY-1114-A", baseline = { key, version: 1, to: closeSampleDay };
const pick = { key, before: 1, after: 2, to: closeSampleDay, page: 1 };
const signal = () => new AbortController().signal;

test("follow-up uses the open review, including its inclusive cutoff, not the adjacent version or today's date", () => {
  assert.deepEqual(payoutFollowUpPick({ ...baseline, to: "2026-11-17" }, 5), { ...pick, after: 5, to: "2026-11-17" });
  assert.equal(payoutFollowUpPick(baseline, 1), null);
  assert.equal(payoutFollowUpPick(baseline, 0), null);
});

test("a review sheet pins its basis, distinguishes absent bank evidence and stays free of file and order data", () => {
  const { review: { item } } = demoReview({ ...baseline, key: "recovery:ty:TY-1117-C", linePage: 1, proofPage: 1 });
  const sheet = payoutReviewSheet(item, "private");
  assert.deepEqual(sheet.scope, { ...baseline, key: item.key });
  assert.equal(sheet.difference, undefined);
  assert.deepEqual(sheet.missing, ["Independent bank observation"]);
  assert.deepEqual(sheet.amounts.slice(2).map((a) => a.current), [null, 0, null]);
  assert.match(sheet.next, /independent bank record/);
  const absentEffects = JSON.stringify(sheet);
  assert.doesNotMatch(absentEffects, /\.csv|recordId|orderId|workspaceId|\"origin\"/i);
});

test("the rehearsal's later comparison extends the applied statement at a fixed cut, leaving the source intact", async () => {
  const { book, entry } = buildCloseSample([{ ...closeSample, name: "local-practice-statement.csv" }]);
  assert.ok(entry);
  const transport = closeSampleComparison(book, baseline);
  const result = await transport.read(pick, signal());
  assert.equal(book.rows.length, 64);
  assert.ok(book.rows.some((r) => r.origin.file === "local-practice-statement.csv"));
  assert.deepEqual(result.before, Object.fromEntries(Object.entries(entry.item).filter(([name]) => name in result.before!)));
  assert.deepEqual([result.payoutRows, result.linkedRows, result.outside, result.records.items[0].id], [1, 0, 0, "CLOSE-SAMPLE-BANK-ADD"]);
  assert.match(await transport.csv(pick, signal()), /synthetic-close-bank-addendum\.csv/);
  assert.doesNotMatch(await transport.csv(pick, signal()), /DEMO-BANK-ADD/);
  await assert.rejects(transport.read({ ...pick, to: "2026-11-17" }, signal()), { status: 404 });
  await assert.rejects(transport.read(pick, AbortSignal.abort()), { name: "AbortError" });
  const sheet = payoutComparisonSheet(result, "synthetic");
  assert.deepEqual(sheet.scope, { ...baseline, version: 2 });
  assert.deepEqual(sheet.difference, { baseline: 1, headline: "Recorded bank and statement totals now agree", payoutRows: 1, linkedRows: 0, outside: 0 });
  assert.deepEqual(sheet.amounts.slice(2).map(({ earlier, current, change }) => [earlier, current, change]), [[79235, 79635, 400], [-1690, -1690, 0], [-400, 0, 400]]);
  assert.deepEqual([sheet.missing, sheet.unresolvedLines], [[], 3]);
  assert.match(sheet.next, /original statement and fee terms/);
  assert.doesNotMatch(JSON.stringify(sheet), /CLOSE-SAMPLE-BANK-ADD|\.csv/);
});

test("an observed zero is new evidence, not a money change from a missing bank amount", () => {
  const { book } = buildCloseSample([closeSample]);
  const { rows: appended } = readLedgerPackage([{ kind: "transfer", name: "observed.csv", csv: "event_id,date,channel,batch_id,amount\nZERO-OBSERVED,2026-11-18,Trendyol,TY-1117-C,0.00\n" }]);
  const extended = openBook([...book.rows, ...appended.map((row) => ({ ...row, version: 2 }))]);
  const compared = payoutComparisonSheet(payoutComparisonPage(buildPayoutComparison(extended, { ...pick, key: "recovery:ty:TY-1117-C" }), 1), "private");
  assert.equal(compared.difference?.headline, "Bank observation now present");
  assert.deepEqual(compared.amounts[2], { label: "Bank observed", earlier: null, current: 0, change: null });
  assert.deepEqual(compared.missing, []);
  const excluded = payoutComparisonSheet(payoutComparisonPage(buildPayoutComparison(extended, { ...pick, key: "recovery:ty:TY-1117-C", to: "2026-11-17" }), 1), "private");
  assert.equal(excluded.difference?.outside, 1);
  assert.equal(excluded.difference?.headline, "No payout evidence changed through this date");
});

test("a fully matched later cut stays printable even when it drops out of Recovery", () => {
  const { rows } = readLedgerPackage([
    { kind: "sale", name: "sales.csv", csv: "event_id,date,channel,order_id,line_id,sku,product,units,gross,seller_discount\nS,2024-10-02,Trendyol,O,L,SKU,Sample,1,50.00,0\n" },
    { kind: "allocation", name: "allocation.csv", csv: "event_id,date,channel,batch_id,source_kind,source_id,amount,reverses\nA,2024-10-03,Trendyol,BATCH,sale,S,50.00,\n" },
    { kind: "statement", name: "statement.csv", csv: "event_id,date,channel,batch_id,source_kind,source_id,amount\nST,2024-10-04,Trendyol,BATCH,sale,S,50.00\n" },
    { kind: "transfer", name: "observed.csv", csv: "event_id,date,channel,batch_id,amount\nT,2024-10-04,Trendyol,BATCH,50.00\n" },
  ]);
  const book = openBook(rows.map((row) => ({ ...row, version: row.event.kind === "transfer" ? 2 : 1 })));
  const sheet = payoutComparisonSheet(payoutComparisonPage(buildPayoutComparison(book, { ...pick, key: "recovery:ty:BATCH", to: "2024-10-04" }), 1), "private");
  assert.equal(sheet.status, "amounts_equal");
  assert.equal(sheet.unresolvedLines, 0);
  assert.match(sheet.next, /Verify the original records/);
  assert.doesNotMatch(sheet.next, /recovered|payment confirmed/i);
});
