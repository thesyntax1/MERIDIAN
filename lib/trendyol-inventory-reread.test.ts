import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, symlink, unlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { checkTrendyolInventory, trendyolInventoryFiles, trendyolInventoryRules, type InventoryDocuments } from "./source-intake/trendyol-inventory";
import { checkTrendyolInventoryReread, trendyolInventoryRereadFile, trendyolInventoryRereadMaxBytes, type InventoryRereadDocuments } from "./source-intake/trendyol-inventory-reread";

const keys = ["capture", "page", "control"] as const;
const cuts = ["before", "after"] as const;
const loadCut = (name: string) => Object.fromEntries(keys.map((key) => [key,
  readFileSync(new URL(`../fixtures/finance/${name}/${trendyolInventoryFiles[key]}`, import.meta.url), "utf8"),
])) as InventoryDocuments;
const sample = {
  comparison: readFileSync(new URL(`../fixtures/finance/trendyol-inventory-reread/${trendyolInventoryRereadFile}`, import.meta.url), "utf8"),
  before: loadCut("trendyol-inventory"), after: loadCut("trendyol-inventory-reread/after"),
};
const sha256 = (raw: string) => createHash("sha256").update(raw, "utf8").digest("hex");
const digest = (cut: InventoryDocuments) => sha256(JSON.stringify([trendyolInventoryRules, ...keys.map((key) => cut[key])]));
const check = (overrides: Partial<InventoryRereadDocuments> = {}) => checkTrendyolInventoryReread({ ...sample, ...overrides });
const firstModified = "1794862800000", secondModified = "1795008600000";

function replace(raw: string, from: string, to: string) {
  assert.ok(raw.includes(from), from);
  return raw.replace(from, to);
}
// Test-only pins let independent scenarios reach the comparison rules; the CLI never re-pins an input.
function bound(cuts: Partial<Pick<InventoryRereadDocuments, "before" | "after">>) {
  const docs = { ...sample, ...cuts };
  return { ...docs, comparison: JSON.stringify({ ...JSON.parse(docs.comparison),
    beforeEvidenceSha256: digest(docs.before), afterEvidenceSha256: digest(docs.after) }) };
}
function stock(cut: InventoryDocuments, quantity: number, modified: string | null): InventoryDocuments {
  const control = JSON.parse(cut.control);
  const page = replace(replace(cut.page, `"quantity": ${control.expectedQuantity}`, `"quantity": ${quantity}`),
    `"stockLastModifiedDate": ${control.expectedStockLastModifiedDate}`, `"stockLastModifiedDate": ${modified}`);
  return { ...cut, page, control: JSON.stringify({ ...control, expectedQuantity: quantity, expectedStockLastModifiedDate: modified }) };
}
function redate(cut: InventoryDocuments, capturedAtMillis: string) {
  const metadata = (raw: string) => JSON.stringify({ ...JSON.parse(raw), capturedAtMillis });
  return { ...cut, capture: metadata(cut.capture), control: metadata(cut.control) };
}

function flags(result: ReturnType<typeof checkTrendyolInventoryReread>) {
  assert.equal(result.authorizesIntake, false);
  assert.equal(result.catalogCompletenessProven, false);
  assert.equal(result.physicalStockProven, false);
  assert.equal(result.stockFreshnessProven, false);
}
function pass(overrides?: Partial<InventoryRereadDocuments>) {
  const result = check(overrides);
  if (result.status !== "synthetic_pass") assert.fail(JSON.stringify(result));
  flags(result);
  return result;
}
function reject(overrides: Partial<InventoryRereadDocuments>, code: string, status: "blocked" | "invalid_package" = "blocked") {
  const result = check(overrides);
  if (result.status === "synthetic_pass") assert.fail(`unexpected pass: ${code}`);
  assert.equal(result.status, status);
  assert.equal(result.comparison, null);
  flags(result);
  assert.equal(result.issue.code, code);
  return result.issue;
}

test("the later cut reports seven units without rewriting the original controlled zero or merging dates", () => {
  const result = pass({ before: Object.freeze({ ...sample.before }), after: Object.freeze({ ...sample.after }) });
  assert.deepEqual(result, pass());
  const sourceRow = { document: "inventory.v2.json", contentIndex: 0, variantIndex: 0 };
  assert.deepEqual(result.comparison, { mode: "later_observation", quantityDelta: 7, stockLastModifiedRelation: "advanced",
    before: { quantity: 0, capturedAt: { millis: "1794949200000", istanbulDay: "2026-11-18" },
      stockLastModifiedDate: { millis: firstModified, istanbulDay: "2026-11-17" }, evidenceSha256: digest(sample.before), sourceRow },
    after: { quantity: 7, capturedAt: { millis: "1795071600000", istanbulDay: "2026-11-19" },
      stockLastModifiedDate: { millis: secondModified, istanbulDay: "2026-11-18" }, evidenceSha256: digest(sample.after), sourceRow },
  });
  assert.equal(result.evidenceSha256, sha256(JSON.stringify([result.rules, sample.comparison, digest(sample.before), digest(sample.after)])));
});

