import assert from "node:assert/strict";
import test from "node:test";
import { PilotBlocked } from "../scripts/private-pilot-guard";
import { collectFinancialReturn, encodeReturnPacket, inspectReturnPacket, returnCut, syntheticReturnPermit,
  verifyDeliveredReturn, type ReturnFiles } from "../scripts/private-pilot-return";
import { sha256 } from "../scripts/pilot-io";
import { openBook } from "./ledger/book";
import { batchEvidence } from "./ledger/evidence";
import { batchCsv, evidenceCsv } from "./ledger/export";
import { ledgerHeaders, readLedgerPackage } from "./ledger/input";
import { reconcileLedger } from "./ledger/reconcile";
import { sampleFiles } from "./ledger/sample";

const a = "7afaa4e1-c887-4ae9-8c4c-f04619de5cf2", b = "5f0514d9-bd8a-4401-9886-b98a218f0ea8";
const permit = syntheticReturnPermit(a);
const oldDates = sampleFiles.map((file) => ({ ...file, csv: file.csv.replaceAll(",2026-11-", ",2024-11-") }));
const source = openBook(readLedgerPackage(oldDates, "2024-11-18").rows.map((row) => ({ ...row, version: 1 })));
const batches = reconcileLedger(source, returnCut, returnCut.channel).batches;
const caseA = batches.get("Trendyol:TY-1114-A")!;
const files = {
  "batches.csv": batchCsv(returnCut, [...batches.values()].map(({ summary }) => summary)),
  ...Object.fromEntries([...batches.values()].map((batch) => [`${batch.summary.id}.csv`, evidenceCsv(returnCut, batch, batchEvidence(source, batch, returnCut.to))])),
} as ReturnFiles;
const packet = encodeReturnPacket(permit, files), seal = sha256(packet);
const blocked = (code: PilotBlocked["code"]) => (error: unknown) => error instanceof PilotBlocked && error.code === code;

// Independent totals are re-read from the CSV observations; this test does not need a database or network.
test("synthetic financial return verifies four files offline including a genuinely pending bank amount", () => {
  const receipt = verifyDeliveredReturn(packet, permit, seal);
  assert.deepEqual([receipt.ledgerVersion, receipt.through, receipt.files, receipt.payouts, receipt.evidenceRows], [1, "2024-11-17", 4, 3, 45]);
  assert.deepEqual(receipt.bankKurus, [79235, 46000, null]);
  assert.deepEqual([receipt.observedBankPayouts, receipt.pendingBankPayouts, receipt.independentlyPinned, receipt.verifiedOffline], [2, 1, true, true]);
  assert.ok(!JSON.stringify(receipt).includes(a));
});

test("no fetch without the exact approved recipient, date, version and cases", async () => {
  let calls = 0;
  const app = { request: async () => { calls++; throw new Error("unexpected request"); } };
  const login = { workspace: a, cookie: "local-synthetic-cookie" };
  await assert.rejects(collectFinancialReturn(app, login), blocked("return_scope_mismatch"));
  await assert.rejects(collectFinancialReturn(app, { ...login, workspace: b }, permit), blocked("return_scope_mismatch"));
  for (const changed of [{ ...permit, cut: { ...permit.cut, version: 2 } }, { ...permit, cut: { ...permit.cut, to: "2024-11-18" } },
    { ...permit, batches: ["TY-1114-A"] }]) {
    await assert.rejects(collectFinancialReturn(app, login, changed), blocked("return_scope_mismatch"));
  }
  assert.equal(calls, 0);
});

test("omitted or duplicate evidence, wrong scope and injected fields cannot make a canonical return", () => {
  const parsed = JSON.parse(packet);
  const repacked = (members: unknown[]) => JSON.stringify({ ...parsed, members }) + "\n";
  for (const candidate of [repacked(parsed.members.slice(0, -1)), repacked([...parsed.members.slice(0, -1), parsed.members[0]]),
    JSON.stringify({ ...parsed, sessions: [] }) + "\n", encodeReturnPacket(syntheticReturnPermit(b), files),
    packet.replace('"currency":"TRY"', '"currency":"EUR","currency":"TRY"')]) {
    assert.throws(() => verifyDeliveredReturn(candidate, permit, sha256(candidate)), blocked("return_packet_mismatch"));
  }
});

test("a valid same-reference evidence file from a different synthetic ledger is not interchangeable", () => {
  const other = openBook(readLedgerPackage([{ kind: "transfer", name: "synthetic-bank.csv",
    csv: `${ledgerHeaders.transfer.join(",")}\nBETA-BANK,2024-11-16,Trendyol,TY-1114-A,25.55\n` }], returnCut.to)
    .rows.map((row) => ({ ...row, version: 1 })));
  const batch = reconcileLedger(other, returnCut, returnCut.channel).batches.get("Trendyol:TY-1114-A")!;
  const repacked = encodeReturnPacket(permit, { ...files, "TY-1114-A.csv": evidenceCsv(returnCut, batch, batchEvidence(other, batch, returnCut.to)) });
  assert.throws(() => verifyDeliveredReturn(repacked, permit, sha256(repacked)), blocked("return_control_mismatch"));
});

test("a valid file from a later version or date is rejected even with recomputed member checksums", () => {
  for (const cut of [{ ...returnCut, version: 2 }, { ...returnCut, to: "2024-11-18" }]) {
    const repacked = encodeReturnPacket(permit, { ...files, "TY-1114-A.csv": evidenceCsv(cut, caseA, batchEvidence(source, caseA, cut.to)) });
    assert.throws(() => verifyDeliveredReturn(repacked, permit, sha256(repacked)), blocked("return_control_mismatch"));
  }
});

test("pending bank is not zero, even if a modified summary is packaged consistently", () => {
  const changedBatches = [...batches.values()].map(({ summary }) => summary.id === "TY-1117-C" ? { ...summary, bank: 0, transferCount: 1 } : summary);
  const repacked = encodeReturnPacket(permit, { ...files, "batches.csv": batchCsv(returnCut, changedBatches) });
  assert.throws(() => inspectReturnPacket(repacked, permit), blocked("return_control_mismatch"));
});

test("bank postings must add up to the displayed total, even if the summary is left untouched", () => {
  const changed = files["TY-1114-A.csv"].replace(",500.00,1,", ",499.99,1,").replace('""amount"":50000', '""amount"":49999');
  assert.notEqual(changed, files["TY-1114-A.csv"]);
  const repacked = encodeReturnPacket(permit, { ...files, "TY-1114-A.csv": changed });
  assert.throws(() => inspectReturnPacket(repacked, permit), blocked("return_control_mismatch"));
});

test("an evidence edit with unchanged counts and amounts cannot replace the separately pinned delivery", () => {
  const changed = files["TY-1114-A.csv"].replace("Kamp Termosu", "Farklı sentetik ürün");
  assert.notEqual(changed, files["TY-1114-A.csv"]);
  const repacked = encodeReturnPacket(permit, { ...files, "TY-1114-A.csv": changed });
  assert.deepEqual(inspectReturnPacket(repacked, permit), inspectReturnPacket(packet, permit));
  assert.throws(() => verifyDeliveredReturn(repacked, permit, seal), blocked("return_packet_mismatch"));
});
