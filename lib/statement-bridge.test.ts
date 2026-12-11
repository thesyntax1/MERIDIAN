import assert from "node:assert/strict";
import { test } from "node:test";
import { readReviewLocation } from "./command/input";
import type { ReviewLocation } from "./command/model";
import { recoveryCases, reviewDetail, reviewStatementCsv } from "./command/recovery";
import { commandDay, demoReview, demoStatementLines } from "./command/sample";
import { reviewParams, statementCsv, statementLineNote } from "./command/statement-lines";
import { readCsv } from "./csv";
import { openBook } from "./ledger/book";
import { ledgerHeaders, readLedgerPackage } from "./ledger/input";
import type { LedgerKind } from "./ledger/model";
import { sampleFiles } from "./ledger/sample";

const scope = (id: string, to = commandDay, version = 1): ReviewLocation => ({ key: `recovery:ty:${id}`, to, version, linePage: 1, proofPage: 1 });
const sample = readLedgerPackage(sampleFiles).rows.map((r) => ({ ...r, version: 1 }));
const file = (kind: LedgerKind, rows: string[]) => ({ kind, name: `${kind}-statement-bridge.csv`, csv: `${ledgerHeaders[kind].join(",")}\n${rows.join("\n")}\n` });
const csvRows = (csv: string) => {
  const [head, ...rows] = readCsv(csv);
  assert.ok(rows.every((r) => r.length === head.length));
  return rows.map((r) => Object.fromEntries(head.map((name, i) => [name, r[i]])));
};

test("balanced statement and bank totals do not hide offsetting normalized source comparisons", () => {
  const pick = scope("TY-1116-B"), all = demoReview(pick).review;
  assert.deepEqual(all.statement, { lower: -200, higher: 200, net: 0, offset: 200, counts: { all: 5, lower: 1, higher: 1, unpaired: 0, issues: 2 } });
  assert.equal(all.item.bankDelta, 0);
  assert.equal(all.reasons.find((r) => r.label === "Sales after seller discounts")?.delta, 0);
  const lower = demoReview({ ...pick, lineFilter: "lower" }).review;
  const higher = demoReview({ ...pick, lineFilter: "higher" }).review;
  assert.deepEqual(lower.lines.items.map((r) => [r.sourceId, r.delta, r.paired]), [["S-01", -200, true]]);
  assert.deepEqual(higher.lines.items.map((r) => [r.sourceId, r.delta, r.paired]), [["S-03", 200, true]]);
  assert.deepEqual(demoReview({ ...pick, lineFilter: "issues" }).review.lines.items, [...lower.lines.items, ...higher.lines.items]);
  assert.equal(demoReview({ ...pick, lineFilter: "unpaired" }).review.lines.count, 0);
  assert.deepEqual([lower.statement, higher.statement, lower.records, higher.records], [all.statement, all.statement, all.records, all.records]);
});

test("the full review brief explains the bridge at the same cutoff independent of the selected filter", () => {
  const brief = (pick: ReviewLocation) => demoReview(pick, true).brief;
  const demonstration = brief(scope("TY-1116-B"));
  assert.equal(brief({ ...scope("TY-1116-B"), lineFilter: "higher", proofPage: 2 }), demonstration);
  assert.match(demonstration, /Lower total: -₺2\.00.*\nHigher total: ₺2\.00.*\nNet difference: ₺0\.00\nOffset on each side: ₺2\.00/);
  assert.match(demonstration, /Bank minus statement: ₺0\.00/);
  assert.match(brief(scope("TY-1114-A")), /Unpaired or incomplete: 1 of 6 lines\nIf one side is missing/);
  assert.match(brief(scope("TY-1118-D")), /STATEMENT LINE BRIDGE[^\n]*\nNot comparable at this cutoff/);
  assert.doesNotMatch(brief(scope("TY-1118-D")), /Offset on each side/);
});

