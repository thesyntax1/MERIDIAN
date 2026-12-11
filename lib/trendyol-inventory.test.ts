import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { mkdtemp, readFile, rm, symlink, unlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { checkTrendyolInventory, trendyolInventoryFiles, trendyolInventoryLimits, type InventoryDocuments } from "./source-intake/trendyol-inventory";

const fixture = (file: string) => readFileSync(new URL(`../fixtures/finance/trendyol-inventory/${file}`, import.meta.url), "utf8");
const sample = { capture: fixture(trendyolInventoryFiles.capture), page: fixture(trendyolInventoryFiles.page), control: fixture(trendyolInventoryFiles.control) };
const check = (overrides: Partial<InventoryDocuments> = {}) => checkTrendyolInventory({ ...sample, ...overrides });
const edit = (document: keyof InventoryDocuments, from: string, to: string): Partial<InventoryDocuments> => {
  assert.ok(sample[document].includes(from), from);
  return { [document]: sample[document].replace(from, to) };
};
const page = (from: string, to: string) => edit("page", from, to);

function pass(overrides?: Partial<InventoryDocuments>) {
  const result = check(overrides);
  if (result.status !== "synthetic_pass") assert.fail(JSON.stringify(result));
  return result;
}

function reject(overrides: Partial<InventoryDocuments>, code: string, status: "blocked" | "invalid_package" = "blocked") {
  const result = check(overrides);
  if (result.status === "synthetic_pass") assert.fail(`unexpected pass: ${code}`);
  assert.equal(result.status, status);
  assert.equal(result.authorizesIntake, false);
  assert.equal(result.catalogCompletenessProven, false);
  assert.equal(result.observation, null);
  assert.equal(result.issue.code, code);
  return result.issue;
}

test("approved v2 observation retains exact chosen IDs, string codes, known zero and separate Istanbul dates", () => {
  const result = pass();
  assert.equal(result.authorizesIntake, false);
  assert.equal(result.catalogCompletenessProven, false);
  assert.deepEqual(result.observation, {
    origin: { document: "inventory.v2.json", contentIndex: 0, variantIndex: 0 },
    contentId: "9007199254741040", productMainId: "00042", variantId: "9007199254741060", barcode: "0010203040506", stockCode: "000740",
    quantity: 0, capturedAt: { millis: "1794949200000", istanbulDay: "2026-11-18" },
    stockLastModifiedDate: { millis: "1794862800000", istanbulDay: "2026-11-17" },
  });
  assert.deepEqual(check(), result);
});

test("a nonzero stock must independently match, and price values are not stock or money proof", () => {
  assert.equal(pass({ ...page('"quantity": 0', '"quantity": 7'), ...edit("control", '"expectedQuantity": 0', '"expectedQuantity": 7') }).observation.quantity, 7);
  reject(page('"quantity": 0', '"quantity": 7'), "stock_quantity_mismatch");
  assert.deepEqual(pass(page('"salePrice": 699.99', '"salePrice": null')).observation, pass().observation);
});

test("missing or null stock is not a confirmed zero, including in the independent control", () => {
  const missing = reject(page('"quantity": 0,', ""), "missing_stock_quantity");
  assert.deepEqual(missing, { code: "missing_stock_quantity", document: "page", contentIndex: 0, variantIndex: 0, field: "quantity" });
  reject(page('"quantity": 0', '"quantity": null'), "missing_stock_quantity");
  assert.equal(reject(edit("control", '"expectedQuantity": 0,', ""), "missing_stock_quantity").document, "control");
  assert.equal(pass(page('"quantity": 0', '"quantity": "0"')).observation.quantity, 0);
});

test("negative, fractional, exponent and out-of-local-range readings are not stock counts", () => {
  for (const value of ["-1", "-0", "0.1", "1e1", "1000001", "false", '""', '"00"']) {
    reject(page('"quantity": 0', `"quantity": ${value}`), "invalid_stock_quantity");
  }
});

test("merchant scope and exact selected content, model, variant and barcode must agree", () => {
  assert.equal(reject(edit("control", "9007199254741011", "9007199254741012"), "control_scope_mismatch").field, "sellerId");
  reject(edit("capture", '"TR"', '"DE"'), "unsupported_scope");
  reject(edit("capture", '"v2"', '"v1"'), "unsupported_scope");
  reject(page("9007199254741040", "9007199254741041"), "product_mismatch");
  reject(page('"00042"', '"42"'), "product_mismatch");
  reject(page("9007199254741060", "9007199254741061"), "variant_mismatch");
  reject(page('"0010203040506"', '"10203040506"'), "variant_mismatch");
  reject(page('"0010203040506"', '10203040506'), "invalid_product_code");
  reject(page("9007199254741060", "9223372036854775808"), "invalid_int64");
  assert.equal(pass(page('"stockCode": "000740",', "")).observation.stockCode, null);
});

test("a continuation token is not followed or taken as catalog coverage; multi-page and ambiguous slices fail", () => {
  const withoutCursor = pass(page('"nextPageToken": "synthetic-T04-cursor",', ""));
  assert.equal(withoutCursor.catalogCompletenessProven, false);
  assert.deepEqual(withoutCursor.observation, pass().observation);
  for (const [from, to] of [['"totalPages": 1', '"totalPages": 2'], ['"page": 0', '"page": 1'], ['"totalElements": 1', '"totalElements": 2'], ['"size": 1', '"size": 101']]) {
    reject(page(from, to), "incomplete_or_unsupported_page");
  }
  reject(page('"variants": [', '"variants": [{},'), "missing_or_multiple_variants");
  reject(page('"variants": [', '"noVariants": ['), "missing_or_multiple_variants");
});

test("capture and control cuts must match exactly, not just have the same calendar day", () => {
  reject(edit("control", "1794949200000", "1794949200001"), "control_cut_mismatch");
  reject(edit("capture", "1794949200000", "1794949200"), "invalid_millis");
  assert.equal(pass({ ...edit("capture", "1794949200000", "1794949199999"), ...edit("control", "1794949200000", "1794949199999") }).observation.capturedAt.istanbulDay, "2026-11-17");
});

test("nullable last modification is explicit and never replaced by the capture time", () => {
  const result = pass({ ...page('"stockLastModifiedDate": 1794862800000', '"stockLastModifiedDate": null'),
    ...edit("control", '"expectedStockLastModifiedDate": "1794862800000"', '"expectedStockLastModifiedDate": null') });
  assert.equal(result.observation.stockLastModifiedDate, null);
  assert.equal(result.observation.quantity, 0);
  reject(page('"stockLastModifiedDate": 1794862800000', '"stockLastModifiedDate": null'), "stock_timestamp_mismatch");
  reject(page('"stockLastModifiedDate"', '"unknownDate"'), "missing_stock_timestamp");
});

test("last modification must match the control and cannot postdate capture", () => {
  reject(page('"stockLastModifiedDate": 1794862800000', '"stockLastModifiedDate": 1794862800001'), "stock_timestamp_mismatch");
  reject(page('"stockLastModifiedDate": 1794862800000', '"stockLastModifiedDate": 1794949200001'), "stock_timestamp_after_capture");
  reject(page('"stockLastModifiedDate": 1794862800000', '"stockLastModifiedDate": 1794862800'), "invalid_millis");
});

test("lossless JSON rejects decoded duplicates, malformed shapes and oversized local documents", () => {
  reject(page('"quantity": 0', '"quantity": 9, "\\u0071uantity": 0'), "duplicate_json_key", "invalid_package");
  reject({ page: "[{}]" }, "expected_object", "invalid_package");
  reject({ control: sample.control.slice(0, -9) }, "invalid_json", "invalid_package");
  reject({ page: " ".repeat(trendyolInventoryLimits.page + 1) }, "file_too_large", "invalid_package");
});

test("offline stock CLI reports redacted evidence of zero and no observation for missing stock", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "meridian-inventory-test-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const entries = (["capture", "page", "control"] as const).map((key) => [trendyolInventoryFiles[key], sample[key]] as const);
  await Promise.all(entries.map(([name, text]) => writeFile(join(dir, name), text, { flag: "wx" })));
  const run = () => spawnSync(process.execPath, ["--import", "tsx", "scripts/trendyol-inventory-check.ts", dir], { encoding: "utf8", timeout: 12_000 });
  const valid = run();
  assert.equal(valid.status, 0, valid.stderr);
  assert.equal(valid.stderr, "");
  const receipt = JSON.parse(valid.stdout);
  assert.equal(receipt.authorizesIntake, false);
  assert.equal(receipt.catalogCompletenessProven, false);
  assert.equal(receipt.observation.quantity, 0);
  assert.deepEqual(receipt.observation.sourceRow, pass().observation.origin);
  assert.match(receipt.evidenceSha256, /^[a-f0-9]{64}$/);
  assert.doesNotMatch(valid.stdout, /90071992547410|0010203040506|699\.99|synthetic-T04-cursor|meridian-inventory-test-/);
  assert.equal(run().stdout, valid.stdout);
  for (const [name, text] of entries) assert.equal(await readFile(join(dir, name), "utf8"), text);

  const path = join(dir, trendyolInventoryFiles.page);
  await writeFile(path, page('"quantity": 0,', "").page!);
  const missing = run();
  assert.equal(missing.status, 1);
  assert.equal(JSON.parse(missing.stdout).issue.code, "missing_stock_quantity");
  assert.equal(JSON.parse(missing.stdout).observation, null);
  await writeFile(path, Buffer.from([0xc3, 0x28]));
  assert.equal(run().status, 2);
  await unlink(path);
  await symlink(join(dir, trendyolInventoryFiles.control), path);
  const invalid = run();
  assert.equal(invalid.status, 2);
  assert.equal(JSON.parse(invalid.stdout).status, "invalid_package");
  assert.doesNotMatch(invalid.stdout, /meridian-inventory-test-/);
});
