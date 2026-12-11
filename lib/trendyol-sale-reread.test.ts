import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, symlink, unlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { checkTrendyolSalePages, trendyolSalePagesFiles, trendyolSalePagesRules, type SalePagesDocuments } from "./source-intake/trendyol-sale-pages";
import { checkTrendyolSaleReread, trendyolSaleRereadFile, trendyolSaleRereadMaxBytes, type RereadCut, type SaleRereadDocuments } from "./source-intake/trendyol-sale-reread";

const keys = ["capture", "page0", "page1", "control"] as const;
const cuts = ["before", "after"] as const;
type CompleteCut = Required<SalePagesDocuments>;
type Fixture = { comparison: string } & Record<RereadCut, CompleteCut>;
const loadCut = (name: string) => Object.fromEntries(keys.map((key) => [key,
  readFileSync(new URL(`../fixtures/finance/${name}/${trendyolSalePagesFiles[key]}`, import.meta.url), "utf8"),
])) as CompleteCut;
const sample: Fixture = {
  comparison: readFileSync(new URL(`../fixtures/finance/trendyol-sale-reread/${trendyolSaleRereadFile}`, import.meta.url), "utf8"),
  before: loadCut("trendyol-sale-pages"), after: loadCut("trendyol-sale-reread/after"),
};
const sha256 = (text: string) => createHash("sha256").update(text, "utf8").digest("hex");
const digest = (cut: CompleteCut) => sha256(JSON.stringify([trendyolSalePagesRules, ...keys.map((key) => cut[key])]));

function replace(raw: string, from: string, to: string) {
  assert.ok(raw.includes(from), from);
  return raw.replace(from, to);
}
// Test-only helpers simulate separately prepared, valid packets; the verifier never changes page or cut pins.
function pinPages(cut: CompleteCut): CompleteCut {
  const capture = JSON.parse(cut.capture);
  capture.pages = [cut.page0, cut.page1].map((raw, page) => ({ page, sha256: sha256(raw) }));
  return { ...cut, capture: JSON.stringify(capture) };
}
function pinCuts(overrides: Partial<Fixture> = {}): Fixture {
  const docs = { ...sample, ...overrides };
  const descriptor = JSON.parse(docs.comparison);
  for (const cut of cuts) descriptor[cut].evidenceSha256 = digest(docs[cut]);
  return { ...docs, comparison: JSON.stringify(descriptor) };
}
const withAfter = (overrides: Partial<CompleteCut>) => pinCuts({ after: pinPages({ ...sample.after, ...overrides }) });
const check = (overrides: Partial<SaleRereadDocuments> = {}) => checkTrendyolSaleReread({ ...sample, ...overrides });
function proofFlags(result: ReturnType<typeof checkTrendyolSaleReread>) {
  assert.equal(result.authorizesIntake, false);
  assert.equal(result.providerCompletenessProven, false);
  assert.equal(result.providerInsertionTimeProven, false);
  assert.equal(result.bankMovementProven, false);
}
function pass(overrides?: Partial<SaleRereadDocuments>) {
  const result = check(overrides);
  if (result.status !== "synthetic_pass") assert.fail(JSON.stringify(result));
  proofFlags(result);
  return result;
}
function reject(overrides: Partial<SaleRereadDocuments>, code: string, status: "blocked" | "invalid_package" = "blocked") {
  const result = check(overrides);
  if (result.status === "synthetic_pass") assert.fail(`unexpected pass: ${code}`);
  assert.equal(result.status, status);
  assert.equal(result.comparison, null);
  proofFlags(result);
  assert.equal(result.issue.code, code);
  return result.issue;
}
function verifiedCut(cut: CompleteCut) {
  const verified = checkTrendyolSalePages(cut);
  if (verified.status !== "synthetic_pass") assert.fail(JSON.stringify(verified));
  assert.equal(verified.evidenceSha256, digest(cut));
  return verified;
}

