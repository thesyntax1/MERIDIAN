import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, symlink, unlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { checkTrendyolInventoryPages, trendyolInventoryPagesFiles, trendyolInventoryPagesLimits, type InventoryPagesDocuments } from "./source-intake/trendyol-inventory-pages";

const keys = ["capture", "page0", "page1", "control"] as const;
const slots = ["page0", "page1"] as const;
const sample = Object.fromEntries(keys.map((key) => [key,
  readFileSync(new URL(`../fixtures/finance/trendyol-inventory-pages/${trendyolInventoryPagesFiles[key]}`, import.meta.url), "utf8"),
])) as Required<InventoryPagesDocuments>;
const sha256 = (raw: string) => createHash("sha256").update(raw, "utf8").digest("hex");
const check = (overrides: Partial<InventoryPagesDocuments> = {}) => checkTrendyolInventoryPages({ ...sample, ...overrides });

function replace(raw: string, from: string, to: string) {
  assert.equal(raw.split(from).length, 2, from);
  return raw.replace(from, to);
}
// Rebind deliberate test changes to reach page and row checks. The CLI never changes a binding.
function bound(pages: Pick<InventoryPagesDocuments, "page0" | "page1">) {
  const docs = { ...sample, ...pages };
  const capture = JSON.parse(sample.capture);
  capture.pages = slots.map((slot, page) => ({ page, sha256: sha256(docs[slot]!) }));
  return { ...docs, capture: JSON.stringify(capture) };
}

type Fields = Record<string, unknown>;
type Product = Fields & { variants: Fields[] };
type Page = { content: Product[]; page: number };
function readFixture(raw: string): Page {
  // Preserve the fixed fixture's large numeric values in test edits.
  return JSON.parse(raw.replace(/("(?:contentId|variantId)": )(\d+)/g, '$1"$2"'));
}
function editPages(edit: (a: Page, b: Page) => void) {
  const [a, b] = slots.map((slot) => readFixture(sample[slot]));
  edit(a, b);
  return bound({ page0: JSON.stringify(a), page1: JSON.stringify(b) });
}
function flags(result: ReturnType<typeof checkTrendyolInventoryPages>) {
  assert.equal(result.authorizesIntake, false);
  assert.equal(result.catalogCompletenessProven, false);
  assert.equal(result.physicalStockProven, false);
  assert.equal(result.stockFreshnessProven, false);
}
function pass(overrides?: Partial<InventoryPagesDocuments>) {
  const result = check(overrides);
  if (result.status !== "synthetic_pass") assert.fail(JSON.stringify(result));
  flags(result);
  return result;
}
function reject(overrides: Partial<InventoryPagesDocuments>, code: string, status: "blocked" | "invalid_package" = "blocked") {
  const result = check(overrides);
  if (result.status === "synthetic_pass") assert.fail(`unexpected pass: ${code}`);
  assert.equal(result.status, status);
  assert.equal(result.read, null);
  assert.equal("evidenceSha256" in result, false);
  flags(result);
  assert.equal(result.issue.code, code);
  return result.issue;
}

const source = (page: number) => ({ document: `inventory.v2.page-${page}.json`, page, contentIndex: 0, variantIndex: 0 });
const control = (productIndex: number) => ({ document: "control.json", productIndex });

test("two byte-bound pages produce separate product observations and precise source and control locations", () => {
  const result = pass(Object.freeze({ ...sample }));
  assert.deepEqual(result, pass());
  assert.deepEqual(result.read, {
    capturedAt: { millis: "1794992400000", istanbulDay: "2026-11-18" }, sharesSourceStockCode: true,
    pages: slots.map((slot, page) => ({ document: trendyolInventoryPagesFiles[slot], page, productCount: 1 })),
    products: [
      { quantity: 0, stockLastModifiedDate: null, sourceRow: source(0), controlRow: control(1) },
      { quantity: 9, stockLastModifiedDate: { millis: "1794927600000", istanbulDay: "2026-11-17" }, sourceRow: source(1), controlRow: control(0) },
    ],
  });
  assert.equal(result.evidenceSha256, sha256(JSON.stringify([result.rules, ...keys.map((key) => sample[key])])));
});

