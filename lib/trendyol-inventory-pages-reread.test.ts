import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, symlink, unlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { trendyolInventoryComparisonFile, trendyolInventoryComparisonMaxBytes } from "./source-intake/trendyol-inventory-comparison";
import { checkTrendyolInventoryPages, trendyolInventoryPagesFiles, trendyolInventoryPagesRules, type InventoryPagesDocuments } from "./source-intake/trendyol-inventory-pages";
import { checkTrendyolInventoryPagesReread, type InventoryPagesRereadDocuments } from "./source-intake/trendyol-inventory-pages-reread";

const keys = ["capture", "page0", "page1", "control"] as const;
const slots = ["page0", "page1"] as const;
const cuts = ["before", "after"] as const;
type CompleteCut = Required<InventoryPagesDocuments>;
const loadCut = (name: string) => Object.fromEntries(keys.map((key) => [key,
  readFileSync(new URL(`../fixtures/finance/${name}/${trendyolInventoryPagesFiles[key]}`, import.meta.url), "utf8"),
])) as CompleteCut;
const sample = {
  comparison: readFileSync(new URL(`../fixtures/finance/trendyol-inventory-pages-reread/${trendyolInventoryComparisonFile}`, import.meta.url), "utf8"),
  before: loadCut("trendyol-inventory-pages"), after: loadCut("trendyol-inventory-pages-reread/after"),
};
const sha256 = (raw: string) => createHash("sha256").update(raw, "utf8").digest("hex");
const digest = (cut: CompleteCut) => sha256(JSON.stringify([trendyolInventoryPagesRules, ...keys.map((key) => cut[key])]));
const check = (overrides: Partial<InventoryPagesRereadDocuments> = {}) => checkTrendyolInventoryPagesReread({ ...sample, ...overrides });
const firstId = "9007199254741040", secondId = "9007199254741041";
const beforeMillis = "1794992400000", afterMillis = "1795078800000";
const oldSourceTime = 1794927600000, newSourceTime = 1795008600000;

function replace(raw: string, from: string, to: string) {
  assert.equal(raw.split(from).length, 2, from);
  return raw.replace(from, to);
}
// Test-only bindings let altered fixtures exercise the independent T15 and cross-cut checks.
function bound(after: CompleteCut, before = sample.before): InventoryPagesRereadDocuments {
  return { before, after, comparison: JSON.stringify({ ...JSON.parse(sample.comparison),
    beforeEvidenceSha256: digest(before), afterEvidenceSha256: digest(after) }) };
}
function withPages(cut: CompleteCut, overrides: Partial<Pick<CompleteCut, "page0" | "page1">> = {}): CompleteCut {
  const docs = { ...cut, ...overrides };
  const pages = slots.map((slot, page) => ({ page, sha256: sha256(docs[slot]) }));
  return { ...docs, capture: JSON.stringify({ ...JSON.parse(cut.capture), pages }) };
}
function redate(cut: CompleteCut, capturedAtMillis: string): CompleteCut {
  const metadata = (raw: string) => JSON.stringify({ ...JSON.parse(raw), capturedAtMillis });
  return { ...cut, capture: metadata(cut.capture), control: metadata(cut.control) };
}