test("an exact replay does not become a new observation, and equal-time edits are not a replay", () => {
  const replay = pass(bound({ after: sample.before }));
  assert.equal(replay.comparison.mode, "replay");
  assert.equal(replay.comparison.quantityDelta, 0);
  assert.deepEqual(replay.comparison.before, replay.comparison.after);
  const reformatted = { ...sample.before, page: `${sample.before.page} ` };
  reject(bound({ after: reformatted }), "reread_not_later");
});

test("a later controlled reading may repeat the same page, quantity and source timestamp", () => {
  const result = pass(bound({ after: redate(sample.before, "1794949200001") }));
  assert.equal(result.comparison.mode, "later_observation");
  assert.equal(result.comparison.quantityDelta, 0);
  assert.equal(result.comparison.stockLastModifiedRelation, "unchanged");
  assert.deepEqual(result.comparison.before.stockLastModifiedDate, result.comparison.after.stockLastModifiedDate);
  const sameQuantityNewDate = pass(bound({ after: stock(sample.after, 0, secondModified) }));
  assert.equal(sameQuantityNewDate.comparison.quantityDelta, 0);
  assert.equal(sameQuantityNewDate.comparison.stockLastModifiedRelation, "advanced");
});

test("an explicit second zero has a negative observed delta; zero is never inserted for a missing quantity", () => {
  const positiveBefore = stock(sample.before, 7, firstModified);
  const zeroAfter = stock(sample.after, 0, secondModified);
  const { comparison } = pass(bound({ before: positiveBefore, after: zeroAfter }));
  assert.equal(comparison.after.quantity, 0);
  assert.equal(comparison.quantityDelta, -7);
  for (const page of [replace(zeroAfter.page, '"quantity": 0,', ""), replace(zeroAfter.page, '"quantity": 0', '"quantity": null')]) {
    const issue = reject(bound({ before: positiveBefore, after: { ...zeroAfter, page } }), "cut_not_verified");
    assert.equal(issue.cut, "after");
    assert.equal(issue.sourceIssue?.code, "missing_stock_quantity");
  }
});

test("compares local capture chronology at exact milliseconds, not Istanbul date alone", () => {
  for (const ms of ["1794949200000", "1794949199999"]) {
    const after = redate(stock(sample.after, 7, "1794900000000"), ms);
    assert.equal(reject(bound({ after }), "reread_not_later").field, "capturedAtMillis");
  }
  const delayed = pass(bound({ after: stock(sample.after, 7, "1794900000000") }));
  assert.ok(Number(delayed.comparison.after.stockLastModifiedDate?.millis) < Number(delayed.comparison.before.capturedAt.millis));
  assert.equal(delayed.comparison.quantityDelta, 7); // Observation difference only, not a change dated between reads.
});

test("independently valid cuts for a different seller, variant, product or barcode are not compared", () => {
  const cases = [
    ["sellerId", "9007199254741011", "9007199254741012"], ["variantId", "9007199254741060", "9007199254741061"],
    ["contentId", "9007199254741040", "9007199254741041"], ["productMainId", '"00042"', '"00043"'],
    ["barcode", '"0010203040506"', '"10203040506"'],
  ] as const;
  for (const [field, from, to] of cases) {
    const after = Object.fromEntries(keys.map((key) => [key, sample.after[key].replaceAll(from, to)])) as InventoryDocuments;
    assert.equal(checkTrendyolInventory(after).status, "synthetic_pass");
    assert.equal(reject(bound({ after }), "reread_scope_mismatch").field, field);
  }
});

test("a regressed known source clock, or a different quantity at the same known source time, requires review", () => {
  const after = stock(sample.after, 0, "1794862799999");
  assert.equal(checkTrendyolInventory(after).status, "synthetic_pass");
  assert.equal(reject(bound({ after }), "stock_timestamp_regressed").field, "stockLastModifiedDate");
  const conflict = stock(sample.after, 7, firstModified);
  assert.equal(checkTrendyolInventory(conflict).status, "synthetic_pass");
  assert.equal(reject(bound({ after: conflict }), "quantity_changed_at_same_stock_timestamp").field, "quantity");
});

test("explicit null source dates stay unknown and never become capture times; missing timestamps fail", () => {
  const nullBefore = stock(sample.before, 0, null), nullAfter = stock(sample.after, 7, null);
  for (const [before, after] of [[nullBefore, sample.after], [sample.before, nullAfter], [nullBefore, nullAfter]]) {
    const result = pass(bound({ before, after }));
    assert.equal(result.comparison.stockLastModifiedRelation, "unknown");
    assert.equal(result.comparison.quantityDelta, 7);
    if (before === nullBefore) assert.equal(result.comparison.before.stockLastModifiedDate, null);
    if (after === nullAfter) assert.equal(result.comparison.after.stockLastModifiedDate, null);
  }
  const missing = { ...nullAfter, page: replace(nullAfter.page, '"stockLastModifiedDate": null', '"unusedDate": null') };
  assert.equal(reject(bound({ after: missing }), "cut_not_verified").sourceIssue?.code, "missing_stock_timestamp");
});