test("later cut exposes one newly observed Sale and leaves the old cut receipt and page evidence separate", () => {
  const result = pass({ before: Object.freeze({ ...sample.before }), after: Object.freeze({ ...sample.after }) });
  const { comparison } = result;
  assert.equal(comparison.mode, "reread");
  assert.deepEqual(comparison.transactionWindow, { fromMillis: "1794949200000", untilMillis: "1795035600000" });
  assert.deepEqual(comparison.before, { capturedAt: { millis: "1795068000000", istanbulDay: "2026-11-19" },
    evidenceSha256: digest(sample.before), distinctRows: 501, saleCreditMinor: "628437" });
  assert.deepEqual(comparison.after, { capturedAt: { millis: "1795154400000", istanbulDay: "2026-11-20" },
    evidenceSha256: digest(sample.after), distinctRows: 502, saleCreditMinor: "632179" });
  assert.deepEqual(comparison.delta, { currency: "TRY", newlyObservedRows: 1, saleCreditDeltaMinor: "3742" });
  assert.deepEqual(comparison.newSourceRows, [{ sourceRow: { document: "settlements.sale.page-0.json", page: 0, contentIndex: 499 },
    transactionDate: { millis: "1794949698123", istanbulDay: "2026-11-18" }, saleCreditMinor: "3742" }]);
  const before = verifiedCut(sample.before), after = verifiedCut(sample.after);
  const moved = (cut: typeof before) => cut.lines.find((line) => line.statementId === "9007199254742499")!.origin;
  assert.equal(moved(before).page, 0);
  assert.equal(moved(after).page, 1);
  assert.deepEqual(pass(), result);
});

test("a byte-identical packet is replayed without re-dating its cut or adding any rows", () => {
  const replay = pinCuts({ after: sample.before, comparison: replace(sample.comparison, "1795154400000", "1795068000000") });
  const { comparison } = pass(replay);
  assert.equal(comparison.mode, "replay");
  assert.deepEqual(comparison.before, comparison.after);
  assert.deepEqual(comparison.delta, { currency: "TRY", newlyObservedRows: 0, saleCreditDeltaMinor: "0" });
  assert.deepEqual(comparison.newSourceRows, []);
  reject(pinCuts({ after: sample.before }), "replay_cut_time_mismatch");
});

test("a newly pinned later cut with the same rows has no addition even if a row changes page", () => {
  const prior = sample.before;
  const tail = (text: string) => text.trimEnd().split("\n").at(-3)!;
  const newRef = (text: string) => replace(text, "SYN-T07-CUT-01", "SYN-T08-CUT-02");
  const after = pinPages({ capture: newRef(prior.capture), control: newRef(prior.control),
    page0: replace(prior.page0, tail(prior.page0), tail(prior.page1)), page1: replace(prior.page1, tail(prior.page1), tail(prior.page0)) });
  const { comparison } = pass(pinCuts({ after }));
  assert.equal(comparison.mode, "reread");
  assert.notEqual(comparison.before.evidenceSha256, comparison.after.evidenceSha256);
  assert.equal(comparison.delta.newlyObservedRows, 0);
  assert.equal(comparison.delta.saleCreditDeltaMinor, "0");
});

test("page size stays local to each cut and otherwise identical new IDs are counted separately", () => {
  const rows = (text: string) => text.trimEnd().split("\n").slice(6, -2).map((row) => row.replace(/,$/, ""));
  const afterRows = [...rows(sample.after.page0), ...rows(sample.after.page1)];
  const copies = Array.from({ length: 499 }, (_, i) => {
    const id = (9_007_199_254_743_000n + BigInt(i)).toString();
    return { statementId: id, raw: replace(afterRows[499], "9007199254742501", id) };
  });
  afterRows.push(...copies.map(({ raw }) => raw));
  const page = (n: number) => `{"page":${n},"size":1000,"totalPages":2,"totalElements":1001,"content":[${afterRows.slice(n * 1000, (n + 1) * 1000).join(",")}]}`;
  const control = JSON.parse(sample.after.control);
  control.expectedMovements.push(...copies.map(({ statementId }) => ({ statementId, creditMinor: "3742" })));
  const packet = withAfter({ capture: replace(sample.after.capture, '"pageSize": 500', '"pageSize": 1000'),
    page0: page(0), page1: page(1), control: JSON.stringify({ ...control, pageSize: 1000, expectedRowCount: 1001, expectedCreditMinor: "2499437" }) });
  assert.deepEqual(pass(packet).comparison.delta, { currency: "TRY", newlyObservedRows: 500, saleCreditDeltaMinor: "1871000" });
});