type Fields = Record<string, unknown>;
type Product = Fields & { contentId: string; variants: Fields[] };
type Page = { content: Product[] };
function editPages(cut: CompleteCut, edit: (a: Page, b: Page) => void) {
  // Quote known fixture IDs before ordinary JSON edits to avoid the test rounding large numbers.
  const [a, b] = slots.map((slot) => JSON.parse(cut[slot].replace(/("(?:contentId|variantId)": )(\d+)/g, '$1"$2"')) as Page);
  edit(a, b);
  return withPages(cut, { page0: JSON.stringify(a), page1: JSON.stringify(b) });
}
function stock(cut: CompleteCut, contentId: string, quantity: number, modified: number | null) {
  const docs = editPages(cut, (a, b) => {
    const variant = [...a.content, ...b.content].find((row) => row.contentId === contentId)!.variants[0];
    variant.quantity = quantity;
    variant.stockLastModifiedDate = modified;
  });
  const control = JSON.parse(docs.control);
  const row = (control.products as Fields[]).find((row) => row.contentId === contentId)!;
  row.expectedQuantity = quantity;
  row.expectedStockLastModifiedDate = modified;
  return { ...docs, control: JSON.stringify(control) };
}
function flags(result: ReturnType<typeof checkTrendyolInventoryPagesReread>) {
  assert.equal(result.authorizesIntake, false);
  assert.equal(result.catalogCompletenessProven, false);
  assert.equal(result.physicalStockProven, false);
  assert.equal(result.stockFreshnessProven, false);
}
function pass(overrides?: Partial<InventoryPagesRereadDocuments>) {
  const result = check(overrides);
  if (result.status !== "synthetic_pass") assert.fail(JSON.stringify(result));
  flags(result);
  return result;
}
function reject(overrides: Partial<InventoryPagesRereadDocuments>, code: string, status: "blocked" | "invalid_package" = "blocked") {
  const result = check(overrides);
  if (result.status === "synthetic_pass") assert.fail(`unexpected pass: ${code}`);
  assert.equal(result.status, status);
  assert.equal(result.comparison, null);
  assert.equal("evidenceSha256" in result, false);
  flags(result);
  assert.equal(result.issue.code, code);
  return result.issue;
}

function observation(quantity: number, page: number, productIndex: number, stockLastModifiedDate: { millis: string; istanbulDay: string } | null) {
  return { quantity, stockLastModifiedDate, sourceRow: { document: `inventory.v2.page-${page}.json`, page, contentIndex: 0, variantIndex: 0 },
    controlRow: { document: "control.json", productIndex } };
}

test("a new two-page cut finds both exact products after pagination changes and separates the quantity changes", () => {
  const result = pass({ before: Object.freeze({ ...sample.before }), after: Object.freeze({ ...sample.after }) });
  assert.deepEqual(result, pass());
  assert.deepEqual(result.comparison, {
    mode: "later_observation",
    before: { capturedAt: { millis: beforeMillis, istanbulDay: "2026-11-18" }, evidenceSha256: digest(sample.before) },
    after: { capturedAt: { millis: afterMillis, istanbulDay: "2026-11-19" }, evidenceSha256: digest(sample.after) },
    products: [
      { before: observation(0, 0, 1, null), after: observation(0, 1, 0, null),
        pageChanged: true, quantityChanged: false, quantityDelta: 0, stockLastModifiedRelation: "unknown" },
      { before: observation(9, 1, 0, { millis: String(oldSourceTime), istanbulDay: "2026-11-17" }),
        after: observation(4, 0, 1, { millis: String(newSourceTime), istanbulDay: "2026-11-18" }),
        pageChanged: true, quantityChanged: true, quantityDelta: -5, stockLastModifiedRelation: "advanced" },
    ],
  });
  assert.equal(result.evidenceSha256, sha256(JSON.stringify([result.rules, sample.comparison, digest(sample.before), digest(sample.after)])));
});

test("byte-identical replay is distinct from same-time edits or a later repagination without a quantity change", () => {
  const replay = pass(bound(sample.before));
  assert.equal(replay.comparison.mode, "replay");
  for (const row of replay.comparison.products) {
    assert.deepEqual(row.before, row.after);
    assert.equal(row.pageChanged, false);
    assert.equal(row.quantityDelta, 0);
    assert.equal(row.quantityChanged, false);
  }
  const repaged = editPages(sample.before, (a, b) => {
    [a.content, b.content] = [b.content, a.content];
    for (const product of [...a.content, ...b.content]) {
      product.variants[0].stockCode = "STILL-SHARED";
      product.variants[0].salePrice = 701.5;
    }
  });
  assert.equal(reject(bound(repaged), "reread_not_later").field, "capturedAtMillis");
  reject(bound(redate(sample.before, "1794992399999")), "reread_not_later");
  const later = pass(bound(redate(repaged, "1794992400001")));
  assert.equal(later.comparison.mode, "later_observation");
  assert.equal(later.comparison.before.capturedAt.istanbulDay, later.comparison.after.capturedAt.istanbulDay);
  assert.deepEqual(later.comparison.products.map((row) => [row.pageChanged, row.quantityChanged, row.quantityDelta]), [[true, false, 0], [true, false, 0]]);
  assert.equal(later.comparison.products[1].stockLastModifiedRelation, "unchanged");
});

