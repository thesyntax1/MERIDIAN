import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtemp, readFile, readdir, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { acceptanceFixture } from "../scripts/acceptance-fixture";
import { sha256 } from "../scripts/pilot-io";
import { readCsv } from "./csv";
import { acceptanceEvidence, readAcceptance } from "./ledger/acceptance";
import { openBook } from "./ledger/book";
import { readControls } from "./ledger/controls";
import { batchCsv } from "./ledger/export";
import { readLedgerPackage } from "./ledger/input";
import { reconcileLedger } from "./ledger/reconcile";
import { compareSellerDelivery, sellerDeliveryCsvLimit } from "./ledger/seller-delivery";

async function fixture() {
  const files = await acceptanceFixture();
  const controls = readControls(JSON.parse(files.find(({ name }) => name === "controls.json")!.csv));
  const book = openBook(readLedgerPackage(files.filter((file) => "kind" in file)).rows);
  const summaries = [...reconcileLedger(book, controls, controls.channel).batches.values()].map(({ summary }) => summary);
  const csv = batchCsv({ version: 1, ...controls }, summaries);
  return { files, controls, summaries, csv, check: (raw = csv, version = 1) => compareSellerDelivery(raw, version, controls, summaries) };
}

const csvText = (rows: string[][]) => rows.map((row) => row.join(",")).join("\n");
function replaceField(csv: string, batch: string, field: string, value: string) {
  const [header, ...rows] = readCsv(csv);
  const row = rows.find((row) => row[header.indexOf("batch_id")] === batch)!;
  const index = header.indexOf(field);
  assert.notEqual(index, -1);
  row[index] = value;
  return csvText([header, ...rows]);
}
const a = "TY-1114-A", b = "TY-1116-B", c = "TY-1117-C";

test("delivery compares all three payouts by reference, not export sorting or total across the period", async () => {
  const { csv, check } = await fixture();
  const [header, ...rows] = readCsv(csv);
  const matched = check();
  assert.deepEqual(matched, { ok: true, ledgerVersion: 1, from: "2026-11-06", through: "2026-11-17", checkedFields: 36, payoutRows: 3,
    observedBankPayouts: 2, pendingBankPayouts: 1, issues: [] });
  assert.deepEqual(check(csvText([header, ...rows.reverse()])), matched);
  const swapped = replaceField(replaceField(csv, a, "bank_try", "460.00"), b, "bank_try", "792.35");
  assert.deepEqual(check(swapped).issues, [2, 3].map((record) => ({ code: "field_mismatch", record, field: "bank_try" })));
});

test("an otherwise matching row from an unapproved cut, version, channel or rule blocks delivery", async () => {
  const { csv, check } = await fixture();
  for (const [field, value] of Object.entries({ rules: "TRY-LEDGER-2", version: "2", date_from: "2026-11-05", as_of: "2026-11-18", channel: "Hepsiburada" })) {
    const result = check(replaceField(csv, b, field, value));
    assert.equal(result.ok, false);
    assert.deepEqual(result.issues, [{ code: "scope_mismatch", record: 3, field }]);
  }
});

test("missing, duplicate, unexpected or filtered payouts do not pass as a complete summary", async () => {
  const { csv, check, summaries } = await fixture();
  const [header, one, two, three] = readCsv(csv);
  const cNumber = summaries.findIndex(({ id }) => id === c) + 1;
  assert.deepEqual(check(csvText([header, one, two])).issues, [{ code: "missing_payout", caseNumber: cNumber }]);
  assert.deepEqual(check(csvText([header, one, two, two])).issues, [{ code: "duplicate_payout", record: 4 }, { code: "missing_payout", caseNumber: cNumber }]);
  const extra = three.slice(); extra[header.indexOf("batch_id")] = "OTHER-PAYOUT";
  assert.deepEqual(check(csvText([header, one, two, three, extra])).issues, [{ code: "unexpected_payout", record: 5 }]);
  assert.equal(check(csvText([header])).issues.length, 3);
});

test("pending stays empty; one cent and offsetting statement issues are checked without a raw-value diagnostic", async () => {
  const { csv, check } = await fixture();
  for (const [id, record, field, value] of [
    [a, 2, "bank_try", "792.34"], [a, 2, "statement_minus_expected_try", "-16.89"],
    [b, 3, "source_issues", "0"], [b, 3, "status", "amounts_equal"], [b, 3, "first_record_on", "2026-11-06"],
    [c, 4, "bank_try", "0.00"], [c, 4, "bank_minus_statement_try", "0.00"], [c, 4, "bank_rows", "1"],
  ] as const) {
    assert.deepEqual(check(replaceField(csv, id, field, value)).issues, [{ code: "field_mismatch", record, field }]);
  }
});