test("different page placement is allowed when each row still matches its own identities and controls", () => {
  const reordered = editPages((a, b) => { [a.content, b.content] = [b.content, a.content]; });
  assert.deepEqual(pass(reordered).read.products.map((row) => [row.quantity, row.sourceRow.page, row.controlRow.productIndex]),
    [[9, 0, 0], [0, 1, 1]]);
  const withoutToken = bound({ page0: replace(sample.page0, '"nextPageToken": "synthetic-T15-cursor-0",', "") });
  assert.deepEqual(pass(withoutToken).read, pass().read);
  assert.notEqual(pass(withoutToken).evidenceSha256, pass().evidenceSha256);
});

test("missing pages and empty or extra content cannot produce a partial result", () => {
  for (const document of slots) {
    assert.equal(reject({ [document]: undefined }, "missing_page").document, document);
  }
  for (const edit of [(page: Page) => { page.content.pop(); }, (page: Page) => { page.content.push(page.content[0]); }]) {
    const issue = reject(editPages((_a, b) => edit(b)), "page_length_mismatch");
    assert.equal(issue.document, "page1");
    assert.equal(issue.field, "content");
  }
});

test("two copies of one logical page fail even with matching raw-byte bindings", () => {
  const repeated = reject(bound({ page1: sample.page0 }), "duplicate_page");
  assert.deepEqual(repeated, { document: "page1", code: "duplicate_page", field: "page", firstSeen: { document: "page0" } });
  assert.equal(reject(bound({ page1: replace(sample.page1, '"page": 1', '"page": 0') }), "duplicate_page").document, "page1");
  assert.equal(reject(bound({ page0: sample.page1, page1: sample.page0 }), "wrong_page_number").document, "page0");
});

test("the same product, variant or barcode cannot recur on the other logical page", () => {
  const copied = reject(editPages((a, b) => { b.content = a.content; }), "duplicate_content_id");
  assert.deepEqual(copied, { document: "page1", contentIndex: 0, code: "duplicate_content_id", field: "contentId",
    firstSeen: { document: "page0", contentIndex: 0 } });
  for (const [field, code] of [["variantId", "duplicate_variant_id"], ["barcode", "duplicate_barcode"]] as const) {
    const issue = reject(editPages((a, b) => { b.content[0].variants[0][field] = a.content[0].variants[0][field]; }), code);
    assert.equal(issue.document, "page1");
    assert.equal(issue.variantIndex, 0);
    assert.deepEqual(issue.firstSeen, { document: "page0", contentIndex: 0, variantIndex: 0 });
  }
});

test("both page slots must declare the same narrow two-product, one-product-per-page shape", () => {
  for (const document of slots) {
    for (const [field, oldValue, newValue, code] of [
      ["totalPages", 2, 3, "unsupported_page_totals"], ["totalElements", 2, 1, "unsupported_page_totals"],
      ["size", 1, 2, "page_size_mismatch"],
    ] as const) {
      const issue = reject(bound({ [document]: replace(sample[document], `"${field}": ${oldValue}`, `"${field}": ${newValue}`) }), code);
      assert.equal(issue.document, document);
      assert.equal(issue.field, field);
    }
  }
  assert.equal(reject(editPages((_a, b) => { b.content[0].variants = []; }), "expected_one_variant").document, "page1");
});

test("page partitioning cannot conceal a stock-quantity swap or a wrong parent product", () => {
  const swapped = editPages((a, b) => {
    const left = a.content[0].variants[0], right = b.content[0].variants[0];
    [left.quantity, right.quantity] = [right.quantity, left.quantity];
    assert.equal(Number(left.quantity) + Number(right.quantity), 9);
  });
  assert.equal(reject(swapped, "stock_quantity_mismatch").document, "page0");
  assert.equal(reject(editPages((a, b) => { [a.content[0].variants, b.content[0].variants] = [b.content[0].variants, a.content[0].variants]; }),
    "variant_parent_mismatch").document, "page0");
});

test("each row keeps its own explicit quantity and source timestamp under one independent local control cut", () => {
  assert.equal(reject({ control: replace(sample.control, "9007199254741011", "9007199254741012") }, "control_scope_mismatch").field, "sellerId");
  assert.equal(reject({ control: replace(sample.control, "1794992400000", "1794992400001") }, "control_cut_mismatch").field, "capturedAtMillis");
  assert.equal(reject({ capture: replace(sample.capture, '"synthetic": true', '"synthetic": false') }, "unsupported_scope").document, "capture");
  assert.equal(reject(bound({ page0: replace(sample.page0, '"quantity": 0', '"quantity": null') }), "missing_stock_quantity").document, "page0");
  assert.equal(reject(bound({ page1: replace(sample.page1, "1794927600000", "null") }), "stock_timestamp_mismatch").document, "page1");
  assert.equal(reject(bound({ page1: replace(sample.page1, "1794927600000", "1794992400001") }), "stock_timestamp_after_capture").document, "page1");
});