test("a reported date can advance without a quantity change; a quantity can change without a page change", () => {
  const same = pass(bound(stock(sample.after, secondId, 9, newSourceTime))).comparison.products[1];
  assert.equal(same.quantityChanged, false);
  assert.equal(same.stockLastModifiedRelation, "advanced");
  const pinnedPlace = editPages(sample.after, (a, b) => { [a.content, b.content] = [b.content, a.content]; });
  const different = pass(bound(pinnedPlace)).comparison.products[1];
  assert.equal(different.pageChanged, false);
  assert.equal(different.quantityDelta, -5);
  assert.equal(different.quantityChanged, true);
});

test("equal combined quantities cannot hide two changed observations or launder an unverified swap", () => {
  const after = stock(stock(sample.after, firstId, 3, null), secondId, 6, newSourceTime);
  assert.deepEqual(pass(bound(after)).comparison.products.map((row) => [row.before.quantity, row.after.quantity, row.quantityDelta]), [[0, 3, 3], [9, 6, -3]]);
  const swapped = editPages(sample.after, (a, b) => {
    const left = a.content[0].variants[0], right = b.content[0].variants[0];
    [left.quantity, right.quantity] = [right.quantity, left.quantity];
  });
  const issue = reject(bound(swapped), "cut_not_verified");
  assert.equal(issue.cut, "after");
  assert.equal(issue.sourceIssue?.code, "stock_quantity_mismatch");
});

test("separately valid cuts are not comparable if seller, product, model, variant or barcode changes", () => {
  for (const [field, from, to] of [
    ["sellerId", "9007199254741011", "9007199254741012"], ["contentId", secondId, "9007199254741042"],
    ["productMainId", '"00043"', '"43"'], ["variantId", "9223372036854775807", "9223372036854775805"],
    ["barcode", '"0004310000018"', '"4310000018"'],
  ]) {
    const docs = Object.fromEntries(keys.map((key) => [key, sample.after[key].replaceAll(from, to)])) as CompleteCut;
    const after = withPages(docs);
    assert.equal(checkTrendyolInventoryPages(after).status, "synthetic_pass");
    const issue = reject(bound(after), "reread_scope_mismatch");
    assert.equal(issue.cut, "after");
    assert.equal(issue.field, field);
  }
});

test("keeping the same barcode set while crossing its parent bindings still blocks the comparison", () => {
  const a = "0004210000017", b = "0004310000018";
  const docs = Object.fromEntries(keys.map((key) => [key, sample.after[key].replaceAll(a, "untied-test-code").replaceAll(b, a).replaceAll("untied-test-code", b)])) as CompleteCut;
  const after = withPages(docs);
  assert.equal(checkTrendyolInventoryPages(after).status, "synthetic_pass");
  const issue = reject(bound(after), "reread_scope_mismatch");
  assert.equal(issue.field, "barcode");
  assert.deepEqual(issue.sourceRow, observation(0, 1, 0, null).sourceRow);
});

