import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, symlink, unlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { trendyolInventoryFiles, trendyolInventoryLimits, type InventoryDocuments } from "./source-intake/trendyol-inventory-packet";
import { checkTrendyolInventoryProducts } from "./source-intake/trendyol-inventory-products";

const keys = ["capture", "page", "control"] as const;
const sample = Object.fromEntries(keys.map((key) => [key,
  readFileSync(new URL(`../fixtures/finance/trendyol-inventory-products/${trendyolInventoryFiles[key]}`, import.meta.url), "utf8"),
])) as InventoryDocuments;
const sha256 = (raw: string) => createHash("sha256").update(raw, "utf8").digest("hex");
const check = (overrides: Partial<InventoryDocuments> = {}) => checkTrendyolInventoryProducts({ ...sample, ...overrides });

function replace(raw: string, from: string, to: string) {
  assert.equal(raw.split(from).length, 2, from);
  return raw.replace(from, to);
}

// The CLI never changes a pin. Rebind test pages to reach the independent row rules deliberately.
function withPage(page: string, capture = sample.capture): Pick<InventoryDocuments, "page" | "capture"> {
  return { page, capture: JSON.stringify({ ...JSON.parse(capture), pageSha256: sha256(page) }) };
}

type Fields = Record<string, unknown>;
type Product = Fields & { variants: Fields[] };
function pageEdit(edit: (rows: Product[]) => void) {
  // Preserve the raw fixture's large numeric IDs when creating variants of the input.
  const page = JSON.parse(sample.page.replace(/("(?:contentId|variantId)": )(\d+)/g, '$1"$2"'));
  edit(page.content);
  return withPage(JSON.stringify(page));
}
function metadataEdit(document: "capture" | "control", edit: (rows: Fields[]) => void): Partial<InventoryDocuments> {
  const body = JSON.parse(sample[document]);
  edit(body.products);
  return { [document]: JSON.stringify(body) };
}
function flags(result: ReturnType<typeof checkTrendyolInventoryProducts>) {
  assert.equal(result.authorizesIntake, false);
  assert.equal(result.catalogCompletenessProven, false);
  assert.equal(result.physicalStockProven, false);
  assert.equal(result.stockFreshnessProven, false);
}
function pass(overrides?: Partial<InventoryDocuments>) {
  const result = check(overrides);
  if (result.status !== "synthetic_pass") assert.fail(JSON.stringify(result));
  flags(result);
  return result;
}
function reject(overrides: Partial<InventoryDocuments>, code: string, status: "blocked" | "invalid_package" = "blocked") {
  const result = check(overrides);
  if (result.status === "synthetic_pass") assert.fail(`unexpected pass: ${code}`);
  assert.equal(result.status, status);
  assert.equal(result.read, null);
  assert.equal("evidenceSha256" in result, false);
  flags(result);
  assert.equal(result.issue.code, code);
  return result.issue;
}

const source = (contentIndex: number) => ({ document: "inventory.v2.json", contentIndex, variantIndex: 0 });
const control = (productIndex: number) => ({ document: "control.json", productIndex });
const knownStockDate = { millis: "1794927600000", istanbulDay: "2026-11-17" };

test("a shared source stock code leaves two independent products, quantities and row references in the receipt", () => {
  const result = pass(Object.freeze({ ...sample }));
  assert.deepEqual(result, pass());
  assert.deepEqual(result.read, {
    capturedAt: { millis: "1794992400000", istanbulDay: "2026-11-18" }, sharesSourceStockCode: true,
    products: [
      { quantity: 0, stockLastModifiedDate: null, sourceRow: source(0), controlRow: control(1) },
      { quantity: 9, stockLastModifiedDate: knownStockDate, sourceRow: source(1), controlRow: control(0) },
    ],
  });
  assert.equal(result.evidenceSha256, sha256(JSON.stringify([result.rules, sample.capture, sample.page, sample.control])));
});

test("product order, price and a shared model label are not selection keys", () => {
  const reversed = pageEdit((rows) => { rows.reverse(); });
  assert.deepEqual(pass(reversed).read.products.map((row) => [row.quantity, row.sourceRow.contentIndex, row.controlRow.productIndex]),
    [[9, 0, 0], [0, 1, 1]]);
  const capture = replace(sample.capture, '"00043"', '"00042"');
  const control = replace(sample.control, '"00043"', '"00042"');
  const page = replace(replace(sample.page, '"00043"', '"00042"'), '"salePrice": 619.99', '"salePrice": null');
  assert.deepEqual(pass({ ...withPage(page, capture), control }).read, pass().read);
});

test("stock codes must be present and equal for this local case but never identify or merge the rows", () => {
  const retagged = withPage(sample.page.replaceAll('"000915"', '"NEW-SAME-CODE"'));
  assert.deepEqual(pass(retagged).read, pass().read);
  const different = pageEdit((rows) => { rows[1].variants[0].stockCode = "915"; });
  assert.deepEqual(reject(different, "shared_stock_code_mismatch"), {
    document: "page", contentIndex: 1, variantIndex: 0, code: "shared_stock_code_mismatch", field: "stockCode",
  });
  const missing = pageEdit((rows) => { delete rows[1].variants[0].stockCode; });
  assert.equal(reject(missing, "invalid_product_code").field, "stockCode");
});