test("the two pages must share a nonempty source stock code, never used to merge the products", () => {
  const issue = reject(bound({ page1: replace(sample.page1, '"000915"', '"915"') }), "shared_stock_code_mismatch");
  assert.equal(issue.document, "page1");
  assert.equal(issue.field, "stockCode");
  assert.equal(reject(bound({ page1: replace(sample.page1, '"000915"', '""') }), "invalid_product_code").document, "page1");
});

test("the ordered page manifest must bind both fixed files independently", () => {
  for (const document of slots) {
    assert.equal(reject({ [document]: `${sample[document]} ` }, "page_binding_mismatch").document, document);
  }
  const capture = JSON.parse(sample.capture);
  for (const pages of [[], [capture.pages[0]], [...capture.pages].reverse(), [capture.pages[0], capture.pages[0]],
    [capture.pages[0], { page: 1, sha256: "not-a-digest" }]]) {
    assert.equal(reject({ capture: JSON.stringify({ ...capture, pages }) }, "invalid_page_manifest").document, "capture");
  }
});

test("unexpected JSON shapes, escaped duplicate keys and oversized packets fail closed", () => {
  reject({ control: "[]" }, "expected_object", "invalid_package");
  reject({ page0: sample.page0.slice(0, -6) }, "invalid_json", "invalid_package");
  assert.equal(reject({ page1: replace(sample.page1, '"quantity": 9', '"quantity": 0, "\\u0071uantity": 9') },
    "duplicate_json_key", "invalid_package").document, "page1");
  for (const document of keys) {
    assert.equal(reject({ [document]: " ".repeat(trendyolInventoryPagesLimits[document] + 1) }, "file_too_large", "invalid_package").document, document);
  }
});

test("the CLI reads fixed local files only, redacts the evidence and distinguishes an absent page from an invalid file", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "meridian-stocks-two-pages-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const packet = join(dir, "packet");
  await mkdir(packet);
  for (const key of keys) await writeFile(join(packet, trendyolInventoryPagesFiles[key]), sample[key]);
  const run = (...args: string[]) => spawnSync(process.execPath, ["--import", "tsx", "scripts/trendyol-inventory-pages-check.ts", ...args], { encoding: "utf8", timeout: 12_000 });
  const valid = run(packet);
  assert.equal(valid.status, 0, valid.stderr);
  assert.equal(valid.stderr, "");
  assert.deepEqual(JSON.parse(valid.stdout), pass());
  assert.equal(run().stdout, valid.stdout);
  assert.equal(run(packet).stdout, valid.stdout);
  const privateFields = /900719925474|922337203685477|0004210000017|0004310000018|"0004[23]"|000915|619\.99|729\.99|synthetic-T15-cursor|meridian-stocks-two-pages-/;
  assert.doesNotMatch(valid.stdout, privateFields);
  for (const key of keys) assert.equal(await readFile(join(packet, trendyolInventoryPagesFiles[key]), "utf8"), sample[key]);

  const page = join(packet, trendyolInventoryPagesFiles.page1);
  await unlink(page);
  const missing = run(packet);
  assert.equal(missing.status, 1, missing.stderr);
  assert.deepEqual(JSON.parse(missing.stdout).issue, { document: "page1", code: "missing_page" });
  assert.equal(JSON.parse(missing.stdout).read, null);
  assert.equal(await readFile(join(packet, trendyolInventoryPagesFiles.page0), "utf8"), sample.page0);
  assert.doesNotMatch(missing.stdout, privateFields);

  await writeFile(page, Buffer.from([0xc3, 0x28]));
  const invalid = run(packet);
  assert.equal(invalid.status, 2);
  assert.equal(JSON.parse(invalid.stdout).issue.document, "page1");
  assert.equal(JSON.parse(invalid.stdout).read, null);
  assert.doesNotMatch(invalid.stdout, privateFields);
  await unlink(page);
  await symlink(join(packet, trendyolInventoryPagesFiles.page0), page);
  assert.equal(run(packet).status, 2);
  const alias = join(dir, "alias");
  await symlink(packet, alias, "dir");
  const linked = run(`${alias}/`);
  assert.equal(linked.status, 2);
  assert.equal(JSON.parse(linked.stdout).issue.code, "unavailable_or_invalid_directory");
  assert.equal(run("https://example.invalid/").status, 2);
});
