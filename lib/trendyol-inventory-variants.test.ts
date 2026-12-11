import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, symlink, unlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { trendyolInventoryFiles, trendyolInventoryLimits, type InventoryDocument, type InventoryDocuments } from "./source-intake/trendyol-inventory-packet";
import { checkTrendyolInventoryVariants } from "./source-intake/trendyol-inventory-variants";

const documents = ["capture", "page", "control"] as const;
const sample = Object.fromEntries(documents.map((document) => [document,
  readFileSync(new URL(`../fixtures/finance/trendyol-inventory-variants/${trendyolInventoryFiles[document]}`, import.meta.url), "utf8"),
])) as InventoryDocuments;
const sha256 = (raw: string) => createHash("sha256").update(raw, "utf8").digest("hex");
const check = (overrides: Partial<InventoryDocuments> = {}) => checkTrendyolInventoryVariants({ ...sample, ...overrides });
const variantId = "9223372036854775806", secondId = "9223372036854775807";

function replace(raw: string, from: string, to: string) {
  assert.equal(raw.split(from).length, 2, from);
  return raw.replace(from, to);
}

// Rebind deliberate test changes to exercise the independent row controls, not only the byte pin.
function withPage(page: string) {
  return { page, capture: JSON.stringify({ ...JSON.parse(sample.capture), pageSha256: sha256(page) }) };
}

function changeRows(document: InventoryDocument, change: (rows: Record<string, unknown>[]) => void): Partial<InventoryDocuments> {
  // Only the fixed test fixture is rewritten here. Keep even its large numeric IDs exact during mutations.
  const body = JSON.parse(sample[document].replace(/("(?:contentId|variantId)": )(\d+)/g, '$1"$2"'));
  change(document === "page" ? body.content[0].variants : body.variants);
  const raw = JSON.stringify(body);
  return document === "page" ? withPage(raw) : { [document]: raw };
}

function flags(result: ReturnType<typeof checkTrendyolInventoryVariants>) {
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
  assert.equal(result.read, null); // Even a verified first row is not a partial receipt.
  assert.equal("evidenceSha256" in result, false);
  flags(result);
  assert.equal(result.issue.code, code);
  return result.issue;
}

const source = (variantIndex: number) => ({ document: "inventory.v2.json", contentIndex: 0, variantIndex });
const control = (variantIndex: number) => ({ document: "control.json", variantIndex });
const knownStockDate = { millis: "1794927600000", istanbulDay: "2026-11-17" };

test("one product read proves two exact variants with separate controls, zero and nullable source dates", () => {
  const result = pass(Object.freeze({ ...sample }));
  assert.deepEqual(result, pass());
  assert.deepEqual(result.read, {
    capturedAt: { millis: "1794985200000", istanbulDay: "2026-11-18" },
    variants: [
      { quantity: 0, stockLastModifiedDate: null, sourceRow: source(0), controlRow: control(1) },
      { quantity: 12, stockLastModifiedDate: knownStockDate, sourceRow: source(1), controlRow: control(0) },
    ],
  });
  assert.equal(result.evidenceSha256, sha256(JSON.stringify([result.rules, sample.capture, sample.page, sample.control])));
});

test("matches by ID and barcode, never array order, duplicate SKU, price or token", () => {
  const reversed = changeRows("page", (rows) => { rows.reverse(); });
  const capture = JSON.parse(reversed.capture!);
  capture.variants.reverse();
  const result = pass({ ...reversed, capture: JSON.stringify(capture) });
  assert.deepEqual(result.read.variants.map((row) => [row.quantity, row.sourceRow.variantIndex, row.controlRow.variantIndex]),
    [[12, 0, 0], [0, 1, 1]]);
  const changedIgnoredFields = replace(replace(sample.page, '"salePrice": 619.99', '"salePrice": null'), '"nextPageToken": "synthetic-T12-cursor",', "");
  assert.deepEqual(pass(withPage(changedIgnoredFields)).read, pass().read);
  assert.notEqual(pass(withPage(changedIgnoredFields)).evidenceSha256, pass().evidenceSha256);
});

test("quantity swaps with the same total are rejected by each variant's own control", () => {
  const swapped = changeRows("page", (rows) => { [rows[0].quantity, rows[1].quantity] = [rows[1].quantity, rows[0].quantity]; });
  assert.deepEqual(reject(swapped, "stock_quantity_mismatch"), { document: "page", contentIndex: 0, variantIndex: 0,
    code: "stock_quantity_mismatch", field: "quantity" });
  const wrongSecond = withPage(replace(sample.page, '"quantity": 12', '"quantity": 11'));
  assert.equal(reject(wrongSecond, "stock_quantity_mismatch").variantIndex, 1);
});

