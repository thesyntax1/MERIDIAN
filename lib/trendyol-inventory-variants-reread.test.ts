import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, symlink, unlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { trendyolInventoryComparisonFile, trendyolInventoryComparisonMaxBytes, type InventoryComparisonDocuments } from "./source-intake/trendyol-inventory-comparison";
import { trendyolInventoryFiles, type InventoryDocument, type InventoryDocuments } from "./source-intake/trendyol-inventory-packet";
import { checkTrendyolInventoryVariants, trendyolInventoryVariantsRules } from "./source-intake/trendyol-inventory-variants";
import { checkTrendyolInventoryVariantsReread } from "./source-intake/trendyol-inventory-variants-reread";

const keys = ["capture", "page", "control"] as const;
const cuts = ["before", "after"] as const;
const loadCut = (name: string) => Object.fromEntries(keys.map((key) => [key,
  readFileSync(new URL(`../fixtures/finance/${name}/${trendyolInventoryFiles[key]}`, import.meta.url), "utf8"),
])) as InventoryDocuments;
const sample = {
  comparison: readFileSync(new URL(`../fixtures/finance/trendyol-inventory-variants-reread/${trendyolInventoryComparisonFile}`, import.meta.url), "utf8"),
  before: loadCut("trendyol-inventory-variants"), after: loadCut("trendyol-inventory-variants-reread/after"),
};
const sha256 = (raw: string) => createHash("sha256").update(raw, "utf8").digest("hex");
const digest = (cut: InventoryDocuments) => sha256(JSON.stringify([trendyolInventoryVariantsRules, ...keys.map((key) => cut[key])]));
const check = (overrides: Partial<InventoryComparisonDocuments> = {}) => checkTrendyolInventoryVariantsReread({ ...sample, ...overrides });
const firstId = "9223372036854775806", secondId = "9223372036854775807";
const firstCutMillis = "1794985200000", secondCutMillis = "1795071600000";
const oldSourceTime = 1794927600000, newSourceTime = 1795008600000;

function replace(raw: string, from: string, to: string) {
  assert.equal(raw.split(from).length, 2, from);
  return raw.replace(from, to);
}

// Test-only bindings let mutations reach the T12 row rules and cross-cut rules independently.
function bound(after: InventoryDocuments, before = sample.before): InventoryComparisonDocuments {
  return { before, after, comparison: JSON.stringify({ ...JSON.parse(sample.comparison),
    beforeEvidenceSha256: digest(before), afterEvidenceSha256: digest(after) }) };
}
function withPage(cut: InventoryDocuments, page: string): InventoryDocuments {
  return { ...cut, page, capture: JSON.stringify({ ...JSON.parse(cut.capture), pageSha256: sha256(page) }) };
}
function changeRows(cut: InventoryDocuments, key: InventoryDocument, edit: (rows: Record<string, unknown>[]) => void) {
  // Quote IDs of the fixed fixtures before modifying them with ordinary JSON; the production proof never rounds them.
  const body = JSON.parse(cut[key].replace(/("(?:contentId|variantId)": )(\d+)/g, '$1"$2"'));
  edit(key === "page" ? body.content[0].variants : body.variants);
  const raw = JSON.stringify(body);
  return key === "page" ? withPage(cut, raw) : { ...cut, [key]: raw };
}
function stock(cut: InventoryDocuments, variantId: string, quantity: number, modified: number | null) {
  const page = changeRows(cut, "page", (rows) => {
    const row = rows.find((item) => item.variantId === variantId)!;
    row.quantity = quantity;
    row.stockLastModifiedDate = modified;
  });
  return changeRows(page, "control", (rows) => {
    const row = rows.find((item) => item.variantId === variantId)!;
    row.expectedQuantity = quantity;
    row.expectedStockLastModifiedDate = modified;
  });
}
function redate(cut: InventoryDocuments, capturedAtMillis: string) {
  const metadata = (raw: string) => JSON.stringify({ ...JSON.parse(raw), capturedAtMillis });
  return { ...cut, capture: metadata(cut.capture), control: metadata(cut.control) };
}
function flags(result: ReturnType<typeof checkTrendyolInventoryVariantsReread>) {
  assert.equal(result.authorizesIntake, false);
  assert.equal(result.catalogCompletenessProven, false);
  assert.equal(result.physicalStockProven, false);
  assert.equal(result.stockFreshnessProven, false);
}
function pass(overrides?: Partial<InventoryComparisonDocuments>) {
  const result = check(overrides);
  if (result.status !== "synthetic_pass") assert.fail(JSON.stringify(result));
  flags(result);
  return result;
}
function reject(overrides: Partial<InventoryComparisonDocuments>, code: string, status: "blocked" | "invalid_package" = "blocked") {
  const result = check(overrides);
  if (result.status === "synthetic_pass") assert.fail(`unexpected pass: ${code}`);
  assert.equal(result.status, status);
  assert.equal(result.comparison, null);
  assert.equal("evidenceSha256" in result, false);
  flags(result);
  assert.equal(result.issue.code, code);
  return result.issue;
}