test("requires two separately pinned and controlled T04 results, even for stock-neutral edits", () => {
  for (const cut of cuts) {
    const changed = { ...sample[cut], page: `${sample[cut].page}\n` };
    assert.equal(checkTrendyolInventory(changed).status, "synthetic_pass");
    assert.equal(reject({ [cut]: changed }, "cut_digest_mismatch").cut, cut);
  }
  const after = { ...sample.after, control: replace(sample.after.control, '"expectedQuantity": 7', '"expectedQuantity": 6') };
  const issue = reject(bound({ after }), "cut_not_verified");
  assert.equal(issue.cut, "after");
  assert.equal(issue.sourceIssue?.code, "stock_quantity_mismatch");
  const before = { ...sample.before, control: replace(sample.before.control, "1794949200000", "1794949200001") };
  assert.equal(reject(bound({ before }), "cut_not_verified").sourceIssue?.code, "control_cut_mismatch");
  const future = stock(sample.after, 7, "1795071600001");
  assert.equal(reject(bound({ after: future }), "cut_not_verified").sourceIssue?.code, "stock_timestamp_after_capture");
});

test("bad shape, decoded duplicate keys and oversized comparison data fail closed", () => {
  reject({ comparison: "[]" }, "expected_object", "invalid_package");
  reject({ comparison: sample.comparison.slice(0, -5) }, "invalid_json", "invalid_package");
  reject({ comparison: " ".repeat(trendyolInventoryRereadMaxBytes + 1) }, "file_too_large", "invalid_package");
  reject({ comparison: replace(sample.comparison, '"beforeEvidenceSha256":', '"beforeEvidenceSha256": null, "bef\\u006freEvidenceSha256":') },
    "duplicate_json_key", "invalid_package");
  reject({ comparison: replace(sample.comparison, '"synthetic": true', '"synthetic": false') }, "unsupported_scope");
  reject({ comparison: replace(sample.comparison, digest(sample.before), "not-a-digest") }, "invalid_cut_digest");
  const invalid = bound({ after: { ...sample.after, page: '["no-page"]' } });
  assert.equal(reject(invalid, "cut_not_verified", "invalid_package").sourceIssue?.code, "expected_object");
});

test("the offline CLI is deterministic, redacted and read-only; failures do not publish a new or fallback observation", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "meridian-inventory-reread-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const entries: [string, string][] = [[join(dir, trendyolInventoryRereadFile), sample.comparison]];
  for (const cut of cuts) {
    await mkdir(join(dir, cut));
    for (const key of keys) entries.push([join(dir, cut, trendyolInventoryFiles[key]), sample[cut][key]]);
  }
  await Promise.all(entries.map(([path, text]) => writeFile(path, text)));
  const run = (path = dir) => spawnSync(process.execPath, ["--import", "tsx", "scripts/trendyol-inventory-reread-check.ts", path], { encoding: "utf8", timeout: 12_000 });
  const valid = run();
  assert.equal(valid.status, 0, valid.stderr);
  assert.equal(valid.stderr, "");
  assert.deepEqual(JSON.parse(valid.stdout), pass());
  assert.doesNotMatch(valid.stdout, /900719925474|0010203040506|679\.99|synthetic-T1[01]-cursor|meridian-inventory-reread-/);
  assert.equal(run().stdout, valid.stdout);
  for (const [path, text] of entries) assert.equal(await readFile(path, "utf8"), text);

  const page = join(dir, "after", trendyolInventoryFiles.page);
  await writeFile(page, replace(sample.after.page, '"quantity": 7,', ""));
  const blocked = run();
  assert.equal(blocked.status, 1);
  const receipt = JSON.parse(blocked.stdout);
  assert.equal(receipt.comparison, null);
  assert.equal(receipt.issue.sourceIssue.code, "missing_stock_quantity");
  assert.equal(await readFile(join(dir, "before", trendyolInventoryFiles.page), "utf8"), sample.before.page);
  await writeFile(page, Buffer.from([0xc3, 0x28]));
  assert.equal(run().status, 2);
  await unlink(page);
  assert.equal(run().status, 2);
  await rm(join(dir, "after"), { recursive: true });
  await symlink(join(dir, "before"), join(dir, "after"), "dir");
  const invalid = run();
  assert.equal(invalid.status, 2);
  assert.equal(JSON.parse(invalid.stdout).issue.code, "unavailable_or_invalid_directory");
  assert.doesNotMatch(invalid.stdout, /meridian-inventory-reread-/);
  assert.equal(run("https://example.invalid/").status, 2);
});