test("the two sets of IDs and barcodes are not enough: their pairing must remain exact", () => {
  for (const document of ["page", "control"] as const) {
    const swapped = changeRows(document, (rows) => { [rows[0].barcode, rows[1].barcode] = [rows[1].barcode, rows[0].barcode]; });
    assert.equal(reject(swapped, "variant_barcode_mismatch").document, document);
  }
  const trimmedZero = replace(sample.page, '"0004210000017"', '"4210000017"');
  assert.equal(reject(withPage(trimmedZero), "variant_barcode_mismatch").variantIndex, 0);
  assert.equal(reject(withPage(replace(sample.page, `"variantId": ${secondId}`, '"variantId": 9223372036854775805')),
    "unexpected_variant_id").variantIndex, 1);
  assert.equal(reject(withPage(replace(sample.page, `"variantId": ${secondId}`, '"variantId": 9223372036854775808')),
    "invalid_int64").field, "variantId");
});

test("unique variant IDs and unique barcodes are required in capture, page and independent control", () => {
  for (const document of documents) {
    for (const [field, code] of [["variantId", "duplicate_variant_id"], ["barcode", "duplicate_barcode"]] as const) {
      const issue = reject(changeRows(document, (rows) => { rows[1][field] = rows[0][field]; }), code);
      assert.equal(issue.document, document);
      assert.equal(issue.variantIndex, 1);
      assert.equal(issue.field, field);
    }
  }
});

test("missing, extra or malformed variants never produce a one-variant result", () => {
  for (const document of documents) {
    for (const change of [(rows: unknown[]) => rows.pop(), (rows: unknown[]) => rows.push({ variantId, barcode: "not-selected" })]) {
      const issue = reject(changeRows(document, change), "expected_two_variants");
      assert.equal(issue.document, document);
      assert.equal(issue.field, "variants");
    }
  }
  assert.equal(reject(withPage(replace(sample.page, '"variants":', '"noVariants":')), "expected_two_variants").contentIndex, 0);
  assert.equal(reject(changeRows("page", (rows: unknown[]) => { rows[1] = null; }), "expected_variant_object").variantIndex, 1);
});

test("one exact TR v2 seller, content, model and local millisecond are required", () => {
  for (const [field, from, to] of [
    ["sellerId", "9007199254741011", "9007199254741012"], ["contentId", "9007199254741040", "9007199254741041"],
    ["productMainId", '"00042"', '"42"'],
  ]) {
    assert.equal(reject({ control: replace(sample.control, from, to) }, "control_scope_mismatch").field, field);
  }
  assert.equal(reject({ control: replace(sample.control, "1794985200000", "1794985200001") }, "control_cut_mismatch").field, "capturedAtMillis");
  for (const [document, from, to] of [["capture", '"synthetic": true', '"synthetic": false'],
    ["capture", '"market": "TR"', '"market": "DE"'], ["control", '"apiVersion": "v2"', '"apiVersion": "v1"']] as const) {
    assert.equal(reject({ [document]: replace(sample[document], from, to) }, "unsupported_scope").document, document);
  }
  assert.equal(reject(withPage(replace(sample.page, '"00042"', '"42"')), "product_mismatch").field, "productMainId");
  assert.equal(reject(withPage(replace(sample.page, "9007199254741040", "9007199254741041")), "product_mismatch").field, "contentId");
  for (const [from, to] of [['"totalElements": 1', '"totalElements": 2'], ['"totalPages": 1', '"totalPages": 2'], ['"size": 1', '"size": 101']]) {
    reject(withPage(replace(sample.page, from, to)), "incomplete_or_unsupported_page");
  }
});

test("explicit zero is not a fallback for missing, null or invalid stock in either document", () => {
  for (const raw of [replace(sample.page, '"quantity": 0,', ""), replace(sample.page, '"quantity": 0', '"quantity": null')]) {
    assert.equal(reject(withPage(raw), "missing_stock_quantity").variantIndex, 0);
  }
  assert.equal(reject({ control: replace(sample.control, '"expectedQuantity": 0', '"expectedQuantity": null') }, "missing_stock_quantity").variantIndex, 1);
  for (const raw of ["-0", "-1", "12.5", "12e0", "1000001", "true", '"00"']) {
    reject(withPage(replace(sample.page, '"quantity": 0', `"quantity": ${raw}`)), "invalid_stock_quantity");
  }
  assert.equal(pass(withPage(replace(sample.page, '"quantity": 0', '"quantity": "0"'))).read.variants[0].quantity, 0);
});

