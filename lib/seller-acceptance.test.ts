import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtemp, readFile, rm, symlink, unlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { acceptanceEvidence, assessAcceptance, readAcceptance, type Acceptance } from "./ledger/acceptance";
import { openBook } from "./ledger/book";
import { readControls } from "./ledger/controls";
import { readLedgerPackage } from "./ledger/input";
import { readTrendyolPaidOrder } from "./ledger/trendyol";
import { acceptanceFixture } from "../scripts/acceptance-fixture";
import { sha256 } from "../scripts/pilot-io";

async function fixture() {
  const files = await acceptanceFixture();
  const byName = new Map(files.map(({ name, csv }) => [name, csv]));
  const plan = readAcceptance(JSON.parse(byName.get("acceptance.json")!));
  const controls = readControls(JSON.parse(byName.get("controls.json")!));
  const book = openBook(readLedgerPackage(files.filter((file) => "kind" in file)).rows);
  const payments = new Map(plan.cases.map(({ batch, pageFile, paymentId }) => [batch, readTrendyolPaidOrder(byName.get(pageFile)!, plan.sellerId, paymentId)]));
  const evidence = files.filter(({ name }) => name !== "acceptance.json").map(({ name, csv }) => ({ name, sha256: sha256(csv) }));
  const digest = sha256(acceptanceEvidence(plan, evidence));
  return { plan, controls, book, payments, digest, evidence };
}

test("seller packet checks bank, statement, period and order bridge independently, with a line-level checklist", async () => {
  const { controls, book, plan, payments, digest } = await fixture();
  const report = assessAcceptance(book, controls, plan, payments, digest);
  assert.equal(report.status, "synthetic_pass");
  assert.equal(report.controlCheck.compared, 29);
  assert.deepEqual(report.orderBridge, { assigned: 94310, unassignedExpenses: 3410, periodResult: 90900, independentPeriod: 90900, ok: true });
  assert.deepEqual(report.replayCheck, { added: 0, duplicates: 55, ok: true });
  assert.deepEqual(report.cases.map(({ bankState, ledger, payout, statementMinusPayment }) => [bankState, payout?.id, ledger?.bank, ledger?.platformDelta, ledger?.bankDelta, statementMinusPayment]), [
    ["recorded", "9007199254740993", 79235, -1690, -400, 0], ["recorded", "9007199254740994", 46000, 0, 0, 0], ["waiting", "9007199254740995", null, 0, null, 0],
  ]);
  assert.equal(report.reviews.length, 7);
  assert.equal(report.reviews.filter((r) => r.review?.state === "data_gap").length, 2);
  const row = report.reviews.find(({ key }) => key === "TY-1114-A/platform/refund/R-01")!;
  assert.ok(row.records.some((r) => r.id === "ST-03" && r.file === "statement.csv" && r.row === 4));
  assert.deepEqual(report.reviews.filter((r) => r.batch === "TY-1116-B").map((r) => r.delta), [-200, 200]);
  assert.ok(!JSON.stringify(report).includes(plan.reviews[0].note), "the packet records the reference, not any private notes");
});

test("balanced totals cannot erase line reviews, data gaps or stale evidence", async () => {
  const { controls, book, plan, payments, digest, evidence } = await fixture();
  const missing = plan.reviews.filter(({ key }) => key !== "TY-1116-B/platform/sale/S-01");
  const run = (p: Acceptance, hash = digest) => assessAcceptance(book, controls, p, payments, hash);
  const incomplete = run({ ...plan, reviews: missing });
  assert.equal(incomplete.status, "review_required");
  assert.equal(incomplete.reviews.find((r) => r.key === "TY-1116-B/platform/sale/S-01")?.reviewStatus, "missing");
  const claimsResolved = plan.reviews.map(({ key, ...rest }) => ({ key, ...rest, ...(key.endsWith("/unlinked") ? { state: "documented" as const } : {}) }));
  const unsupported = run({ ...plan, reviews: claimsResolved });
  assert.equal(unsupported.reviews.find((r) => r.key.endsWith("/unlinked"))?.reviewStatus, "gap_not_declared");
  assert.equal(unsupported.ok, false);
  const extra = run({ ...plan, reviews: [...plan.reviews, { ...plan.reviews[0], key: "OUTSIDE/bank/pending" }] });
  assert.deepEqual(extra.unexpectedReviews, ["OUTSIDE/bank/pending"]);
  assert.equal(extra.ok, false);
  assert.equal(run(plan, "0".repeat(64)).evidenceCurrent, false);
  assert.equal(run(plan, "0".repeat(64)).reviews.every(({ reviewStatus }) => reviewStatus === "stale"), true);
  const anonymized = { ...plan, dataset: "anonymized" as const };
  const newPin = sha256(acceptanceEvidence(anonymized, evidence));
  assert.notEqual(newPin, digest);
  assert.equal(run(anonymized, newPin).ok, false);
  assert.equal(run({ ...anonymized, reviewedEvidence: newPin }, newPin).status, "ready_for_manual_review");
});

