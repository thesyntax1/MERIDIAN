import assert from "node:assert/strict";
import { test } from "node:test";
import { readCsv } from "./csv";
import { auditView, calculateAudit } from "./ledger/audit";
import { auditCsv } from "./ledger/audit-export";
import { auditEvidenceHref, auditFilename, auditHref, auditMode, auditOptions, auditParams, auditScope } from "./ledger/audit-query";
import { readExampleAudit } from "./ledger/audit-sample";
import { openBook } from "./ledger/book";
import type { LedgerScope } from "./ledger/contracts";
import { readLedgerPackage } from "./ledger/input";
import type { StoredRow } from "./ledger/model";
import { sampleFiles } from "./ledger/sample";
import { makeLedgerView } from "./ledger/view";

const scope: LedgerScope = { version: 1, from: "2026-11-06", to: "2026-11-18", channel: "Trendyol" };
const input = readLedgerPackage(sampleFiles).rows.map((r) => ({ ...r, version: 1 }));
const book = openBook(input);
const url = (path: string) => new URL(path, "https://meridian.test");
const first = { version: 1, to: "2026-11-15" };
function row(event: StoredRow["event"], version = 2): StoredRow { return { event, origin: { file: "new.csv", row: 2 }, version }; }
function bank(amount: number, date: string, batchId = "TY-1114-A") {
  return row({ kind: "transfer", id: "NEW-BANK", date, batchId, channel: "Trendyol", amount });
}

test("audit ranks only observed negative SKU, statement and bank results, without adding them", () => {
  const result = calculateAudit(book, scope, null);
  assert.deepEqual(result.counts, { product: 1, statement: 1, bank: 1, coverage: 4 });
  assert.deepEqual(result.totals, { result: 89900, costedLines: 6, missingCostLines: 1, comparableSkus: 4, skuDeficit: 1000,
    comparablePlatform: 4, platformBelow: 1690, comparableBank: 3, bankBelow: 400, unassigned: 3410, movements: 64 });
  assert.deepEqual(result.items.slice(0, 3).map((x) => [x.kind, x.id, x.difference]), [
    ["statement_below", "TY-1114-A", -1690], ["sku_loss", "SKU-T05", -1000], ["bank_below", "TY-1114-A", -400],
  ]);
  assert.deepEqual(result.items.filter(({ lane }) => lane === "coverage").map(({ id, kind, difference, count, missing }) => [id, kind, difference, count, missing]), [
    ["SKU-T04", "cost_missing", null, 1, undefined], ["TY-1116-B", "line_review", 0, 2, undefined],
    ["TY-1117-C", "stage_missing", null, null, "bank"], ["TY-1118-D", "stage_missing", null, null, "statement"],
  ]);
  assert.ok(result.items.every(({ id }) => id !== "TY-1118-Z"), "recorded zero has all three sides");
  assert.equal(result.followUp, null);
  assert.deepEqual(auditView(result, 2, "bank", 99, 1).items.items.map((x) => x.kind), ["bank_below"]);
  assert.equal(auditView(result, 2, "bank", 99, 1).priority?.kind, "statement_below");
});

test("SKU without COGS is not called a loss even when its partial result is negative", () => {
  const missing = row({ kind: "charge", id: "UNPRICED", date: "2026-11-18", channel: "Trendyol", saleId: "S-05", category: "shipping", amount: 20000, cash: "external" });
  const result = calculateAudit(openBook([...input, missing]), { ...scope, version: 2 }, null);
  const items = result.items.filter(({ id }) => id === "SKU-T04");
  assert.deepEqual(items.map(({ kind, observed, difference, count }) => [kind, observed, difference, count]), [["cost_missing", -1075, null, 1]]);
  assert.equal(result.totals.skuDeficit, 1000);
});