test("missing pages or rows and duplicate pages or products invalidate the entire cut", () => {
  for (const cut of cuts) {
    for (const page of slots) {
      const issue = reject({ [cut]: { ...sample[cut], [page]: undefined } }, "cut_not_verified");
      assert.equal(issue.cut, cut);
      assert.deepEqual(issue.sourceIssue, { document: page, code: "missing_page", field: undefined });
    }
  }
  const empty = editPages(sample.after, (_a, b) => { b.content = []; });
  assert.equal(reject(bound(empty), "cut_not_verified").sourceIssue?.code, "page_length_mismatch");
  const control = JSON.parse(sample.after.control);
  control.products.pop();
  const incomplete = { ...sample.after, control: JSON.stringify(control) };
  assert.equal(reject(bound(incomplete), "cut_not_verified").sourceIssue?.code, "expected_two_products");
  const duplicate = reject(bound(withPages(sample.after, { page1: sample.after.page0 })), "cut_not_verified");
  assert.equal(duplicate.sourceIssue?.code, "duplicate_page");
  const copiedProduct = editPages(sample.after, (a, b) => { b.content = a.content; });
  const copied = reject(bound(copiedProduct), "cut_not_verified");
  assert.equal(copied.sourceIssue?.code, "duplicate_content_id");
  assert.deepEqual(copied.sourceIssue?.firstSeen, { document: "page0", contentIndex: 0 });
});

test("a later explicit zero is valid against its control; missing or null quantities are never substituted", () => {
  const after = stock(sample.after, secondId, 0, newSourceTime);
  assert.deepEqual(pass(bound(after)).comparison.products.map((row) => [row.after.quantity, row.quantityDelta]), [[0, 0], [0, -9]]);
  for (const change of [(row: Fields) => { delete row.quantity; }, (row: Fields) => { row.quantity = null; }]) {
    const altered = editPages(after, (a) => change(a.content[0].variants[0]));
    const issue = reject(bound(altered), "cut_not_verified");
    assert.equal(issue.cut, "after");
    assert.equal(issue.sourceIssue?.code, "missing_stock_quantity");
  }
});

test("stock timestamp checks follow the product across pages, not the cut timestamp or other row", () => {
  const regressed = reject(bound(stock(sample.after, secondId, 9, oldSourceTime - 1)), "stock_timestamp_regressed");
  assert.equal(regressed.sourceRow?.document, "inventory.v2.page-0.json");
  const conflict = reject(bound(stock(sample.after, secondId, 4, oldSourceTime)), "quantity_changed_at_same_stock_timestamp");
  assert.equal(conflict.field, "quantity");
  assert.equal(conflict.cut, "after");
  const future = reject(bound(stock(sample.after, secondId, 4, Number(afterMillis) + 1)), "cut_not_verified");
  assert.equal(future.sourceIssue?.code, "stock_timestamp_after_capture");
  const nullable = pass(bound(stock(sample.after, secondId, 4, null))).comparison.products[1];
  assert.equal(nullable.after.stockLastModifiedDate, null);
  assert.equal(nullable.stockLastModifiedRelation, "unknown");
  assert.equal(nullable.quantityDelta, -5);
});

test("both raw page pins and both cut pins are required, alongside independent controls", () => {
  for (const cut of cuts) {
    const edited = { ...sample[cut], page0: `${sample[cut].page0} ` };
    const issue = reject({ [cut]: edited }, "cut_not_verified");
    assert.equal(issue.cut, cut);
    assert.equal(issue.sourceIssue?.code, "page_binding_mismatch");
    assert.equal(reject({ [cut]: withPages(edited) }, "cut_digest_mismatch").cut, cut);
  }
  const wrongQuantity = { ...sample.after, control: replace(sample.after.control, '"expectedQuantity": 4', '"expectedQuantity": 5') };
  assert.equal(reject(bound(wrongQuantity), "cut_not_verified").sourceIssue?.code, "stock_quantity_mismatch");
  const wrongDate = { ...sample.after, control: replace(sample.after.control, String(newSourceTime), String(oldSourceTime)) };
  assert.equal(reject(bound(wrongDate), "cut_not_verified").sourceIssue?.code, "stock_timestamp_mismatch");
  reject({ comparison: replace(sample.comparison, digest(sample.before), "unpinned") }, "invalid_cut_digest");
  reject({ comparison: replace(sample.comparison, '"synthetic": true', '"synthetic": false') }, "unsupported_scope");
});

