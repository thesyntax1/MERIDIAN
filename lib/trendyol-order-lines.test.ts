import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { mkdtemp, readFile, rm, symlink, unlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { checkTrendyolOrderLines, trendyolOrderLineFiles, trendyolOrderLineLimits, type OrderLineDocuments } from "./source-intake/trendyol-order-lines";
import { checkTrendyolSale } from "./source-intake/trendyol-sale";

const here = (file: string) => readFileSync(new URL(`../fixtures/finance/trendyol-order-lines/${file}`, import.meta.url), "utf8");
const sample = { capture: here(trendyolOrderLineFiles.capture), page: here(trendyolOrderLineFiles.page), control: here(trendyolOrderLineFiles.control) };
const check = (overrides: Partial<OrderLineDocuments> = {}) => checkTrendyolOrderLines({ ...sample, ...overrides });
const replace = (document: keyof OrderLineDocuments, from: string, to: string) => {
  assert.ok(sample[document].includes(from), from);
  return { [document]: sample[document].replace(from, to) };
};
const page = (from: string, to: string) => replace("page", from, to);

function pass(overrides?: Partial<OrderLineDocuments>) {
  const result = check(overrides);
  if (result.status !== "synthetic_pass") assert.fail(JSON.stringify(result));
  return result;
}

function reject(overrides: Partial<OrderLineDocuments>, code: string, status: "blocked" | "invalid_package" = "blocked") {
  const result = check(overrides);
  if (result.status === "synthetic_pass") assert.fail(`unexpected pass: ${code}`);
  assert.equal(result.status, status);
  assert.equal(result.authorizesIntake, false);
  assert.equal(result.counts, null);
  assert.equal(result.issue.code, code);
  assert.equal("lines" in result, false);
  return result.issue;
}

test("orders v2 preserves exact seller, order, package and line IDs and distinct unit quantities", () => {
  const result = pass();
  assert.equal(result.authorizesIntake, false);
  assert.deepEqual(result.counts, { packageCount: 1, lineCount: 2, unitCount: 5 });
  assert.deepEqual(result.package, { supplierId: "9007199254741011", orderNumber: "9010100", shipmentPackageId: "9223372036854775807" });
  assert.deepEqual(result.lines, [
    { origin: { document: "orders.v2.json", contentIndex: 0, lineIndex: 0 }, sellerId: "9007199254741011", lineId: "9007199254741052", quantity: 2 },
    { origin: { document: "orders.v2.json", contentIndex: 0, lineIndex: 1 }, sellerId: "9007199254741011", lineId: "9007199254741053", quantity: 3 },
  ]);
  assert.deepEqual(check(), result);
});

test("the T01 reference reaches the sample package, not one guessed line or allocated money", () => {
  const read = (file: string) => readFileSync(new URL(`../fixtures/finance/trendyol-sale/${file}`, import.meta.url), "utf8");
  const sale = checkTrendyolSale({ capture: read("capture.json"), page: read("settlements.sale.json"), control: read("control.json") });
  assert.equal(sale.status, "synthetic_pass");
  const orders = pass();
  const samePackage = sale.lines.filter((row) => row.sellerId === orders.package.supplierId &&
    row.orderNumber === orders.package.orderNumber && row.shipmentPackageId === orders.package.shipmentPackageId);
  assert.equal(samePackage.length, 1);
  assert.equal(orders.lines.length, 2);
  assert.equal("lineId" in samePackage[0], false);
  assert.ok(orders.lines.every((line) => !("creditMinor" in line)));
});

test("blocks a different package supplier, a different line seller and missing account evidence", () => {
  reject(page('"supplierId": 9007199254741011', '"supplierId": 9007199254741012'), "supplier_mismatch");
  const issue = reject(page('"sellerId": "9007199254741011"', '"sellerId": "9007199254741012"'), "line_seller_mismatch");
  assert.deepEqual(issue, { code: "line_seller_mismatch", document: "page", contentIndex: 0, lineIndex: 1, field: "sellerId" });
  reject(page('"supplierId": 9007199254741011,', ''), "invalid_int64");
  reject(page('"sellerId": 9007199254741011,', ''), "invalid_int64");
  reject(replace("control", '"9007199254741011"', '"9007199254741012"'), "control_scope_mismatch");
});

test("conflicting package/order IDs are not merged or taken from a legacy alias", () => {
  reject(page('"9010100"', '"9010101"'), "order_mismatch");
  reject(page("9223372036854775807", "9223372036854775806"), "package_mismatch");
  reject(replace("control", "9223372036854775807", "9223372036854775806"), "control_scope_mismatch");
  reject(page('"shipmentPackageId"', '"id"'), "invalid_int64");
  reject(page('"shipmentPackageId": 9223372036854775807,', '"shipmentPackageId": 9223372036854775807, "id": 9223372036854775806,'), "ambiguous_package_id");
  assert.deepEqual(pass(page('"shipmentPackageId": 9223372036854775807,', '"shipmentPackageId": 9223372036854775807, "id": 9223372036854775807,')).counts, pass().counts);
});

test("proof is tied to TR/TRY v2 and does not count split, transferred or awaiting packages", () => {
  reject(replace("capture", '"v2"', '"v1"'), "unsupported_scope");
  reject(replace("capture", '"synthetic": true', '"synthetic": false'), "unsupported_scope");
  reject(page('"orderCountryCode": "TR"', '"orderCountryCode": "DE"'), "unsupported_market_or_model");
  reject(page('"micro": false', '"micro": true'), "unsupported_market_or_model");
  reject(page('"is4P": false', '"is4P": true'), "unsupported_market_or_model");
  reject(page('"createdBy": "order-creation"', '"createdBy": "split"'), "unsupported_package_lifecycle");
  reject(page('"createdBy": "order-creation"', '"createdBy": "transfer"'), "unsupported_package_lifecycle");
  reject(page('"originPackageIds": null', '"originPackageIds": [990]'), "unsupported_package_lifecycle");
  reject(page('"shipmentPackageStatus": "Delivered"', '"shipmentPackageStatus": "Awaiting"'), "unsupported_package_status");
  reject(page('"orderLineItemStatusName": "Delivered"', '"orderLineItemStatusName": "Cancelled"'), "unsupported_line_status");
  reject(page('"lineId": 9007199254741052,\n          "sellerId": 9007199254741011,\n          "currencyCode": "TRY"',
    '"lineId": 9007199254741052,\n          "sellerId": 9007199254741011,\n          "currencyCode": "EUR"'), "line_currency_mismatch");
});

test("only a complete one-package page can pass the local slice", () => {
  for (const [from, to] of [['"totalPages": 1', '"totalPages": 2'], ['"page": 0', '"page": 1'],
    ['"totalElements": 1', '"totalElements": 10001']]) {
    reject(page(from, to), "incomplete_or_unsupported_page");
  }
  reject(page('"size": 1', '"size": 201'), "invalid_count");
  reject({ page: '{"totalElements":1,"totalPages":1,"page":0,"size":1,"content":[]}' }, "incomplete_or_unsupported_page");
});

test("missing, duplicate and unknown lines cannot pass even with otherwise valid package metadata", () => {
  const second = sample.page.indexOf(',\n        {\n          "lineId": 9007199254741053');
  assert.ok(second > 0);
  const close = sample.page.indexOf("\n      ]", second);
  assert.ok(close > second);
  reject({ page: sample.page.slice(0, second) + sample.page.slice(close) }, "line_count_mismatch");
  assert.equal(reject(page("9007199254741053", "9007199254741052"), "duplicate_line_id").lineIndex, 1);
  reject(page("9007199254741053", "9007199254741054"), "uncontrolled_line_id");
  reject(page('"lineId": 9007199254741052,', ''), "invalid_int64"); // discountDetails.lineItemId cannot supply a missing lineId
  reject(page("9007199254741052", "9223372036854775808"), "invalid_int64");
});

test("offsetting quantity errors do not pass the per-line control even when total units remain five", () => {
  const swapped = sample.page.replace(/"quantity": (2|3)/g, (_match, q: string) => `"quantity": ${q === "2" ? 3 : 2}`);
  assert.equal(reject({ page: swapped }, "line_quantity_mismatch").lineIndex, 0);
  for (const quantity of ["0", "-2", "2.5", "2e0", "10001", "null"]) reject(page('"quantity": 2', `"quantity": ${quantity}`), "invalid_count");
});

test("the independent control must be complete, unique and agree with its own total", () => {
  reject(replace("control", '"expectedLineCount": 2', '"expectedLineCount": 1'), "invalid_control_lines");
  reject(replace("control", '"expectedUnitCount": 5', '"expectedUnitCount": 4'), "invalid_control_total");
  reject(replace("control", "9007199254741053", "9007199254741052"), "duplicate_control_line");
  reject(replace("control", '"quantity": 3', '"quantity": 0'), "invalid_count");
});

test("ambiguous decoded keys, invalid JSON and oversized documents are invalid packages", () => {
  reject(page('"lineId": 9007199254741052', '"lineId": 1, "l\\u0069neId": 9007199254741052'), "duplicate_json_key", "invalid_package");
  reject({ page: '{"content":' }, "invalid_json", "invalid_package");
  reject({ control: "[]" }, "expected_object", "invalid_package");
  reject({ page: " ".repeat(trendyolOrderLineLimits.page + 1) }, "file_too_large", "invalid_package");
});

test("offline order CLI emits a deterministic redacted receipt, blocks a wrong seller and rejects bad files", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "meridian-order-lines-test-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const entries = (["capture", "page", "control"] as const).map((key) => [trendyolOrderLineFiles[key], sample[key]] as const);
  await Promise.all(entries.map(([name, text]) => writeFile(join(dir, name), text, { flag: "wx" })));
  const run = () => spawnSync(process.execPath, ["--import", "tsx", "scripts/trendyol-order-check.ts", dir], { encoding: "utf8", timeout: 12_000 });
  const valid = run();
  assert.equal(valid.status, 0, valid.stderr);
  assert.equal(valid.stderr, "");
  const receipt = JSON.parse(valid.stdout);
  assert.equal(receipt.authorizesIntake, false);
  assert.deepEqual(receipt.counts, { packageCount: 1, lineCount: 2, unitCount: 5 });
  assert.deepEqual(receipt.sourceRows, pass().lines.map((line) => line.origin));
  assert.match(receipt.evidenceSha256, /^[a-f0-9]{64}$/);
  assert.doesNotMatch(valid.stdout, /90071992547410|92233720368|9010100|SYNTHETIC-A|meridian-order-lines-test-/);
  assert.equal(run().stdout, valid.stdout);
  for (const [name, expected] of entries) assert.equal(await readFile(join(dir, name), "utf8"), expected);

  const path = join(dir, trendyolOrderLineFiles.page);
  await writeFile(path, page('"supplierId": 9007199254741011', '"supplierId": 9007199254741012').page!);
  const blocked = run();
  assert.equal(blocked.status, 1);
  assert.equal(JSON.parse(blocked.stdout).issue.code, "supplier_mismatch");
  assert.equal(JSON.parse(blocked.stdout).counts, null);
  assert.doesNotMatch(blocked.stdout, /90071992547410|meridian-order-lines-test-/);
  await writeFile(path, Buffer.from([0xc3, 0x28]));
  assert.equal(run().status, 2);
  await unlink(path);
  await symlink(join(dir, trendyolOrderLineFiles.control), path);
  const invalid = run();
  assert.equal(invalid.status, 2);
  assert.equal(JSON.parse(invalid.stdout).status, "invalid_package");
});