test("reject one-cent bank or statement differences and out-of-period payment dates even if reviews are supplied", async () => {
  const { controls, book, plan, payments, digest } = await fixture();
  const changed = structuredClone(controls);
  changed.batches["TY-1114-A"].bank = 79234;
  const offByCent = assessAcceptance(book, changed, plan, payments, digest);
  assert.equal(offByCent.status, "control_failed");
  assert.deepEqual(offByCent.controlCheck.differences, [{ field: "batches.TY-1114-A.bank", expected: 79234, actual: 79235 }]);
  const badPayment = { ...payments.get("TY-1114-A")!, amount: 79235, payoutDate: "2026-11-18" };
  const payoutMismatch = assessAcceptance(book, controls, plan, new Map([...payments, ["TY-1114-A", badPayment]]), digest);
  assert.equal(payoutMismatch.status, "control_failed");
  assert.equal(payoutMismatch.controlCheck.ok, true);
  assert.deepEqual(payoutMismatch.cases[0].problems, ["payment_date_outside_period", "statement_payment_mismatch"]);
  assert.equal(payoutMismatch.cases[0].statementMinusPayment, 400, "never compare PAID against bank cash");
});

test("a recorded zero bank movement is not an unobserved bank; the acceptance window rejects other channels and later records", async () => {
  const { controls, book, plan, payments, digest } = await fixture();
  const observed = { kind: "transfer", amount: 0, batchId: "TY-1117-C", date: "2026-11-17", channel: "Trendyol", id: "ZERO" } as const;
  const added = { event: observed, origin: { file: "transfers.csv", row: 5 } };
  const changed = structuredClone(controls);
  Object.assign(changed.batches[observed.batchId], { bank: 0, bankDelta: -15000, status: "bank_gap" });
  const withZero = assessAcceptance(openBook([...book.rows, added]), changed, plan, payments, digest);
  assert.equal(withZero.controlCheck.ok, true);
  assert.equal(withZero.ok, false);
  assert.deepEqual(withZero.cases[2].problems, ["bank_state_mismatch"]);
  for (const change of [{ date: "2026-11-18" }, { channel: "Hepsiburada" as const }]) {
    const mixed = openBook([...book.rows, { ...added, event: { ...observed, ...change } }]);
    assert.throws(() => assessAcceptance(mixed, controls, plan, payments, digest), /CSV kapsamı/);
  }
});

test("manifest validation blocks wrong coverage, duplicate payment mappings, invalid int64 and directory paths", async () => {
  const { controls, book, plan, payments, digest, evidence } = await fixture();
  const [a, b, c] = plan.cases;
  assert.throws(() => readAcceptance({ ...plan, sellerId: 123456 }), /sellerId/);
  assert.throws(() => readAcceptance({ ...plan, cases: [a, b, { ...c, paymentId: "9223372036854775808" }] }), /ödeme kimliği/);
  assert.throws(() => readAcceptance({ ...plan, cases: [a, b, { ...c, paymentId: a.paymentId }] }), /benzersiz/);
  assert.throws(() => readAcceptance({ ...plan, cases: [a, b, { ...c, batch: a.batch }] }), /benzersiz/);
  assert.throws(() => readAcceptance({ ...plan, cases: [a, b, { ...c, pageFile: "../payment-order.json" }] }), /pageFile/);
  assert.throws(() => readAcceptance({ ...plan, cases: [a, b, { ...c, bankState: "recorded" }] }), /bekleyen hakediş/);
  assert.throws(() => readAcceptance({ ...plan, reviews: [...plan.reviews, plan.reviews[0]] }), /tekrar/);
  assert.throws(() => assessAcceptance(book, { ...controls, channel: "Hepsiburada" }, plan, payments, digest), /controls.channel/);
  assert.throws(() => assessAcceptance(book, { ...controls, batches: {} }, plan, payments, digest), /controls.batches/);
  assert.equal(sha256(acceptanceEvidence(readAcceptance({ ...plan, cases: [c, a, b] }), [...evidence].reverse())), digest);
});