test("unpaired lines can contribute to a comparable batch without a missing side becoming observed zero", () => {
  const pick = scope("TY-1114-A"), review = demoReview({ ...pick, lineFilter: "unpaired" }).review;
  assert.deepEqual(review.statement, { lower: -1690, higher: 0, net: -1690, offset: 0, counts: { all: 6, lower: 3, higher: 0, unpaired: 1, issues: 3 } });
  assert.equal(review.item.bankDelta, -400);
  assert.equal(review.lines.items[0].expected, null);
  assert.equal(review.lines.items[0].posted, -489);
  assert.equal(review.lines.items[0].delta, -489);
  assert.equal(review.lines.items[0].group, "Unmatched or incomplete lines");
  const data = csvRows(demoStatementLines(pick)), unlinked = data.find((r) => r.source_label === "Unlinked statement");
  assert.deepEqual([unlinked?.expected_try, unlinked?.posted_try, unlinked?.line_difference_try, unlinked?.pairing], ["", "-4.89", "-4.89", "unpaired"]);
  assert.equal(data.find((r) => r.metric === "higher_line_total")?.value, "0.00");
  assert.ok(data.every((r) => r.source_mode === "synthetic" && r.batch_id === "TY-1114-A" && r.ledger_version === "1" && !("bank_try" in r)));
});

test("whole-stage absence suppresses signed sums while an absent bank does not suppress comparable statement zeros", () => {
  const pick = scope("TY-1118-D"), missing = demoReview(pick).review;
  assert.deepEqual(missing.statement, { lower: null, higher: null, net: null, offset: null, counts: { all: 1, lower: 0, higher: 0, unpaired: 1, issues: 0 } });
  assert.equal(missing.lines.items[0].expected, 12000);
  assert.equal(missing.lines.items[0].posted, null);
  assert.equal(missing.lines.items[0].delta, null);
  assert.equal(statementLineNote(missing.lines.items[0]), "No two-sided comparison");
  assert.equal(demoReview({ ...pick, lineFilter: "lower" }).review.lines.count, 0);
  const csv = csvRows(demoStatementLines(pick));
  assert.equal(csv.find((r) => r.metric === "statement_minus_expected")?.value, "");
  assert.equal(csv.find((r) => r.metric === "offsetting_amount")?.value, "");
  assert.equal(csv.find((r) => r.section === "line")?.line_difference_try, "");
  const withoutBank = demoReview(scope("TY-1117-C")).review;
  assert.equal(withoutBank.item.bank, null);
  assert.equal(withoutBank.statement.net, 0);
  assert.equal(withoutBank.statement.offset, 0);
});

test("future and predating source references stay unpaired even as the comparable signed contributions change", () => {
  const more = readLedgerPackage([
    file("statement", ["ST-EARLY,2026-11-18,Trendyol,TY-1114-A,sale,SALE-LATER,1.25"]),
    file("sale", ["SALE-LATER,2026-11-19,Trendyol,ORDER-LATER,1,SKU-X,Future order,1,5.00,0.00"]),
    file("allocation", ["PLAN-LATER,2026-11-19,Trendyol,TY-1114-A,sale,SALE-LATER,5.00,"]),
  ]).rows.map((r) => ({ ...r, version: 2 }));
  const book = openBook([...sample, ...more]);
  const get = (to: string) => {
    const pick = scope("TY-1114-A", to, 2), batch = recoveryCases(book, 2, to).entries.get(pick.key)!;
    return reviewDetail(book, batch.item, batch.batch, { ...pick, lineFilter: "unpaired" });
  };
  const cut = get("2026-11-18"), earlyRef = cut.lines.items.find((r) => r.sourceId === "SALE-LATER")!;
  assert.deepEqual([earlyRef.expected, earlyRef.posted, earlyRef.delta, earlyRef.order], [null, 125, 125, null]);
  assert.match(earlyRef.reference, /Unverified/);
  assert.ok(earlyRef.issues.includes("Source record is missing"));
  assert.deepEqual([cut.statement.lower, cut.statement.higher, cut.statement.net, cut.statement.offset], [-1690, 125, -1565, 125]);
  const later = get("2026-11-19"), datedRef = later.lines.items.find((r) => r.sourceId === "SALE-LATER")!;
  assert.deepEqual([datedRef.expected, datedRef.posted, datedRef.delta, datedRef.paired], [500, 125, -375, false]);
  assert.ok(datedRef.issues.includes("Statement predates its source"));
  assert.equal(datedRef.group, "Unmatched or incomplete lines");
  assert.equal(later.statement.net, -2065);
});

