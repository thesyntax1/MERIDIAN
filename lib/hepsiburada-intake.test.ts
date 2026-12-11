import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { mkdtemp, readdir, rm, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { test } from "node:test";
import { checkHepsiburadaTrPackage, hepsiburadaTrRules, type HepsiburadaTrSheets } from "./source-intake/hepsiburada-tr";
import { SourceInputError } from "./source-intake/model";

const fixture = (name: string) => readFileSync(new URL(`../fixtures/finance/hepsiburada-tr/${name}.csv`, import.meta.url), "utf8");
const sample: HepsiburadaTrSheets = { sources: fixture("sources"), records: fixture("records"), controls: fixture("controls"), recordControls: fixture("record-controls") };
const runProof = (sheets: HepsiburadaTrSheets = sample) => checkHepsiburadaTrPackage(sheets);
const rejects = (sheets: HepsiburadaTrSheets, code: string) => assert.throws(() => checkHepsiburadaTrPackage(sheets),
  (error) => error instanceof SourceInputError && error.code === code);

const duplicateRow = (contents: string, row: string) => `${contents.trimEnd()}\n${row}\n`;

test("Hepsiburada TR profile checks the four normalized TRY evidence classes separately", () => {
  const result = runProof();
  assert.equal(hepsiburadaTrRules, "MERIDIAN-HEPSIBURADA-TR-PREFLIGHT-1");
  assert.equal(result.profile, hepsiburadaTrRules);
  assert.equal(result.status, "source_check_pass");
  assert.equal(result.authorizesIntake, false);
  assert.deepEqual(result.sources, [{ source: 1, target: "hepsiburada", market: "TR" }]);
  assert.deepEqual(result.records, { read: 6, distinct: 6, repeats: 0, orders: 2 });
  assert.deepEqual(result.controls, { declared: 4, matched: 4 });
  assert.deepEqual(result.lineControls, { declared: 6, matched: 6 });
  assert.deepEqual(result.totals, [
    { kind: "charge", currency: "TRY", minorDigits: 2, records: 2, totalMinor: "-1200" },
    { kind: "order_line", currency: "TRY", minorDigits: 2, records: 2, totalMinor: "30000" },
    { kind: "refund", currency: "TRY", minorDigits: 2, records: 1, totalMinor: "2500" },
    { kind: "statement", currency: "TRY", minorDigits: 2, records: 1, totalMinor: "28100" },
  ]);
  assert.doesNotMatch(JSON.stringify(result), /HB-SYNTH|WORKSPACE-SYNTH|STORE-SYNTH|ACCOUNT-SYNTH|HB-ORDER|HB-LINE|CTRL-HB/);
});

test("one-kurus source changes, missing scoped order lines, and conflicting replays block all totals", () => {
  const changed = runProof({ ...sample, records: sample.records.replace("TRY,-10.00", "TRY,-10.01") });
  assert.equal(changed.status, "blocked");
  assert.equal(changed.totals, null);
  assert.ok(changed.issues.some((issue) => issue.code === "amount_mismatch"));
  assert.ok(changed.issues.some((issue) => issue.code === "line_control_mismatch"));

  const offsettingRows = runProof({ ...sample, records: sample.records.replace("TRY,-10.00", "TRY,-11.00").replace("TRY,-2.00", "TRY,-1.00") });
  assert.equal(offsettingRows.controls.matched, 4, "group totals alone would still match");
  assert.equal(offsettingRows.status, "blocked");
  assert.equal(offsettingRows.totals, null);
  assert.equal(offsettingRows.issues.filter((issue) => issue.code === "line_control_mismatch").length, 2);

  const missingLine = runProof({ ...sample, records: sample.records.replace("HB-ORDER-A,HB-LINE-1,2026-11-08,TRY,25.00", "HB-ORDER-NOT-IN-SOURCE,HB-LINE-1,2026-11-08,TRY,25.00") });
  assert.equal(missingLine.totals, null);
  assert.ok(missingLine.issues.some((issue) => issue.code === "missing_scoped_order_line"));

  const conflict = runProof({ ...sample, records: duplicateRow(sample.records, "HB-SYNTH,charge,HB-FEE-A,HB-ORDER-A,HB-LINE-1,2026-11-08,TRY,-11.00") });
  assert.equal(conflict.totals, null);
  assert.ok(conflict.issues.some((issue) => issue.code === "conflicting_fact"));

  const replay = runProof({ ...sample, records: duplicateRow(sample.records, "HB-SYNTH,charge,HB-FEE-A,HB-ORDER-A,HB-LINE-1,2026-11-08,TRY,-10.00") });
  assert.equal(replay.status, "source_check_pass");
  assert.equal(replay.records.repeats, 1);
});

test("missing and duplicate per-record controls cannot pass on matching aggregate totals", () => {
  const rows = sample.recordControls.trimEnd().split("\n");
  const missing = runProof({ ...sample, recordControls: `${rows.slice(0, -1).join("\n")}\n` });
  assert.equal(missing.totals, null);
  assert.ok(missing.issues.some((issue) => issue.code === "missing_line_control"));

  const duplicate = runProof({ ...sample, recordControls: duplicateRow(sample.recordControls, rows[rows.length - 1]) });
  assert.equal(duplicate.totals, null);
  assert.ok(duplicate.issues.some((issue) => issue.code === "duplicate_line_control"));
});

test("Hepsiburada profile rejects another platform, another source, foreign currency and the Trendyol-only payment page", () => {
  rejects({ ...sample, sources: sample.sources.replace(",hepsiburada,TR,", ",n11,TR,") }, "hepsiburada_scope_mismatch");
  rejects({ ...sample, sources: `${sample.sources.trimEnd()}\nHB-OTHER,WORKSPACE-SYNTH,STORE-OTHER,hepsiburada,TR,ACCOUNT-OTHER\n` }, "hepsiburada_scope_count");
  rejects({ ...sample, records: sample.records.replace("2026-11-06,TRY,100.00", "2026-11-06,EUR,100.00") }, "hepsiburada_currency_mismatch");
  rejects({ ...sample, paymentOrders: "source_ref,payment_id,page_file\nHB-SYNTH,123456,payment-order.json\n" }, "hepsiburada_payment_order_unsupported");
});

test("Hepsiburada sample and verifier CLI stay local, bounded, read-only, and non-authorizing", async () => {
  const dir = await mkdtemp(join(tmpdir(), "meridian-hepsiburada-"));
  try {
    const run = (action: string) => spawnSync(process.execPath, ["--import", "tsx", "scripts/source-intake.ts", action, dir], { encoding: "utf8", timeout: 15_000 });
    const created = run("hepsiburada-sample");
    assert.equal(created.status, 0, created.stderr);
    assert.deepEqual((await readdir(dir)).sort(), ["controls.csv", "record-controls.csv", "records.csv", "sources.csv"]);
    for (const name of ["sources.csv", "records.csv", "controls.csv", "record-controls.csv"]) {
      assert.equal(readFileSync(join(dir, name), "utf8"), fixture(name.slice(0, -4)));
      assert.equal((await stat(join(dir, name))).mode & 0o777, 0o600);
    }
    const verified = run("hepsiburada-verify");
    assert.equal(verified.status, 0, verified.stderr);
    const receipt = JSON.parse(verified.stdout);
    assert.equal(receipt.profile, hepsiburadaTrRules);
    assert.equal(receipt.status, "source_check_pass");
    assert.equal(receipt.authorizesIntake, false);
    assert.doesNotMatch(verified.stdout, /HB-SYNTH|WORKSPACE-SYNTH|HB-ORDER|CTRL-HB|meridian-hepsiburada/);

    const wrongProfile = run("verify");
    assert.equal(wrongProfile.status, 2);
    assert.equal(JSON.parse(wrongProfile.stdout).issue.code, "unexpected_record_controls_file");

    await writeFile(join(dir, "records.csv"), fixture("records").replace("TRY,100.00", "TRY,100.01"));
    const blocked = run("hepsiburada-verify");
    assert.equal(blocked.status, 1);
    const failure = JSON.parse(blocked.stdout);
    assert.equal(failure.status, "blocked");
    assert.equal(failure.totals, null);
  } finally { await rm(dir, { recursive: true, force: true }); }
});