test("known prior cost, late refund and absent sources stay distinct", () => {
  const cut = { ...scope, from: "2026-11-09", to: "2026-11-09" };
  const result = calculateAudit(book, cut, null);
  assert.equal(result.totals.result, -6235);
  assert.equal(result.totals.costedLines, 1);
  assert.deepEqual(result.items.map((x) => [x.id, x.kind, x.periodSales, x.difference]), [["SKU-T01", "sku_loss", false, -3025]]);
  assert.equal(result.totals.bankBelow, null);
  assert.equal(result.totals.platformBelow, null);
  const blank = calculateAudit(book, { ...scope, channel: "Hepsiburada" }, first);
  assert.equal(blank.totals.result, null);
  assert.equal(blank.totals.skuDeficit, null);
  assert.equal(blank.totals.bankBelow, null);
  assert.equal(blank.followUp?.netMovement, null);
});

test("follow-up reconciles the same statement and tracks both positive and reversing bank movements", () => {
  const result = calculateAudit(book, scope, first);
  const after = result.followUp!;
  assert.equal(after.candidates, 1);
  assert.equal(after.netMovement, 29235);
  assert.deepEqual(after.rows[0], {
    batch: "TY-1114-A", channel: "Trendyol", statement: 79635, beforeBank: 50000, afterBank: 79235,
    beforeGap: -29635, afterGap: -400, netMovement: 29235, movements: 1,
    records: [{ id: "BK-02", date: "2026-11-16", amount: 29235, file: "transfers.csv", row: 3, version: 1 }],
  });
  const reversal = calculateAudit(openBook([...input, bank(-600, "2026-11-18")]), { ...scope, version: 2 }, { version: 1, to: "2026-11-17" });
  assert.equal(reversal.followUp?.netMovement, -600);
  assert.equal(reversal.followUp?.rows[0]?.afterGap, -1000);
  assert.equal(reversal.totals.result, 89900);
  const unchanged = calculateAudit(book, scope, { version: 1, to: "2026-11-17" });
  assert.equal(unchanged.followUp?.netMovement, 0); // Compared, but no movement, unlike not measured.
});

test("follow-up excludes backdated arrivals and any statement change, even offsetting rows", () => {
  const cut = { ...scope, version: 2 };
  const dated = calculateAudit(openBook([...input, bank(400, "2026-11-15")]), cut, first).followUp!;
  assert.deepEqual(dated.excluded, { changedStatement: 0, olderBankArrived: 1 });
  assert.equal(dated.netMovement, null);
  const adjust = (id: string, amount: number) => row({ kind: "statement", id, date: "2026-11-18", channel: "Trendyol", batchId: "TY-1114-A", amount });
  const changed = calculateAudit(openBook([...input, adjust("CHANGE-1", 100), adjust("CHANGE-2", -100)]), cut, first).followUp!;
  assert.equal(changed.excluded.changedStatement, 1);
  assert.equal(changed.rows.length, 0);
  assert.equal(changed.netMovement, null);
});

test("audit link binds workspace, dates, version, baseline and specific proof; alternative modes never fall through", () => {
  const link = url(auditHref({ workspace: "private-test", scope, baseline: first, lane: "bank", page: 2, followPage: 3 })).searchParams;
  assert.equal(auditMode(link, "private-test", true), "private");
  assert.equal(auditMode(link, "different", true), "mismatch");
  assert.equal(auditMode(link, undefined, true), "mismatch");
  assert.equal(auditMode(link, undefined, false), "loading");
  assert.equal(auditMode(new URLSearchParams("version=1"), undefined, true), "invalid");
  assert.equal(auditMode(new URLSearchParams("demo=1&workspace=private-test"), "private-test", true), "invalid");
  assert.equal(auditMode(new URLSearchParams("demo=1&demo=1"), undefined, true), "invalid");
  assert.equal(auditMode(new URLSearchParams("demo=1"), "private-test", true), "demo");
  link.delete("workspace");
  const result = auditOptions(link);
  assert.deepEqual(auditScope(result, 2, scope), scope);
  assert.deepEqual([result.baseline, result.lane, result.page, result.followPage], [first, "bank", 2, 3]);
  const payout = url(auditEvidenceHref({ ...scope, channel: "all" }, { workspace: "private-test" }, { target: "batch", id: "TY-1114-A", channel: "Trendyol" }));
  assert.equal(payout.pathname, "/finans-defteri");
  assert.deepEqual(Object.fromEntries(payout.searchParams), { workspace: "private-test", ...scope, version: "1", channel: "all", batch: "TY-1114-A", batchChannel: "Trendyol" });
  const sku = url(auditEvidenceHref({ ...scope, channel: "all" }, { demo: true }, { target: "sku", id: "SKU-T05", channel: "Trendyol" }));
  assert.deepEqual(Object.fromEntries(sku.searchParams), { ...scope, version: "1", demo: "1", sku: "SKU-T05", tab: "profit" });
});