test("bad JSON, decoded duplicate keys and oversized comparison descriptors are invalid packages", () => {
  reject({ comparison: "[]" }, "expected_object", "invalid_package");
  reject({ comparison: sample.comparison.slice(0, -8) }, "invalid_json", "invalid_package");
  reject({ comparison: " ".repeat(trendyolInventoryComparisonMaxBytes + 1) }, "file_too_large", "invalid_package");
  reject({ comparison: replace(sample.comparison, '"afterEvidenceSha256":', '"afterEvidenceSha256": null, "aft\\u0065rEvidenceSha256":') },
    "duplicate_json_key", "invalid_package");
  const invalid = withPages(sample.after, { page0: replace(sample.after.page0, '"quantity": 4', '"quantity": 0, "\\u0071uantity": 4') });
  assert.equal(reject(bound(invalid), "cut_not_verified", "invalid_package").sourceIssue?.code, "duplicate_json_key");
});

test("the CLI is read-only and redacted, preserves the first package, and distinguishes absence from malformed evidence", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "meridian-paged-stock-reread-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const entries: [string, string][] = [[join(dir, trendyolInventoryComparisonFile), sample.comparison]];
  for (const cut of cuts) {
    await mkdir(join(dir, cut));
    for (const key of keys) entries.push([join(dir, cut, trendyolInventoryPagesFiles[key]), sample[cut][key]]);
  }
  await Promise.all(entries.map(([path, text]) => writeFile(path, text)));
  const run = (...args: string[]) => spawnSync(process.execPath, ["--import", "tsx", "scripts/trendyol-inventory-pages-reread-check.ts", ...args], { encoding: "utf8", timeout: 12_000 });
  const valid = run(dir);
  assert.equal(valid.status, 0, valid.stderr);
  assert.equal(valid.stderr, "");
  assert.deepEqual(JSON.parse(valid.stdout), pass());
  assert.equal(run().stdout, valid.stdout);
  assert.equal(run(dir).stdout, valid.stdout);
  const privateFields = /900719925474|922337203685477|0004210000017|0004310000018|"0004[23]"|000915|619\.99|729\.99|synthetic-T1[56]-cursor|meridian-paged-stock-reread-/;
  assert.doesNotMatch(valid.stdout, privateFields);
  for (const [path, text] of entries) assert.equal(await readFile(path, "utf8"), text);

  const page = join(dir, "after", trendyolInventoryPagesFiles.page1);
  await unlink(page);
  const blocked = run(dir);
  assert.equal(blocked.status, 1);
  const failure = JSON.parse(blocked.stdout);
  assert.equal(failure.comparison, null);
  assert.equal(failure.issue.cut, "after");
  assert.deepEqual(failure.issue.sourceIssue, { document: "page1", code: "missing_page" });
  assert.doesNotMatch(blocked.stdout, privateFields);
  for (const key of keys) assert.equal(await readFile(join(dir, "before", trendyolInventoryPagesFiles[key]), "utf8"), sample.before[key]);

  await writeFile(page, Buffer.from([0xc3, 0x28]));
  const invalid = run(dir);
  assert.equal(invalid.status, 2);
  assert.deepEqual(JSON.parse(invalid.stdout).issue, { document: "page1", code: "unavailable_or_invalid_file", cut: "after" });
  assert.doesNotMatch(invalid.stdout, privateFields);
  await unlink(page);
  await symlink(join(dir, "before", trendyolInventoryPagesFiles.page1), page);
  assert.equal(run(dir).status, 2);
  await rm(join(dir, "after"), { recursive: true });
  await symlink(join(dir, "before"), join(dir, "after"), "dir");
  const alias = run(dir);
  assert.equal(alias.status, 2);
  assert.equal(JSON.parse(alias.stdout).issue.code, "unavailable_or_invalid_directory");
  assert.equal(run("https://example.invalid/").status, 2);
});