const observation = (quantity: number, variantIndex: number, controlIndex: number, stockLastModifiedDate: { millis: string; istanbulDay: string } | null) => ({
  quantity, stockLastModifiedDate, sourceRow: { document: "inventory.v2.json", contentIndex: 0, variantIndex },
  controlRow: { document: "control.json", variantIndex: controlIndex },
});

test("a later cut matches reversed rows to the same exact pairs and shows zero and negative deltas separately", () => {
  const result = pass({ before: Object.freeze({ ...sample.before }), after: Object.freeze({ ...sample.after }) });
  assert.deepEqual(result, pass());
  assert.deepEqual(result.comparison, {
    mode: "later_observation",
    before: { capturedAt: { millis: firstCutMillis, istanbulDay: "2026-11-18" }, evidenceSha256: digest(sample.before) },
    after: { capturedAt: { millis: secondCutMillis, istanbulDay: "2026-11-19" }, evidenceSha256: digest(sample.after) },
    variants: [
      { before: observation(0, 0, 1, null), after: observation(0, 1, 0, null),
        quantityChanged: false, quantityDelta: 0, stockLastModifiedRelation: "unknown" },
      { before: observation(12, 1, 0, { millis: String(oldSourceTime), istanbulDay: "2026-11-17" }),
        after: observation(7, 0, 1, { millis: String(newSourceTime), istanbulDay: "2026-11-18" }),
        quantityChanged: true, quantityDelta: -5, stockLastModifiedRelation: "advanced" },
    ],
  });
  assert.equal(result.evidenceSha256, sha256(JSON.stringify([result.rules, sample.comparison, digest(sample.before), digest(sample.after)])));
});

test("byte-identical replay has no changed quantities; same-time reordering is not a later observation", () => {
  const replay = pass(bound(sample.before));
  assert.equal(replay.comparison.mode, "replay");
  for (const row of replay.comparison.variants) {
    assert.deepEqual(row.before, row.after);
    assert.equal(row.quantityChanged, false);
    assert.equal(row.quantityDelta, 0);
  }
  const reordered = changeRows(sample.before, "page", (rows) => { rows.reverse(); });
  assert.equal(reject(bound(reordered), "reread_not_later").field, "capturedAtMillis");
  reject(bound(redate(sample.before, "1794985199999")), "reread_not_later");
  const later = pass(bound(redate(reordered, "1794985200001")));
  assert.equal(later.comparison.mode, "later_observation");
  assert.equal(later.comparison.before.capturedAt.istanbulDay, later.comparison.after.capturedAt.istanbulDay);
  assert.deepEqual(later.comparison.variants.map((row) => [row.after.sourceRow.variantIndex, row.quantityChanged, row.quantityDelta]),
    [[1, false, 0], [0, false, 0]]);
  assert.equal(later.comparison.variants[1].stockLastModifiedRelation, "unchanged");
});

test("a new controlled source date alone does not mark an unchanged quantity as different", () => {
  const after = stock(sample.after, secondId, 12, newSourceTime);
  const result = pass(bound(after));
  assert.equal(result.comparison.mode, "later_observation");
  assert.ok(result.comparison.variants.every((row) => !row.quantityChanged && row.quantityDelta === 0));
  assert.equal(result.comparison.variants[1].stockLastModifiedRelation, "advanced");
});

test("an unchanged combined quantity cannot hide two independently controlled row differences", () => {
  const after = stock(stock(sample.after, firstId, 4, null), secondId, 8, newSourceTime);
  const result = pass(bound(after));
  assert.deepEqual(result.comparison.variants.map((row) => [row.before.quantity, row.after.quantity, row.quantityDelta, row.quantityChanged]),
    [[0, 4, 4, true], [12, 8, -4, true]]);
  const swapped = changeRows(sample.after, "page", (rows) => { [rows[0].quantity, rows[1].quantity] = [rows[1].quantity, rows[0].quantity]; });
  const issue = reject(bound(swapped), "cut_not_verified");
  assert.equal(issue.cut, "after");
  assert.equal(issue.sourceIssue?.code, "stock_quantity_mismatch");
});