test("scope parser rejects malformed periods, later baselines, missing pins and unsupported export options", () => {
  const q = auditParams({ scope, baseline: first });
  for (const raw of ["from=2026-02-30", "version=1", "format=csv", "extra=something", "followPage=1", "lane=debit", "page=0", "page=1&page=1", "format=xlsx", "before=2026-11-06"])
    assert.throws(() => auditOptions(new URLSearchParams(raw)), { status: 400 }, raw);
  for (const [key, value] of [["before", scope.to], ["before", "2026-11-01"], ["beforeVersion", "2"]]) {
    const params = new URLSearchParams(q); params.set(key, value);
    assert.throws(() => auditScope(auditOptions(params), 2, scope), { status: 400 });
  }
  q.set("version", "3");
  assert.throws(() => auditScope(auditOptions(q), 1, scope), { status: 404 });
});

test("report has exact TRY values, separate filter and sample mark, safe text and pinned proof", () => {
  const maliciousName = input.map((r): StoredRow => r.event.kind === "sale" && r.event.sku === "SKU-T05" ? { ...r, event: { ...r.event, product: '=TEXT(1,"sample")' } } : r);
  const data = calculateAudit(openBook(maliciousName), scope, first);
  const csv = auditCsv(data, "all", { demo: true });
  assert.equal(csv.charCodeAt(0), 0xFEFF);
  const [head, ...rows] = readCsv(csv);
  const byKind = (k: string) => rows.filter((r) => r[head.indexOf("kind")] === k).map((r) => Object.fromEntries(head.map((h, i) => [h, r[i]])));
  assert.ok(rows.every((r) => r.length === head.length && r[head.indexOf("source_mode")] === "synthetic"));
  const [sku] = byKind("sku_loss");
  assert.equal(sku.description, "'=TEXT(1,\"sample\")");
  assert.equal(sku.difference_try, "-10.00");
  assert.equal(sku.reference_try, "");
  assert.equal(url(sku.evidence_path).searchParams.get("sku"), "SKU-T05");
  assert.equal(byKind("stage_missing").find((r) => r.reference_id === "TY-1117-C")?.observed_try, "");
  assert.equal(byKind("line_review")[0].difference_try, "0.00");
  assert.equal(byKind("bank_follow_up")[0].difference_try, "292.35");
  assert.equal(byKind("bank_follow_up")[0].baseline_bank_delta_try, "-296.35");
  const privateCsv = auditCsv(data, "bank", { workspace: "own-test" });
  assert.match(privateCsv, /,private,bank,/);
  assert.match(privateCsv, /workspace=own-test&version=1/);
  assert.doesNotMatch(privateCsv, /,sku_loss,|demo=1/);
  assert.match(privateCsv, /,recorded_period,/);
  assert.match(auditFilename(scope, { demo: true }), /ornek-v1/);
  assert.deepEqual(readExampleAudit(auditParams({ scope, baseline: first })).view, auditView(calculateAudit(book, scope, first), 1, "all", 1, 1));
});

test("SKU proof reconciles the exact movement amounts and lists only same SKU and scope", () => {
  const view = makeLedgerView(book, scope, { head: 1, bounds: scope, history: [], selectedReceipt: null, status: "all", sku: "SKU-T05", batchPage: 1, openPage: 1, skuPage: 1 });
  assert.equal(view.profit.skus.count, 1);
  assert.equal(view.profit.focusRecords?.count, 3);
  assert.equal(view.profit.focusRecords?.items.reduce((sum, r) => sum + r.impact, 0), -1000);
  assert.equal(view.profit.skus.items[0].result, -1000);
  assert.equal(view.profit.totals.result, 89900);
  assert.deepEqual(view.profit.focusRecords?.items.find((r) => r.row.event.id === "S-07")?.row.origin, { file: "sales.csv", row: 8 });
});