test("a quantity swap keeping the product sum unchanged cannot pass the independent row controls", () => {
  const swapped = pageEdit((rows) => {
    const [first, second] = rows.map((row) => row.variants[0]);
    [first.quantity, second.quantity] = [second.quantity, first.quantity];
    assert.equal(Number(first.quantity) + Number(second.quantity), 9);
  });
  assert.deepEqual(reject(swapped, "stock_quantity_mismatch"), {
    document: "page", contentIndex: 0, variantIndex: 0, code: "stock_quantity_mismatch", field: "quantity",
  });
  assert.equal(reject(withPage(replace(sample.page, '"quantity": 9', '"quantity": 8')), "stock_quantity_mismatch").contentIndex, 1);
});

test("a variant cannot move under another product even when every variant and barcode is still present", () => {
  const swapped = pageEdit((rows) => { [rows[0].variants, rows[1].variants] = [rows[1].variants, rows[0].variants]; });
  const wrongParent = reject(swapped, "variant_parent_mismatch");
  assert.equal(wrongParent.contentIndex, 0);
  assert.equal(wrongParent.variantIndex, 0);
  const badControl = metadataEdit("control", (rows) => { [rows[0].variantId, rows[1].variantId] = [rows[1].variantId, rows[0].variantId]; });
  assert.equal(reject(badControl, "variant_parent_mismatch").productIndex, 0);
  const swappedBarcodes = pageEdit((rows) => {
    const [a, b] = rows.map((row) => row.variants[0]); [a.barcode, b.barcode] = [b.barcode, a.barcode];
  });
  assert.equal(reject(swappedBarcodes, "variant_barcode_mismatch").field, "barcode");
  assert.equal(reject(withPage(replace(sample.page, '"00043"', '"43"')), "product_mismatch").field, "productMainId");
  assert.equal(reject(withPage(replace(sample.page, '"0004310000018"', '"4310000018"')), "variant_barcode_mismatch").contentIndex, 1);
  assert.equal(reject(withPage(replace(sample.page, '"contentId": 9007199254741041', '"contentId": 9007199254741042')),
    "unexpected_content_id").field, "contentId");
  assert.equal(reject(withPage(replace(sample.page, '"variantId": 9223372036854775807', '"variantId": 9223372036854775808')),
    "invalid_int64").field, "variantId");
});

test("each document must cover two distinct content IDs, variant IDs and barcodes", () => {
  for (const [field, code] of [["contentId", "duplicate_content_id"], ["variantId", "duplicate_variant_id"], ["barcode", "duplicate_barcode"]] as const) {
    for (const document of ["capture", "control"] as const) {
      const issue = reject(metadataEdit(document, (rows) => { rows[1][field] = rows[0][field]; }), code);
      assert.equal(issue.document, document);
      assert.equal(issue.productIndex, 1);
      assert.equal(issue.field, field);
    }
    const page = pageEdit((rows) => {
      const [a, b] = field === "contentId" ? rows : rows.map((row) => row.variants[0]);
      b[field] = a[field];
    });
    const issue = reject(page, code);
    assert.equal(issue.document, "page");
    assert.equal(issue.contentIndex, 1);
    assert.equal(issue.variantIndex, field === "contentId" ? undefined : 0);
  }
});

test("a missing or extra product or variant blocks the whole local page", () => {
  const productEdits = [(rows: Fields[]) => { rows.pop(); }, (rows: Fields[]) => { rows.push(rows[0]); }];
  for (const edit of productEdits) {
    reject(pageEdit(edit), "incomplete_or_unsupported_page");
    for (const document of ["capture", "control"] as const) {
      assert.equal(reject(metadataEdit(document, edit), "expected_two_products").document, document);
    }
  }
  for (const edit of productEdits) {
    const issue = reject(pageEdit((rows) => edit(rows[1].variants)), "expected_one_variant");
    assert.equal(issue.contentIndex, 1);
    assert.equal(issue.field, "variants");
  }
  for (const [from, to] of [['"totalElements": 2', '"totalElements": 1'], ['"totalPages": 1', '"totalPages": 2'],
    ['"page": 0', '"page": 1'], ['"size": 2', '"size": 1'], ['"size": 2', '"size": 101']]) {
    reject(withPage(replace(sample.page, from, to)), "incomplete_or_unsupported_page");
  }
  assert.equal(reject(pageEdit((rows: unknown[]) => { rows[1] = null; }), "expected_product_object").contentIndex, 1);
});