test("a separately valid cut for a different seller, product or variant is blocked", () => {
  for (const [field, from, to] of [
    ["sellerId", "9007199254741011", "9007199254741012"], ["contentId", "9007199254741040", "9007199254741041"],
    ["productMainId", '"00042"', '"42"'], ["variantId", secondId, "9223372036854775805"],
    ["barcode", '"0004210000018"', '"4210000018"'],
  ]) {
    const after = Object.fromEntries(keys.map((key) => [key, sample.after[key].replaceAll(from, to)])) as InventoryDocuments;
    const local = withPage(after, after.page);
    assert.equal(checkTrendyolInventoryVariants(local).status, "synthetic_pass");
    assert.equal(reject(bound(local), "reread_scope_mismatch").field, field);
  }
});

test("equal variant-ID and barcode sets cannot hide crossed pairs between complete cuts", () => {
  const after = keys.reduce((cut, key) => changeRows(cut, key, (rows) => { [rows[0].barcode, rows[1].barcode] = [rows[1].barcode, rows[0].barcode]; }), sample.after);
  assert.equal(checkTrendyolInventoryVariants(after).status, "synthetic_pass");
  const issue = reject(bound(after), "reread_scope_mismatch");
  assert.equal(issue.cut, "after");
  assert.equal(issue.field, "barcode");
  assert.equal(issue.sourceRow?.variantIndex, 1);
});

test("missing or duplicate rows in either cut block the full comparison", () => {
  for (const cut of cuts) {
    for (const [code, edit] of [
      ["expected_two_variants", (rows: Record<string, unknown>[]) => { rows.pop(); }],
      ["duplicate_variant_id", (rows: Record<string, unknown>[]) => { rows[1].variantId = rows[0].variantId; }],
      ["duplicate_barcode", (rows: Record<string, unknown>[]) => { rows[1].barcode = rows[0].barcode; }],
    ] as const) {
      const changed = changeRows(sample[cut], "page", edit);
      const issue = reject(cut === "before" ? bound(sample.after, changed) : bound(changed), "cut_not_verified");
      assert.equal(issue.cut, cut);
      assert.equal(issue.sourceIssue?.code, code);
    }
  }
});

test("a later explicit zero is evidence, but missing or null quantity never falls back to the old read", () => {
  const zero = stock(sample.after, secondId, 0, newSourceTime);
  const result = pass(bound(zero));
  assert.deepEqual(result.comparison.variants.map((row) => [row.after.quantity, row.quantityDelta]), [[0, 0], [0, -12]]);
  for (const edit of [(row: Record<string, unknown>) => { delete row.quantity; }, (row: Record<string, unknown>) => { row.quantity = null; }]) {
    const after = changeRows(zero, "page", (rows) => edit(rows[0]));
    const issue = reject(bound(after), "cut_not_verified");
    assert.equal(issue.cut, "after");
    assert.equal(issue.sourceIssue?.code, "missing_stock_quantity");
  }
});

test("known stock dates are compared per pair; nullable dates stay unknown and never borrow capture time", () => {
  const regressed = reject(bound(stock(sample.after, secondId, 12, oldSourceTime - 1)), "stock_timestamp_regressed");
  assert.equal(regressed.sourceRow?.variantIndex, 0);
  const conflict = reject(bound(stock(sample.after, secondId, 7, oldSourceTime)), "quantity_changed_at_same_stock_timestamp");
  assert.equal(conflict.field, "quantity");
  assert.equal(conflict.sourceRow?.variantIndex, 0);
  const future = reject(bound(stock(sample.after, secondId, 7, Number(secondCutMillis) + 1)), "cut_not_verified");
  assert.equal(future.sourceIssue?.code, "stock_timestamp_after_capture");
  const nullable = pass(bound(stock(sample.after, secondId, 7, null))).comparison.variants[1];
  assert.equal(nullable.after.stockLastModifiedDate, null);
  assert.equal(nullable.stockLastModifiedRelation, "unknown");
  assert.equal(nullable.quantityDelta, -5);
});

test("requires each T12 page binding, independent control and comparison digest", () => {
  const issue = reject({ after: { ...sample.after, page: `${sample.after.page} ` } }, "cut_not_verified");
  assert.equal(issue.cut, "after");
  assert.equal(issue.sourceIssue?.code, "page_binding_mismatch");
  for (const cut of cuts) {
    const changed = { ...sample[cut], control: `${sample[cut].control} ` };
    assert.equal(checkTrendyolInventoryVariants(changed).status, "synthetic_pass");
    assert.equal(reject({ [cut]: changed }, "cut_digest_mismatch").cut, cut);
  }
  const after = { ...sample.after, control: replace(sample.after.control, '"expectedStockLastModifiedDate": "1795008600000"', '"expectedStockLastModifiedDate": null') };
  assert.equal(reject(bound(after), "cut_not_verified").sourceIssue?.code, "stock_timestamp_mismatch");
  reject({ comparison: replace(sample.comparison, digest(sample.before), "unpinned") }, "invalid_cut_digest");
  reject({ comparison: replace(sample.comparison, '"synthetic": true', '"synthetic": false') }, "unsupported_scope");
});