test("timestamps are required per variant, compared to its own control and separate from capture", () => {
  assert.equal(reject(withPage(replace(sample.page, '"stockLastModifiedDate": null', '"unreportedDate": null')),
    "missing_stock_timestamp").variantIndex, 0);
  assert.equal(reject({ control: replace(sample.control, '"expectedStockLastModifiedDate": null', '"unknownDate": null') },
    "missing_stock_timestamp").document, "control");
  assert.equal(reject(withPage(replace(sample.page, "1794927600000", "1794927600001")), "stock_timestamp_mismatch").variantIndex, 1);
  assert.equal(reject(withPage(replace(sample.page, "1794927600000", "null")), "stock_timestamp_mismatch").variantIndex, 1);
  assert.equal(reject(withPage(replace(sample.page, "1794927600000", "1794985200001")), "stock_timestamp_after_capture").variantIndex, 1);
});

test("capture must bind the exact page; malformed JSON, decoded duplicate keys and oversized text fail closed", () => {
  reject({ page: `${sample.page} ` }, "page_binding_mismatch");
  reject({ capture: replace(sample.capture, sha256(sample.page), "arbitrary") }, "invalid_page_binding");
  reject({ control: "[]" }, "expected_object", "invalid_package");
  reject({ capture: sample.capture.slice(0, -5) }, "invalid_json", "invalid_package");
  reject({ page: replace(sample.page, '"quantity": 0', '"quantity": 9, "\\u0071uantity": 0') }, "duplicate_json_key", "invalid_package");
  for (const document of documents) {
    assert.equal(reject({ [document]: " ".repeat(trendyolInventoryLimits[document] + 1) }, "file_too_large", "invalid_package").document, document);
  }
});

test("the offline CLI is deterministic, redacted, read-only and does not report a partial read", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "meridian-inventory-variants-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const packet = join(dir, "packet");
  await mkdir(packet);
  for (const key of documents) await writeFile(join(packet, trendyolInventoryFiles[key]), sample[key]);
  const run = (...args: string[]) => spawnSync(process.execPath, ["--import", "tsx", "scripts/trendyol-inventory-variants-check.ts", ...args], { encoding: "utf8", timeout: 12_000 });
  const valid = run(packet);
  assert.equal(valid.status, 0, valid.stderr);
  assert.equal(valid.stderr, "");
  assert.deepEqual(JSON.parse(valid.stdout), pass());
  assert.equal(run().stdout, valid.stdout);
  const privateFields = /900719925474|922337203685477|"00042"|000421000001[78]|619\.99|629\.99|689\.99|synthetic-T12-cursor|000740|meridian-inventory-variants-/;
  assert.doesNotMatch(valid.stdout, privateFields);
  for (const key of documents) assert.equal(await readFile(join(packet, trendyolInventoryFiles[key]), "utf8"), sample[key]);

  const swapped = changeRows("page", (rows) => { [rows[0].quantity, rows[1].quantity] = [rows[1].quantity, rows[0].quantity]; });
  const page = join(packet, trendyolInventoryFiles.page);
  await writeFile(page, swapped.page!);
  await writeFile(join(packet, trendyolInventoryFiles.capture), swapped.capture!);
  const blocked = run(packet);
  assert.equal(blocked.status, 1, blocked.stderr);
  assert.equal(JSON.parse(blocked.stdout).read, null);
  assert.equal(JSON.parse(blocked.stdout).issue.code, "stock_quantity_mismatch");
  assert.doesNotMatch(blocked.stdout, privateFields);

  await writeFile(page, Buffer.from([0xc3, 0x28]));
  const invalid = run(packet);
  assert.equal(invalid.status, 2, invalid.stderr);
  assert.equal(JSON.parse(invalid.stdout).issue.document, "page");
  assert.equal(JSON.parse(invalid.stdout).read, null);
  assert.doesNotMatch(invalid.stdout, privateFields);
  await unlink(page);
  assert.equal(run(packet).status, 2);
  await symlink(join(packet, trendyolInventoryFiles.control), page);
  assert.equal(run(packet).status, 2);
  const linkedPacket = join(dir, "alias");
  await symlink(packet, linkedPacket, "dir");
  const linked = run(`${linkedPacket}/`);
  assert.equal(linked.status, 2);
  assert.equal(JSON.parse(linked.stdout).issue.code, "unavailable_or_invalid_directory");
  assert.equal(run("https://example.invalid/").status, 2);
  assert.equal(run("--help").status, 0);
});