test("cannot silently replace either pinned cut, even when the altered packet still passes T07", () => {
  for (const cut of cuts) {
    const reformatted = { ...sample[cut], control: `${sample[cut].control} ` };
    verifiedCut(reformatted);
    assert.equal(reject({ [cut]: reformatted }, "cut_digest_mismatch").cut, cut);
  }
  reject({ before: sample.after, after: sample.before }, "cut_digest_mismatch");
});

test("distinct rereads must be later, after their own window end, and use a new capture reference", () => {
  for (const millis of ["1795068000000", "1795050000000"]) {
    reject({ comparison: replace(sample.comparison, "1795154400000", millis) }, "reread_not_later");
  }
  assert.equal(reject({ comparison: replace(sample.comparison, "1795068000000", "1795035599999") }, "cut_before_window_end").cut, "before");
  reject({ comparison: replace(sample.comparison, "1795154400000", "1795154400") }, "invalid_millis");
  const reused = withAfter({ capture: replace(sample.after.capture, "SYN-T08-CUT-02", "SYN-T07-CUT-01"),
    control: replace(sample.after.control, "SYN-T08-CUT-02", "SYN-T07-CUT-01") });
  assert.equal(reject(reused, "capture_ref_reused").field, "captureRef");
});

test("valid cuts for another account or another millisecond window cannot be compared", () => {
  const shifted = withAfter({ capture: replace(sample.after.capture, "1794949200000", "1794949199000"),
    control: replace(sample.after.control, "1794949200000", "1794949199000") });
  verifiedCut(shifted.after);
  assert.equal(reject(shifted, "reread_scope_mismatch").field, "fromMillis");
  const other = (text: string) => text.replaceAll("9007199254741011", "9007199254741012");
  const foreign = withAfter({ capture: other(sample.after.capture), control: other(sample.after.control),
    page0: other(sample.after.page0), page1: other(sample.after.page1) });
  verifiedCut(foreign.after);
  assert.equal(reject(foreign, "reread_scope_mismatch").field, "sellerId");
});

test("a missing prior ID cannot be paired by equal date, order or amount or treated as a new sale", () => {
  const changed = withAfter({ page1: replace(sample.after.page1, "9007199254742499", "9007199254742502"),
    control: replace(sample.after.control, "9007199254742499", "9007199254742502") });
  assert.equal(verifiedCut(changed.after).totals.saleCreditMinor, "632179");
  const issue = reject(changed, "prior_statement_not_observed");
  assert.deepEqual(issue.beforeSource, { document: "settlements.sale.page-0.json", page: 0, contentIndex: 499 });
  assert.equal(issue.afterSource, undefined);
  const shrunk = pinCuts({ before: sample.after, after: sample.before });
  assert.equal(reject(shrunk, "prior_statement_not_observed").afterSource, undefined);
});

test("offsetting amount changes or different source precision on an existing ID block the entire delta", () => {
  const shifted = withAfter({ page0: sample.after.page0.replace('"credit":12.3400', '"credit":12.3500').replace('"credit":37.4200', '"credit":37.4100'),
    control: sample.after.control.replace('"creditMinor":"1234"', '"creditMinor":"1235"').replace('"creditMinor":"3742"', '"creditMinor":"3741"') });
  assert.equal(verifiedCut(shifted.after).totals.saleCreditMinor, "632179");
  assert.equal(reject(shifted, "prior_statement_changed").field, "credit");
  const precision = withAfter({ page1: replace(sample.after.page1, "44.9500", "44.95") });
  const issue = reject(precision, "prior_statement_changed");
  assert.equal(issue.field, "credit");
  assert.deepEqual(issue.afterSource, { document: "settlements.sale.page-1.json", page: 1, contentIndex: 0 });
});

test("changes to retained transaction and payout evidence require review rather than silent overwrite", () => {
  const changed = withAfter({ page1: replace(sample.after.page1, "1794949699000", "1794949699001") });
  assert.equal(reject(changed, "prior_statement_changed").field, "transactionDate");
  const payout = withAfter({ page0: replace(sample.after.page0, "9007199254741003", "9007199254741004") });
  assert.equal(reject(payout, "prior_statement_changed").field, "paymentOrderId");
  const fee = withAfter({ page0: replace(sample.after.page0, '"commissionAmount":1.8510', '"commissionAmount":1.8511') });
  assert.equal(reject(fee, "prior_statement_changed").field, "commissionAmount");
});