test("bad JSON, decoded duplicate keys and oversized comparison descriptors are invalid packages", () => {
  reject({ comparison: "[]" }, "expected_object", "invalid_package");
  reject({ comparison: sample.comparison.slice(0, -8) }, "invalid_json", "invalid_package");
  reject({ comparison: " ".repeat(trendyolInventoryComparisonMaxBytes + 1) }, "file_too_large", "invalid_package");
  reject({ comparison: replace(sample.comparison, '"afterEvidenceSha256":', '"afterEvidenceSha256": null, "aft\\u0065rEvidenceSha256":') },
    "duplicate_json_key", "invalid_package");
  const invalid = withPage(sample.after, replace(sample.after.page, '"quantity": 7', '"quantity": 0, "\\u0071uantity": 7'));
  assert.equal(reject(bound(invalid), "cut_not_verified", "invalid_package").sourceIssue?.code, "duplicate_json_key");
});

test("the local CLI preserves the first packet, redacts identities and separates blocked from invalid evidence", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "meridian-two-stock-cuts-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const packet = join(dir, "packet");
  const comparison = join(packet, trendyolInventoryComparisonFile);
  const entries: [string, string][] = [[comparison, sample.comparison]];
  for (const cut of cuts) {
    await mkdir(join(packet, cut), { recursive: true });
    for (const key of keys) entries.push([join(packet, cut, trendyolInventoryFiles[key]), sample[cut][key]]);
  }
  await Promise.all(entries.map(([path, text]) => writeFile(path, text)));
  const run = (...args: string[]) => spawnSync(process.execPath, ["--import", "tsx", "scripts/trendyol-inventory-variants-reread-check.ts", ...args], { encoding: "utf8", timeout: 12_000 });
  const valid = run(packet);
  assert.equal(valid.status, 0, valid.stderr);
  assert.equal(valid.stderr, "");
  assert.deepEqual(JSON.parse(valid.stdout), pass());
  const privateFields = /900719925474|922337203685477|000421000001[78]|"00042"|000740|619\.99|629\.99|synthetic-T1[23]-cursor|meridian-two-stock-cuts-/;
  assert.doesNotMatch(valid.stdout, privateFields);
  assert.equal(run().stdout, valid.stdout);
  assert.equal(run(packet).stdout, valid.stdout);
  for (const [path, text] of entries) assert.equal(await readFile(path, "utf8"), text);

  const changed = bound(changeRows(sample.after, "page", (rows) => { rows.pop(); }));
  await writeFile(comparison, changed.comparison);
  for (const key of keys) await writeFile(join(packet, "after", trendyolInventoryFiles[key]), changed.after[key]);
  const blocked = run(packet);
  assert.equal(blocked.status, 1);
  assert.equal(JSON.parse(blocked.stdout).comparison, null);
  assert.equal(JSON.parse(blocked.stdout).issue.sourceIssue.code, "expected_two_variants");
  assert.doesNotMatch(blocked.stdout, privateFields);
  for (const key of keys) assert.equal(await readFile(join(packet, "before", trendyolInventoryFiles[key]), "utf8"), sample.before[key]);

  const page = join(packet, "after", trendyolInventoryFiles.page);
  await writeFile(page, Buffer.from([0xc3, 0x28]));
  const invalid = run(packet);
  assert.equal(invalid.status, 2);
  assert.equal(JSON.parse(invalid.stdout).issue.cut, "after");
  assert.equal(JSON.parse(invalid.stdout).comparison, null);
  assert.doesNotMatch(invalid.stdout, privateFields);
  await unlink(page);
  assert.equal(run(packet).status, 2);
  await symlink(join(packet, "before", trendyolInventoryFiles.page), page);
  assert.equal(run(packet).status, 2);
  await rm(join(packet, "after"), { recursive: true });
  await symlink(join(packet, "before"), join(packet, "after"), "dir");
  const alias = run(packet);
  assert.equal(alias.status, 2);
  assert.equal(JSON.parse(alias.stdout).issue.code, "unavailable_or_invalid_directory");
  assert.equal(run("https://example.invalid/").status, 2);
});
