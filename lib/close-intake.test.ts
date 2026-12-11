import assert from "node:assert/strict";
import { test } from "node:test";
import { approvedPayoutHref, importPayoutHref, inspectCloseFiles, payoutAfterImport, readImportLink } from "./close-intake";
import { allowedCloseSample, buildCloseSample, closeSample, closeSampleDay, closeSampleWithIssue } from "./close-intake-sample";
import { reviewDetail } from "./command/recovery";
import type { LedgerImportResult } from "./ledger/contracts";
import { ledgerHeaders, readLedgerPackage } from "./ledger/input";
import { sampleFiles } from "./ledger/sample";

const owner = "b7fd9c42-f59c-47a8-93f3-2be6057a5e61";

test("smart drop identifies all six templates by header, not by a suggestive file name", () => {
  const inputs = sampleFiles.map((f, i) => ({ name: i === 4 ? "bank.csv" : `export-${i}.csv`, csv: `\uFEFF\r\n,,\r\n${f.csv.replaceAll("\n", "\r\n")}` }));
  const view = inspectCloseFiles(inputs);
  assert.deepEqual(view.entries.map((entry) => entry.kind), sampleFiles.map((f) => f.kind));
  assert.deepEqual(view.files?.map(({ name, csv }) => ({ name, csv })), inputs);
  assert.equal(view.entries.find((r) => r.name === "bank.csv")?.kind, "statement");
  assert.equal(readLedgerPackage(view.files, closeSampleDay).rows.length, 64);
});

test("unsupported, reordered and locale-specific headers are not guessed and a mixed selection is atomic", () => {
  for (const csv of ["Settlement Date,Amount\n2026-11-18,4.00", closeSample.csv.replace("event_id,date", "date,event_id"), closeSample.csv.replaceAll(",", ";"), "event_id,date\nST-01,2026-11-18"]) {
    const view = inspectCloseFiles([{ name: "statement.csv", csv }, sampleFiles[0]]);
    assert.equal(view.files, null);
    assert.equal(view.entries[0].kind, null);
    assert.equal(view.entries[0].issue?.record, 1);
    assert.equal(view.entries[1].kind, "sale");
  }
});

test("smart drop tells a malformed TRY field and quotes apart without silently fixing anything", () => {
  const bad = inspectCloseFiles([closeSampleWithIssue], allowedCloseSample);
  assert.equal(bad.files, null);
  assert.deepEqual({ kind: bad.entries[0].kind, record: bad.entries[0].issue?.record, field: bad.entries[0].issue?.field }, { kind: "statement", record: 4, field: "amount" });
  assert.match(bad.entries[0].issue?.message ?? "", /decimal point/);
  assert.throws(() => readLedgerPackage([closeSampleWithIssue]), { code: "row", location: { file: closeSampleWithIssue.name, row: 4, field: "amount" } });
  const quote = inspectCloseFiles([{ ...closeSample, csv: closeSample.csv.replace("R-01,-152.25", 'R-01,"-152.25') }]);
  assert.equal(quote.files, null);
  assert.equal(quote.entries[0].issue?.record, 4);
  assert.equal(quote.entries[0].issue?.field, undefined);
});

test("duplicate file types, unreadable files and aggregate guards prevent any partial approval", () => {
  const duplicates = inspectCloseFiles([closeSample, { ...closeSample, name: "download-2.csv" }]);
  assert.equal(duplicates.files, null);
  assert.ok(duplicates.entries.every((r) => r.issue?.message.includes("More than one")));
  const unreadable = inspectCloseFiles([{ name: "wrong.xlsx", csv: null }, sampleFiles[0]]);
  assert.equal(unreadable.files, null);
  assert.match(unreadable.entries[0].issue!.message, /UTF-8/);
  assert.match(inspectCloseFiles(Array(7).fill(closeSample)).issue!, /one to six/);
  assert.match(inspectCloseFiles([{ name: "too-large.csv", csv: "x".repeat(580001) }]).issue!, /580 KB/);
  const row = <T extends "sale" | "statement" | "transfer">(kind: T, line: string) => ({ name: `${kind}.csv`, csv: `${ledgerHeaders[kind].join(",")}\n${`${line}\n`.repeat(2700)}` });
  const tooMany = inspectCloseFiles([row("sale", "S,2026-11-10,Trendyol,O,1,SKU,Sample,1,4.00,0.00"), row("statement", "ST,2026-11-18,Trendyol,P,sale,S,4.00"), row("transfer", "B,2026-11-18,Trendyol,P,4.00")]);
  assert.match(tooMany.issue!, /8,000/);
  assert.equal(tooMany.files, null);
});