test("filtering precedes pagination and the complete CSV includes every normalized comparison once", () => {
  const sales = Array.from({ length: 26 }, (_, i) => `S-BR-${i},2026-11-16,Trendyol,O-BR-${i},1,SKU-BR,Synthetic sale,1,10.00,0.00`);
  const plan = Array.from({ length: 26 }, (_, i) => `A-BR-${i},2026-11-17,Trendyol,BRIDGE-CASE,sale,S-BR-${i},10.00,`);
  const statements = Array.from({ length: 26 }, (_, i) => `P-BR-${i},2026-11-18,Trendyol,BRIDGE-CASE,sale,S-BR-${i},${i === 0 ? "8.00" : i % 2 ? "11.00" : "9.00"}`);
  statements.push("P-SPLIT,2026-11-18,Trendyol,BRIDGE-CASE,sale,S-BR-0,1.00");
  const book = openBook(readLedgerPackage([file("sale", sales), file("allocation", plan), file("statement", statements)]).rows.map((r) => ({ ...r, version: 1 })));
  const pick = scope("BRIDGE-CASE"), payout = recoveryCases(book, 1, pick.to).entries.get(pick.key)!;
  const view = (where: Partial<ReviewLocation>) => reviewDetail(book, payout.item, payout.batch, { ...pick, ...where });
  const p1 = view({ lineFilter: "lower", linePage: 1 }), p2 = view({ lineFilter: "lower", linePage: 2 });
  const filtered = [...p1.lines.items, ...p2.lines.items];
  assert.deepEqual([p1.lines.pages, p1.lines.count, p1.lines.items.length, p2.lines.items.length], [2, 13, 12, 1]);
  assert.ok(filtered.every((r) => r.delta === -100 && r.paired));
  assert.equal(new Set(filtered.map((r) => r.key)).size, 13);
  assert.deepEqual(view({ lineFilter: "higher", linePage: 5 }).statement, p1.statement);
  assert.equal(view({ proofPage: 2, lineFilter: "higher" }).records.page, 2);
  assert.deepEqual([p1.statement.lower, p1.statement.higher, p1.statement.net, p1.statement.offset], [-1300, 1300, 0, 1300]);
  const rows = csvRows(reviewStatementCsv(book, payout.item, payout.batch, "private"));
  const comparisons = rows.filter((r) => r.section === "line");
  assert.equal(comparisons.length, 26);
  assert.equal(comparisons.find((r) => r.source_reference === "S-BR-0")?.posted_try, "9.00");
  assert.equal(rows.find((r) => r.metric === "lower_lines")?.value, "13");
  assert.equal(rows.find((r) => r.metric === "offsetting_amount")?.value, "13.00");
  const unsafe = { ...p1.lines.items[0], reference: '=FORMULA("sales, sample")', order: "@order" };
  const text = csvRows(statementCsv(payout.item, [unsafe], "private")).find((r) => r.section === "line");
  assert.equal(text?.source_label, `'${unsafe.reference}`);
  assert.equal(text?.order_reference, "'@order");
});

test("fixed statement scope rejects mixed filters, repeated keys and paginated CSV requests", () => {
  const pick = { ...scope("TY-1116-B"), lineFilter: "higher" as const, linePage: 2, proofPage: 3 };
  assert.deepEqual(readReviewLocation(reviewParams(pick), commandDay), { ...pick, format: "json" });
  const csv = reviewParams(pick, "csv");
  assert.deepEqual(readReviewLocation(csv, commandDay), { ...scope("TY-1116-B"), lineFilter: "all", format: "csv" });
  assert.equal(readReviewLocation(reviewParams(pick, "brief"), commandDay).format, "brief");
  for (const [name, value] of [["lineFilter", "lower"], ["linePage", "1"], ["proofPage", "1"], ["agenda", "1"], ["workspace", "side"], ["compare", pick.key], ["version", "1"]]) {
    const invalid = new URLSearchParams(csv); invalid.append(name, value);
    assert.throws(() => readReviewLocation(invalid, commandDay), { status: 400 });
  }
  const invalid = reviewParams(pick); invalid.set("lineFilter", "less");
  assert.throws(() => readReviewLocation(invalid, commandDay), { status: 400 });
  assert.throws(() => demoStatementLines({ ...pick, version: 2 }), { status: 404 });
});