test("malformed CSV and rounded, unsafe or noncanonical financial cells cannot be reconciled", async () => {
  const { csv, check } = await fixture();
  for (const raw of [csv.replace("statement_try", "bank_try"), csv.trimEnd() + ",extra", csv.trimEnd() + ',"unclosed',
    " ".repeat(sellerDeliveryCsvLimit + 1), replaceField(csv, a, "bank_rows", "30001"),
    ...["792.3500000000000001", "7.9235e2", "90071992547409.92", "-0.00"].map((value) => replaceField(csv, a, "bank_try", value))]) {
    assert.throws(() => check(raw), { code: "delivery_csv" });
  }
});

test("delivery CLI is read-only, requires an independent version argument and does not echo private inputs", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "meridian-seller-delivery-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const { files, csv } = await fixture();
  const path = join(dir, "private-report.csv"), run = (pin: string[] = ["--version", "1"], input = path) => spawnSync(process.execPath,
    ["--import", "tsx", "scripts/ledger-acceptance.ts", "delivery", dir, input, ...pin], { encoding: "utf8", timeout: 15_000,
      env: { ...process.env, DATABASE_URL: "not-a-local-database" } });
  await Promise.all(files.map(({ name, csv }) => writeFile(join(dir, name), csv)));
  await writeFile(path, csv);
  const missingPin = run([]);
  assert.equal(missingPin.status, 2);
  assert.equal(missingPin.stdout, "");
  const result = run();
  assert.equal(result.status, 0, result.stderr);
  const receipt = JSON.parse(result.stdout);
  assert.equal(receipt.status, "synthetic_match");
  assert.deepEqual([receipt.authorizesIntake, receipt.authorizesDelivery, receipt.checkedFields, receipt.summarySha256], [false, false, 36, sha256(csv)]);
  assert.doesNotMatch(result.stdout + result.stderr, /TY-1114-A|792\.35|9007199254740993|private-report\.csv/);
  assert.equal(run().stdout, result.stdout);
  assert.deepEqual((await readdir(dir)).sort(), [...files.map(({ name }) => name), "private-report.csv"].sort());
  assert.equal(await readFile(path, "utf8"), csv);

  const wrongVersion = run(["--version", "2"]);
  assert.equal(wrongVersion.status, 1, wrongVersion.stderr);
  const mismatch = JSON.parse(wrongVersion.stdout);
  assert.equal(mismatch.status, "summary_mismatch");
  assert.equal(mismatch.summarySha256, undefined);
  assert.equal(mismatch.issues.length, 3);
  if (process.platform !== "win32") {
    const alias = join(dir, "private-link.csv"); await symlink(path, alias);
    const refused = run(undefined, alias);
    assert.equal(refused.status, 2);
    assert.equal(refused.stdout, "");
    assert.doesNotMatch(refused.stderr, /private-link|meridian-seller-delivery-/);
  }
});

test("stale review blocks even a matching download, and a rechecked anonymized packet still needs manual sign-off", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "meridian-seller-delivery-review-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const { files, csv } = await fixture();
  const path = join(dir, "summary.csv"), descriptor = join(dir, "acceptance.json");
  const run = (input = path) => spawnSync(process.execPath, ["--import", "tsx", "scripts/ledger-acceptance.ts", "delivery", dir, input, "--version", "1"],
    { encoding: "utf8", timeout: 15_000 });
  await Promise.all(files.map(({ name, csv }) => writeFile(join(dir, name), csv)));
  await writeFile(path, csv);
  const plan = { ...readAcceptance(JSON.parse(await readFile(descriptor, "utf8"))), dataset: "anonymized" as const };
  await writeFile(descriptor, JSON.stringify(plan)); // Changing the dataset makes the saved review stale.
  for (const input of [path, join(dir, "absent.csv")]) {
    const result = run(input);
    assert.equal(result.status, 1, result.stderr);
    assert.deepEqual(JSON.parse(result.stdout), { rule: "MERIDIAN-SELLER-DELIVERY-1", channel: "Trendyol", currency: "TRY", authorizesIntake: false,
      authorizesDelivery: false, acceptanceStatus: "review_required", status: "acceptance_blocked" });
  }
  const inputs = files.filter(({ name }) => name !== "acceptance.json").map(({ name, csv }) => ({ name, sha256: sha256(csv) }));
  const reviewedEvidence = sha256(acceptanceEvidence(plan, inputs));
  await writeFile(descriptor, JSON.stringify({ ...plan, reviewedEvidence }));
  const result = run();
  assert.equal(result.status, 0, result.stderr);
  const receipt = JSON.parse(result.stdout);
  assert.deepEqual([receipt.status, receipt.acceptanceStatus, receipt.authorizesIntake, receipt.authorizesDelivery, receipt.sourceEvidenceSha256],
    ["ready_for_manual_delivery_review", "ready_for_manual_review", false, false, reviewedEvidence]);
});