test("each product has its own explicit quantity and nullable date; no inferred zero or date", () => {
  for (const page of [replace(sample.page, '"quantity": 0,', ""), replace(sample.page, '"quantity": 0', '"quantity": null')]) {
    assert.equal(reject(withPage(page), "missing_stock_quantity").contentIndex, 0);
  }
  assert.equal(reject(metadataEdit("control", (rows) => { rows[1].expectedQuantity = null; }), "missing_stock_quantity").productIndex, 1);
  for (const raw of ["-1", "9.5", "9e0", "1000001", "false"]) {
    reject(withPage(replace(sample.page, '"quantity": 9', `"quantity": ${raw}`)), "invalid_stock_quantity");
  }
  assert.equal(reject(withPage(replace(sample.page, '"stockLastModifiedDate": null', '"unknownDate": null')), "missing_stock_timestamp").contentIndex, 0);
  assert.equal(reject(withPage(replace(sample.page, "1794927600000", "null")), "stock_timestamp_mismatch").contentIndex, 1);
  assert.equal(reject(withPage(replace(sample.page, "1794927600000", "1794992400001")), "stock_timestamp_after_capture").contentIndex, 1);
});

test("capture and independent control share one exact seller, TR v2 scope and local millisecond", () => {
  assert.equal(reject({ control: replace(sample.control, "9007199254741011", "9007199254741012") }, "control_scope_mismatch").field, "sellerId");
  assert.equal(reject({ control: replace(sample.control, "1794992400000", "1794992400001") }, "control_cut_mismatch").field, "capturedAtMillis");
  for (const [document, from, to] of [["capture", '"synthetic": true', '"synthetic": false'], ["control", '"market": "TR"', '"market": "DE"'],
    ["capture", '"apiVersion": "v2"', '"apiVersion": "v1"']] as const) {
    assert.equal(reject({ [document]: replace(sample[document], from, to) }, "unsupported_scope").document, document);
  }
});

test("the page pin and bounded lossless JSON fail closed before any receipt", () => {
  reject({ page: `${sample.page} ` }, "page_binding_mismatch");
  reject({ capture: replace(sample.capture, sha256(sample.page), "unbound") }, "invalid_page_binding");
  reject({ control: "[]" }, "expected_object", "invalid_package");
  reject({ capture: sample.capture.slice(0, -6) }, "invalid_json", "invalid_package");
  reject({ page: replace(sample.page, '"quantity": 9', '"quantity": 0, "\\u0071uantity": 9') }, "duplicate_json_key", "invalid_package");
  for (const document of keys) {
    assert.equal(reject({ [document]: " ".repeat(trendyolInventoryLimits[document] + 1) }, "file_too_large", "invalid_package").document, document);
  }
});

test("the CLI is local, read-only and redacts identities on success and failure", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "meridian-two-products-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const packet = join(dir, "packet");
  await mkdir(packet);
  for (const key of keys) await writeFile(join(packet, trendyolInventoryFiles[key]), sample[key]);
  const run = (...args: string[]) => spawnSync(process.execPath, ["--import", "tsx", "scripts/trendyol-inventory-products-check.ts", ...args], { encoding: "utf8", timeout: 12_000 });
  const valid = run(packet);
  assert.equal(valid.status, 0, valid.stderr);
  assert.equal(valid.stderr, "");
  assert.deepEqual(JSON.parse(valid.stdout), pass());
  assert.equal(run().stdout, valid.stdout);
  assert.equal(run(packet).stdout, valid.stdout);
  const privateFields = /900719925474|922337203685477|"0004[23]"|0004210000017|0004310000018|000915|619\.99|729\.99|synthetic-T14-cursor|meridian-two-products-/;
  assert.doesNotMatch(valid.stdout, privateFields);
  for (const key of keys) assert.equal(await readFile(join(packet, trendyolInventoryFiles[key]), "utf8"), sample[key]);

  const swapped = pageEdit((rows) => { [rows[0].variants, rows[1].variants] = [rows[1].variants, rows[0].variants]; });
  const page = join(packet, trendyolInventoryFiles.page);
  await writeFile(page, swapped.page);
  await writeFile(join(packet, trendyolInventoryFiles.capture), swapped.capture);
  const blocked = run(packet);
  assert.equal(blocked.status, 1, blocked.stderr);
  assert.equal(JSON.parse(blocked.stdout).read, null);
  assert.equal(JSON.parse(blocked.stdout).issue.code, "variant_parent_mismatch");
  assert.doesNotMatch(blocked.stdout, privateFields);
  assert.equal(await readFile(join(packet, trendyolInventoryFiles.control), "utf8"), sample.control);

  await writeFile(page, Buffer.from([0xc3, 0x28]));
  const invalid = run(packet);
  assert.equal(invalid.status, 2, invalid.stderr);
  assert.equal(JSON.parse(invalid.stdout).read, null);
  assert.doesNotMatch(invalid.stdout, privateFields);
  await unlink(page);
  assert.equal(run(packet).status, 2);
  await symlink(join(packet, trendyolInventoryFiles.control), page);
  assert.equal(run(packet).status, 2);
  const alias = join(dir, "alias");
  await symlink(packet, alias, "dir");
  const linked = run(`${alias}/`);
  assert.equal(linked.status, 2);
  assert.equal(JSON.parse(linked.stdout).issue.code, "unavailable_or_invalid_directory");
  assert.equal(run("https://example.invalid/").status, 2);
});