test("a new explicit zero is an observation and a large new credit stays exact", () => {
  for (const [raw, minor, sum] of [["0.0000", "0", "628437"], ["90071992547409.9300", "9007199254740993", "9007199255369430"]]) {
    const packet = withAfter({ page0: replace(sample.after.page0, "37.4200", raw),
      control: sample.after.control.replace('"3742"', `"${minor}"`).replace('"632179"', `"${sum}"`) });
    const { comparison } = pass(packet);
    assert.equal(comparison.delta.newlyObservedRows, 1);
    assert.equal(comparison.delta.saleCreditDeltaMinor, minor);
    assert.equal(comparison.after.saleCreditMinor, sum);
  }
});

test("requires two complete T07 checks even if the comparison pins contain plausible digests", () => {
  const missing = reject({ after: { ...sample.after, page1: undefined } }, "cut_not_verified");
  assert.equal(missing.cut, "after");
  assert.equal(missing.sourceIssue?.code, "missing_page");
  const wrong = reject({ before: { ...sample.before, control: replace(sample.before.control, '"628437"', '"628438"') } }, "cut_not_verified");
  assert.equal(wrong.cut, "before");
  assert.equal(wrong.sourceIssue?.code, "credit_total_mismatch");
  const malformed = withAfter({ page1: sample.after.page1.slice(0, -4) });
  assert.equal(reject(malformed, "cut_not_verified", "invalid_package").sourceIssue?.code, "invalid_json");
});

test("comparison JSON refuses missing pins, ambiguous keys, oversized input or non-synthetic scope", () => {
  const descriptor = JSON.parse(sample.comparison);
  reject({ comparison: JSON.stringify({ ...descriptor, after: null }) }, "missing_cut_pin");
  reject({ comparison: replace(sample.comparison, digest(sample.after), "not-a-digest") }, "invalid_cut_digest");
  reject({ comparison: replace(sample.comparison, '"synthetic": true', '"synthetic": false') }, "unsupported_scope");
  reject({ comparison: replace(sample.comparison, '"before":', '"before":null, "befo\\u0072e":') }, "duplicate_json_key", "invalid_package");
  reject({ comparison: "[]" }, "expected_object", "invalid_package");
  reject({ comparison: " ".repeat(trendyolSaleRereadMaxBytes + 1) }, "file_too_large", "invalid_package");
});

test("offline CLI keeps pinned files read-only, redacts raw identities, and refuses missing or redirected cuts", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "meridian-reread-test-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const entries: [string, string][] = [[join(dir, trendyolSaleRereadFile), sample.comparison]];
  for (const cut of cuts) {
    await mkdir(join(dir, cut));
    for (const key of keys) entries.push([join(dir, cut, trendyolSalePagesFiles[key]), sample[cut][key]]);
  }
  await Promise.all(entries.map(([path, text]) => writeFile(path, text)));
  const run = (path = dir) => spawnSync(process.execPath, ["--import", "tsx", "scripts/trendyol-sale-reread-check.ts", path], { encoding: "utf8", timeout: 10_000 });
  const valid = run();
  assert.equal(valid.status, 0, valid.stderr);
  assert.equal(valid.stderr, "");
  assert.deepEqual(JSON.parse(valid.stdout), pass());
  assert.doesNotMatch(valid.stdout, /900719925474|SYN-T0[78]|9071201|statementId|meridian-reread-test-/);
  assert.equal(run().stdout, valid.stdout);
  for (const [path, text] of entries) assert.equal(await readFile(path, "utf8"), text);

  await unlink(join(dir, "after", trendyolSalePagesFiles.page1));
  const missing = run();
  assert.equal(missing.status, 1);
  const receipt = JSON.parse(missing.stdout);
  assert.equal(receipt.comparison, null);
  assert.equal(receipt.issue.sourceIssue.code, "missing_page");
  await rm(join(dir, "after"), { recursive: true });
  await symlink(join(dir, "before"), join(dir, "after"), "dir");
  const redirected = run();
  assert.equal(redirected.status, 2);
  assert.equal(JSON.parse(redirected.stdout).issue.code, "unavailable_or_invalid_directory");
  assert.doesNotMatch(redirected.stdout, /meridian-reread-test-/);
  assert.equal(run("https://example.invalid/").status, 2);
});