test("acceptance CLI writes a synthetic fixture only; verification reports distinct pass, review and input states", async () => {
  const dir = await mkdtemp(join(tmpdir(), "meridian-seller-cli-"));
  const run = (action: string) => spawnSync(process.execPath, ["--import", "tsx", "scripts/ledger-acceptance.ts", action, dir], { encoding: "utf8", timeout: 15_000 });
  try {
    const sample = run("sample");
    assert.equal(sample.status, 0, sample.stderr);
    assert.equal(run("sample").status, 2, "do not overwrite user's existing package");
    const verified = run("verify");
    assert.equal(verified.status, 0, verified.stderr);
    const report = JSON.parse(verified.stdout);
    assert.equal(report.status, "synthetic_pass");
    assert.equal(report.files.length, 8);
    assert.equal(run("verify").stdout, verified.stdout, "no clock, version or generated state in report");
    const statement = join(dir, "statement.csv");
    const original = await readFile(statement, "utf8");
    await writeFile(statement, `${original}\n`);
    const stale = run("verify");
    assert.equal(stale.status, 1, stale.stderr);
    const result = JSON.parse(stale.stdout);
    assert.equal(result.status, "review_required");
    assert.equal(result.controlCheck.ok, true, "formatting changes do not change cent totals");
    assert.equal(result.evidenceCurrent, false, "but they invalidate the reviewed file hash");
    assert.equal(await readFile(statement, "utf8"), `${original}\n`, "read-only validation");
    if (process.platform !== "win32") {
      await unlink(statement);
      await symlink(join(dir, "sales.csv"), statement);
      const unsupported = run("verify");
      assert.equal(unsupported.status, 2);
      assert.match(unsupported.stderr, /Normal dosya gerekli/);
    }
  } finally { await rm(dir, { force: true, recursive: true }); }
});

test("seller acceptance rejects ambiguous descriptor and control JSON before reporting or pinning a review", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "meridian-seller-exact-json-"));
  t.after(() => rm(dir, { force: true, recursive: true }));
  const files = await acceptanceFixture();
  await Promise.all(files.map(({ name, csv }) => writeFile(join(dir, name), csv)));
  const run = () => spawnSync(process.execPath, ["--import", "tsx", "scripts/ledger-acceptance.ts", "verify", dir], { encoding: "utf8", timeout: 15_000 });
  const descriptor = files.find(({ name }) => name === "acceptance.json")!.csv;
  const controls = files.find(({ name }) => name === "controls.json")!.csv;
  const manifestPath = join(dir, "acceptance.json"), controlsPath = join(dir, "controls.json");
  const baseline = run();
  assert.equal(baseline.status, 0, baseline.stderr);

  async function invalid(path: string, text: string, error: RegExp) {
    await writeFile(path, text);
    const result = run();
    assert.equal(result.status, 2, result.stdout);
    assert.equal(result.stdout, "", "malformed evidence must not leave an acceptance receipt");
    assert.match(result.stderr, error);
    assert.equal(await readFile(path, "utf8"), text);
  }

  const duplicateState = descriptor.replace('"bankState": "recorded"', '"bankState": "waiting", "bankSt\\u0061te": "recorded"');
  assert.notEqual(duplicateState, descriptor);
  await invalid(manifestPath, duplicateState, /^acceptance\.json: Yinelenen JSON alanı var\.\n$/);

  // A UTF-8 BOM and a single escaped field name are still valid; neither changes the bound scope.
  await writeFile(manifestPath, `\uFEFF${descriptor.replace('"bankState":', '"bankSt\\u0061te":')}`);
  const escaped = run();
  assert.equal(escaped.status, 0, escaped.stderr);
  assert.equal(JSON.parse(escaped.stdout).evidenceSha256, JSON.parse(baseline.stdout).evidenceSha256);

  const plan = readAcceptance(JSON.parse(descriptor));
  const evidence = files.filter(({ name }) => name !== "acceptance.json").map(({ name, csv }) => ({ name, sha256: sha256(csv) }));
  const bank = '"bank": 79235';
  assert.equal(controls.split(bank).length, 2);
  for (const [replacement, expected] of [
    ['"bank": null, "bank": 79235', /^controls\.json: Yinelenen JSON alanı var\.\n$/],
    ['"bank": null, "ba\\u006ek": 79235', /^controls\.json: Yinelenen JSON alanı var\.\n$/],
    ['"bank": 79235.00000000000000000001', /^controls\.json: JSON sayıları ondalıksız, üssüz ve güvenli tam sayı olmalı\.\n$/],
    ['"bank": 7.9235e4', /^controls\.json: JSON sayıları ondalıksız, üssüz ve güvenli tam sayı olmalı\.\n$/],
    ['"bank": 9007199254740992', /^controls\.json: JSON sayıları ondalıksız, üssüz ve güvenli tam sayı olmalı\.\n$/],
    ['"bank": "79235"', /^Kontrol alanı eksik veya geçersiz: batches\.TY-1114-A\.bank\n$/],
  ] as const) {
    const raw = controls.replace(bank, replacement);
    const reviewedEvidence = sha256(acceptanceEvidence(plan, evidence.map((file) => file.name === "controls.json" ? { ...file, sha256: sha256(raw) } : file)));
    await writeFile(manifestPath, JSON.stringify({ ...plan, reviewedEvidence }));
    await invalid(controlsPath, raw, expected);
  }
  await writeFile(manifestPath, descriptor);
  await writeFile(controlsPath, controls);
  assert.equal(run().stdout, baseline.stdout);
});
