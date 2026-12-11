import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { mkdtemp, readdir, rm, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { test } from "node:test";
import { eventIdentity } from "./ledger/book";
import { ledgerNames } from "./ledger/input";
import { ledgerKinds, type LedgerEvent, type LedgerFile, type LedgerKind } from "./ledger/model";
import { checkHepsiburadaLedgerPackage, hepsiburadaLedgerRules } from "./source-intake/hepsiburada-tr-ledger";

const base = new URL("../fixtures/finance/hepsiburada-tr/ledger/", import.meta.url);
const readFixture = (name: string) => readFileSync(new URL(name, base), "utf8");
const files: LedgerFile[] = ledgerKinds.map((kind) => ({ kind, name: ledgerNames[kind], csv: readFixture(ledgerNames[kind]) }));
const sample = { files, controls: JSON.parse(readFixture("controls.json")) as unknown, recordControls: readFixture("record-controls.csv") };
const run = (patch: Partial<typeof sample> = {}) => checkHepsiburadaLedgerPackage({ ...sample, ...patch });

function editRow(csv: string, id: string, change: (cells: string[]) => string[]) {
  const lines = csv.trimEnd().split("\n");
  const header = lines[0].split(",");
  const idIndex = header.indexOf("event_id");
  const index = lines.findIndex((line, i) => i > 0 && line.split(",")[idIndex] === id);
  assert.notEqual(index, -1, `fixture event ${id} exists`);
  lines[index] = change(lines[index].split(",")).join(",");
  return `${lines.join("\n")}\n`;
}

function editRecordPin(csv: string, id: string, amount: number, event: LedgerEvent) {
  const lines = csv.trimEnd().split("\n");
  const header = lines[0].split(",");
  const idIndex = header.indexOf("record_id");
  const index = lines.findIndex((line, i) => i > 0 && line.split(",")[idIndex] === id);
  assert.notEqual(index, -1, `fixture record pin ${id} exists`);
  const cells = lines[index].split(",");
  cells[header.indexOf("amount_minor")] = String(amount);
  cells[header.indexOf("event_sha256")] = createHash("sha256").update(eventIdentity(event)).digest("hex");
  lines[index] = cells.join(",");
  return `${lines.join("\n")}\n`;
}

function command(action: string, dir: string) {
  return spawnSync(process.execPath, ["--import", "tsx", "scripts/hepsiburada-ledger.ts", action, dir], { encoding: "utf8", timeout: 15_000 });
}

test("Hepsiburada synthetic ledger pins normalized records and keeps allocations, statement, and bank transfers distinct", () => {
  const result = run();
  assert.equal(hepsiburadaLedgerRules, "MERIDIAN-HEPSIBURADA-TR-PAYOUT-PREFLIGHT-1");
  assert.equal(result.rules, hepsiburadaLedgerRules);
  assert.equal(result.ledgerRules, "TRY-LEDGER-1");
  assert.equal(result.status, "source_check_pass");
  assert.deepEqual(result.source, { ref: "HB-SYNTH", target: "hepsiburada", market: "TR", currency: "TRY" });
  assert.deepEqual(result.records, { declared: 21, matched: 21 });
  assert.deepEqual(result.controls, { declared: 29, matched: 29 });
  assert.equal(result.authorizesIntake, false);
  assert.equal(result.authorizesDelivery, false);
  assert.equal(result.authorizesBankAcceptance, false);
  assert.deepEqual(result.totals && {
    gross: result.totals.profit.gross,
    refunds: result.totals.profit.refunds,
    netSales: result.totals.profit.netSales,
    expenses: result.totals.profit.expenses,
    result: result.totals.profit.result,
    bankInPeriod: result.totals.bankInPeriod,
  }, { gross: 71000, refunds: 2500, netSales: 68500, expenses: 1000, result: 67500, bankInPeriod: 52500 });
  assert.deepEqual(result.batches?.map(({ id, expected, posted, bank, platformDelta, bankDelta, status, transferCount }) =>
    ({ id, expected, posted, bank, platformDelta, bankDelta, status, transferCount })), [
    { id: "HB-PAYOUT-A", expected: 6500, posted: 6500, bank: 6500, platformDelta: 0, bankDelta: 0, status: "amounts_equal", transferCount: 2 },
    { id: "HB-PAYOUT-B", expected: 46000, posted: 46000, bank: 46000, platformDelta: 0, bankDelta: 0, status: "amounts_equal", transferCount: 1 },
    { id: "HB-PAYOUT-C", expected: 15000, posted: 15000, bank: null, platformDelta: 0, bankDelta: null, status: "missing_bank", transferCount: 0 },
  ]);
  const controlRows = sample.recordControls.trimEnd().split("\n");
  assert.ok(controlRows.some((row) => row.includes("HB-ALLOC-A2,HB-ORDER-A,HB-LINE-1,2026-11-09,TRY,-2500,HB-PAYOUT-A,refund,HB-REFUND-A")));
  assert.ok(controlRows.some((row) => row.includes("HB-STMT-A2,HB-ORDER-A,HB-LINE-1,2026-11-11,TRY,-2500,HB-PAYOUT-A,refund,HB-REFUND-A")));
  assert.ok(controlRows.some((row) => row.includes("HB-BANK-A,,,2026-11-13,TRY,2500,HB-PAYOUT-A,,,")));
  assert.ok(controlRows.some((row) => row.includes("HB-BANK-A2,,,2026-11-13,TRY,4000,HB-PAYOUT-A,,,")));
  const payoutA = result.batches?.find(({ id }) => id === "HB-PAYOUT-A");
  assert.deepEqual(payoutA?.sourceLines, [
    {
      sourceKind: "charge", sourceId: "HB-FEE-A", sourceRecord: { file: "charges.csv", row: 2 },
      expected: -1000, posted: -1000, delta: 0, issues: [],
      allocationRecords: [{ id: "HB-ALLOC-A3", date: "2026-11-09", amount: -1000, file: "allocations.csv", row: 4 }],
      statementRecords: [{ id: "HB-STMT-A3", date: "2026-11-11", amount: -1000, file: "statement.csv", row: 4 }],
    },
    {
      sourceKind: "refund", sourceId: "HB-REFUND-A", sourceRecord: { file: "refunds.csv", row: 2 },
      expected: -2500, posted: -2500, delta: 0, issues: [],
      allocationRecords: [{ id: "HB-ALLOC-A2", date: "2026-11-09", amount: -2500, file: "allocations.csv", row: 3 }],
      statementRecords: [{ id: "HB-STMT-A2", date: "2026-11-11", amount: -2500, file: "statement.csv", row: 3 }],
    },
    {
      sourceKind: "sale", sourceId: "HB-SALE-A", sourceRecord: { file: "sales.csv", row: 2 },
      expected: 10000, posted: 10000, delta: 0, issues: [],
      allocationRecords: [{ id: "HB-ALLOC-A1", date: "2026-11-09", amount: 10000, file: "allocations.csv", row: 2 }],
      statementRecords: [{ id: "HB-STMT-A1", date: "2026-11-11", amount: 10000, file: "statement.csv", row: 2 }],
    },
  ]);
  assert.deepEqual(payoutA?.bankMovements, [
    { id: "HB-BANK-A", date: "2026-11-13", amount: 2500, file: "transfers.csv", row: 2 },
    { id: "HB-BANK-A2", date: "2026-11-13", amount: 4000, file: "transfers.csv", row: 3 },
  ]);
  assert.equal(payoutA?.bankMovements.reduce((total, { amount }) => total + amount, 0), payoutA?.bank);
  const pending = result.batches?.find(({ id }) => id === "HB-PAYOUT-C");
  assert.equal(pending?.transferCount, 0);
  assert.deepEqual(pending?.bankMovements, []);
});

test("missing, duplicate, or mismatched row pins block all totals even when aggregate controls still match", () => {
  const rows = sample.recordControls.trimEnd().split("\n");
  const missing = run({ recordControls: `${rows.slice(0, -1).join("\n")}\n` });
  assert.equal(missing.status, "blocked");
  assert.equal(missing.records.matched, 20);
  assert.equal(missing.totals, null);
  assert.ok(missing.issues.some(({ code }) => code === "missing_record_control"));

  const duplicate = run({ recordControls: `${sample.recordControls.trimEnd()}\n${rows.at(-1)!.replace("CTRL-HB-LEDGER-020", "CTRL-HB-DUPLICATE")}\n` });
  assert.equal(duplicate.status, "blocked");
  assert.equal(duplicate.totals, null);
  assert.ok(duplicate.issues.some(({ code }) => code === "duplicate_record_control"));

  const changedPin = run({ recordControls: sample.recordControls.replace(",TRY,-2500,HB-PAYOUT-A,refund,HB-REFUND-A,", ",TRY,-2501,HB-PAYOUT-A,refund,HB-REFUND-A,") });
  assert.equal(changedPin.status, "blocked");
  assert.equal(changedPin.totals, null);
  assert.ok(changedPin.issues.some((entry) => entry.code === "record_control_mismatch" && "location" in entry && entry.location.field === "amount_minor"));

  const changedSource = run({ recordControls: sample.recordControls.replace(",HB-PAYOUT-A,refund,HB-REFUND-A,", ",HB-PAYOUT-A,refund,HB-REFUND-B,") });
  assert.equal(changedSource.status, "blocked");
  assert.equal(changedSource.totals, null);
  assert.ok(changedSource.issues.some((entry) => entry.code === "record_control_mismatch" && "location" in entry && entry.location.field === "source_id"));
});

test("offsetting one-kurus changes cannot pass row controls when group, payout, and profit totals remain equal", () => {
  const sales = files.find((file) => file.kind === "sale")!;
  const allocation = files.find((file) => file.kind === "allocation")!;
  const statement = files.find((file) => file.kind === "statement")!;
  const movedSales = editRow(editRow(sales.csv, "HB-SALE-B1", (cells) => { cells[8] = "251.00"; return cells; }),
    "HB-SALE-B2", (cells) => { cells[8] = "209.00"; return cells; });
  const movedAllocations = editRow(editRow(allocation.csv, "HB-ALLOC-B1", (cells) => { cells[6] = "251.00"; return cells; }),
    "HB-ALLOC-B2", (cells) => { cells[6] = "209.00"; return cells; });
  const movedStatements = editRow(editRow(statement.csv, "HB-STMT-B1", (cells) => { cells[6] = "251.00"; return cells; }),
    "HB-STMT-B2", (cells) => { cells[6] = "209.00"; return cells; });
  const changedFiles = files.map((file) => file.kind === "sale" ? { ...file, csv: movedSales } :
    file.kind === "allocation" ? { ...file, csv: movedAllocations } :
      file.kind === "statement" ? { ...file, csv: movedStatements } : file);
  const result = run({ files: changedFiles });
  assert.deepEqual(result.controls, { declared: 29, matched: 29 });
  assert.equal(result.status, "blocked");
  assert.equal(result.totals, null);
  assert.ok(result.issues.some((entry) => entry.code === "record_control_mismatch" && "location" in entry && entry.location.field === "event_sha256"));
  assert.ok(result.issues.some((entry) => entry.code === "record_control_mismatch" && "location" in entry && entry.location.field === "amount_minor"));
});

test("offsetting statement-line differences still block totals after row pins and aggregate controls are refreshed", () => {
  const statement = files.find((file) => file.kind === "statement")!;
  const shiftedStatements = editRow(editRow(statement.csv, "HB-STMT-B1", (cells) => { cells[6] = "249.99"; return cells; }),
    "HB-STMT-B2", (cells) => { cells[6] = "210.01"; return cells; });
  const shiftedFiles = files.map((file) => file.kind === "statement" ? { ...file, csv: shiftedStatements } : file);
  const statementB1: LedgerEvent = {
    kind: "statement", id: "HB-STMT-B1", date: "2026-11-12", channel: "Hepsiburada", batchId: "HB-PAYOUT-B",
    sourceKind: "sale", sourceId: "HB-SALE-B1", amount: 24999,
  };
  const statementB2: LedgerEvent = {
    kind: "statement", id: "HB-STMT-B2", date: "2026-11-12", channel: "Hepsiburada", batchId: "HB-PAYOUT-B",
    sourceKind: "sale", sourceId: "HB-SALE-B2", amount: 21001,
  };
  const updatedRecordControls = editRecordPin(
    editRecordPin(sample.recordControls, "HB-STMT-B1", 24999, statementB1), "HB-STMT-B2", 21001, statementB2);
  const updatedControls = JSON.parse(JSON.stringify(sample.controls)) as { batches: Record<string, { status: string }> };
  updatedControls.batches["HB-PAYOUT-B"].status = "line_review";

  const result = run({ files: shiftedFiles, recordControls: updatedRecordControls, controls: updatedControls });
  assert.deepEqual(result.records, { declared: 21, matched: 21 });
  assert.deepEqual(result.controls, { declared: 29, matched: 29 });
  assert.equal(result.status, "blocked");
  assert.equal(result.totals, null);
  assert.ok(result.issues.some((entry) => entry.code === "payout_line_review" && "batch" in entry && entry.batch === "HB-PAYOUT-B"));
  assert.ok(!result.issues.some(({ code }) => code === "control_mismatch"));
});

test("the inclusive control cutoff excludes later bank transfers without dropping their row pins or treating bank as zero", () => {
  const cutoffControls = JSON.parse(JSON.stringify(sample.controls)) as {
    to: string;
    bankInPeriod: number | null;
    batches: Record<string, {
      posted: number | null; bank: number | null; platformDelta: number | null; bankDelta: number | null; status: string;
    }>;
  };
  cutoffControls.to = "2026-11-12";
  cutoffControls.bankInPeriod = null;
  for (const id of ["HB-PAYOUT-A", "HB-PAYOUT-B"]) {
    cutoffControls.batches[id].bank = null;
    cutoffControls.batches[id].bankDelta = null;
    cutoffControls.batches[id].status = "missing_bank";
  }
  cutoffControls.batches["HB-PAYOUT-C"].posted = null;
  cutoffControls.batches["HB-PAYOUT-C"].bank = null;
  cutoffControls.batches["HB-PAYOUT-C"].platformDelta = null;
  cutoffControls.batches["HB-PAYOUT-C"].bankDelta = null;
  cutoffControls.batches["HB-PAYOUT-C"].status = "missing_statement";

  const result = run({ controls: cutoffControls });
  assert.equal(result.status, "source_check_pass");
  assert.deepEqual(result.records, { declared: 21, matched: 21 });
  assert.deepEqual(result.controls, { declared: 29, matched: 29 });
  assert.equal(result.totals?.bankInPeriod, null);
  for (const id of ["HB-PAYOUT-A", "HB-PAYOUT-B"]) {
    const batch = result.batches?.find((entry) => entry.id === id);
    assert.equal(batch?.bank, null);
    assert.equal(batch?.bankDelta, null);
    assert.equal(batch?.transferCount, 0);
    assert.deepEqual(batch?.bankMovements, []);
  }
  const payoutC = result.batches?.find(({ id }) => id === "HB-PAYOUT-C");
  assert.equal(payoutC?.posted, null);
  assert.equal(payoutC?.status, "missing_statement");
  assert.equal(payoutC?.bank, null);
});

test("a statement is not a bank transfer; absent transfer evidence stays null rather than zero", () => {
  const result = run();
  const pending = result.batches?.find(({ id }) => id === "HB-PAYOUT-C");
  assert.equal(pending?.posted, 15000);
  assert.equal(pending?.bank, null);
  assert.equal(pending?.bankDelta, null);
  assert.equal(pending?.transferCount, 0);
  assert.equal(pending?.status, "missing_bank");
  assert.equal(result.totals?.bankInPeriod, 52500);
});

test("Hepsiburada sample and verifier stay offline, bounded, non-authorizing, and profile-only controls cannot be bypassed", async () => {
  const dir = await mkdtemp(join(tmpdir(), "meridian-hepsiburada-ledger-"));
  try {
    const created = command("sample", dir);
    assert.equal(created.status, 0, created.stderr);
    assert.deepEqual((await readdir(dir)).sort(), ["allocations.csv", "charges.csv", "controls.json", "record-controls.csv", "refunds.csv", "sales.csv", "statement.csv", "transfers.csv"]);
    for (const name of await readdir(dir)) assert.equal((await stat(join(dir, name))).mode & 0o777, 0o600);

    const verified = command("verify", dir);
    assert.equal(verified.status, 0, verified.stderr);
    const receipt = JSON.parse(verified.stdout);
    assert.equal(receipt.profile, hepsiburadaLedgerRules);
    assert.equal(receipt.status, "source_check_pass");
    assert.equal(receipt.authorizesIntake, false);
    assert.equal(receipt.authorizesDelivery, false);
    assert.equal(receipt.authorizesBankAcceptance, false);
    const receiptPayoutA = receipt.batches.find(({ id }: { id: string }) => id === "HB-PAYOUT-A");
    assert.equal(receiptPayoutA.transferCount, 2);
    assert.deepEqual(receiptPayoutA.bankMovements, [
      { id: "HB-BANK-A", date: "2026-11-13", amount: 2500, file: "transfers.csv", row: 2 },
      { id: "HB-BANK-A2", date: "2026-11-13", amount: 4000, file: "transfers.csv", row: 3 },
    ]);
    assert.deepEqual(receiptPayoutA.sourceLines[0].sourceRecord, { file: "charges.csv", row: 2 });
    assert.deepEqual(receiptPayoutA.sourceLines[0].allocationRecords, [{ id: "HB-ALLOC-A3", date: "2026-11-09", amount: -1000, file: "allocations.csv", row: 4 }]);
    const receiptPending = receipt.batches.find(({ id }: { id: string }) => id === "HB-PAYOUT-C");
    assert.equal(receiptPending.bank, null);
    assert.deepEqual(receiptPending.bankMovements, []);

    const generic = spawnSync(process.execPath, ["--import", "tsx", "scripts/ledger-pilot.ts", "verify", dir], { encoding: "utf8", timeout: 15_000 });
    assert.equal(generic.status, 2);
    assert.match(generic.stderr, /hepsiburada:ledger-verify/);

    const controlsPath = join(dir, "controls.json");
    const originalControls = readFileSync(controlsPath, "utf8");
    await writeFile(controlsPath, originalControls.replace('"from": "2026-11-06"', '"from": "2026-11-06",\n  "from": "2026-11-06"'));
    const duplicateJson = command("verify", dir);
    assert.equal(duplicateJson.status, 2);
    assert.equal(JSON.parse(duplicateJson.stdout).issue.code, "duplicate_control_key");
    await writeFile(controlsPath, originalControls);

    const salesPath = join(dir, "sales.csv");
    const originalSales = readFileSync(salesPath, "utf8");
    await writeFile(salesPath, originalSales.replace("HB-SALE-A,2026-11-06,Hepsiburada,HB-ORDER-A,HB-LINE-1,HB-SKU-A,Örnek ürün A,1,100.00", "HB-SALE-A,2026-11-06,Hepsiburada,HB-ORDER-A,HB-LINE-1,HB-SKU-A,Örnek ürün A,1,100.01"));
    const blocked = command("verify", dir);
    assert.equal(blocked.status, 1);
    const failure = JSON.parse(blocked.stdout);
    assert.equal(failure.status, "blocked");
    assert.equal(failure.totals, null);
  } finally { await rm(dir, { recursive: true, force: true }); }
});