test("public rehearsal accepts only the supplied fixture, and its approved handoff is derived from the newly applied records", () => {
  const unknown = { ...closeSample, csv: closeSample.csv.replace("600.00", "601.00") };
  assert.equal(inspectCloseFiles([unknown], allowedCloseSample).files, null);
  assert.throws(() => buildCloseSample([unknown]), { code: "file" });
  assert.throws(() => buildCloseSample([closeSampleWithIssue]), { code: "row" });
  assert.equal(allowedCloseSample(`\uFEFF${closeSample.csv.replaceAll("\n", "\r\n")}`), true);
  const { proof, book, entry } = buildCloseSample([closeSample]);
  assert.deepEqual([proof.added, proof.duplicates, proof.afterEvents, proof.affectedCount], [16, 0, 64, 4]);
  assert.deepEqual(proof.payout, { key: "recovery:ty:TY-1114-A", version: 1, to: closeSampleDay, id: "TY-1114-A", channel: "Trendyol", status: "platform_gap" });
  assert.ok(entry);
  const view = reviewDetail(book, entry.item, entry.batch, { ...proof.payout!, linePage: 1, proofPage: 1 });
  assert.deepEqual([view.item.expected, view.item.posted, view.item.bank, view.item.platformDelta, view.item.bankDelta], [81325, 79635, 79235, -1690, -400]);
  assert.equal(payoutAfterImport([entry.item], 0, 2, closeSampleDay), null);
  assert.equal(payoutAfterImport([{ ...entry.item, status: "amounts_equal" }], 1, 2, closeSampleDay), null);
});

test("import handoff fixes workspace precondition, version and date and rejects ambiguous URLs", () => {
  const scope = { key: "recovery:ty:TY-1114-A", version: 2, to: "2026-11-18" };
  const href = new URL(importPayoutHref(scope, owner), "https://approved.invalid");
  assert.equal(href.pathname, "/workspace/command");
  const valid = Object.fromEntries(href.searchParams);
  assert.deepEqual(readImportLink(valid, closeSampleDay), { workspace: owner, review: { ...scope, linePage: 1, proofPage: 1 } });
  assert.equal(readImportLink({}, closeSampleDay), null);
  for (const patch of [{ workspace: undefined }, { to: "2026-11-19" }, { version: "02" }, { version: "30001" }, { review: [scope.key, scope.key] }, { review: "recovery:all:TY-1114-A" }, { format: "csv" }]) {
    assert.equal(readImportLink({ ...valid, ...patch }, closeSampleDay), "invalid");
  }
});

test("only an exact new receipt for the approved preview has a payout destination", () => {
  const { proof } = buildCloseSample([closeSample]);
  const { digest, added } = proof;
  const saved: LedgerImportResult = { version: 1, duplicates: 0, receipt: { version: 1, digest, count: added, duplicates: 0, createdAt: "2026-11-18T11:00:00.000Z", files: [] } };
  assert.equal(approvedPayoutHref(proof, saved, owner), importPayoutHref(proof.payout!, owner));
  for (const change of [{ ...saved, receipt: null }, { ...saved, version: 2 }, { ...saved, receipt: { ...saved.receipt!, digest: "different" } }]) {
    assert.equal(approvedPayoutHref(proof, change, owner), undefined);
  }
  assert.equal(approvedPayoutHref({ ...proof, payout: null }, saved, owner), undefined);
});
