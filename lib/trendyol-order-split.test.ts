import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { mkdtemp, readFile, rm, symlink, unlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { checkTrendyolOrderSplit, trendyolOrderSplitFiles, trendyolOrderSplitLimits, type OrderSplitDocuments } from "./source-intake/trendyol-order-split";

const keys = ["capture", "before", "after", "control"] as const;
const sample = Object.fromEntries(keys.map((key) => [key,
  readFileSync(new URL(`../fixtures/finance/trendyol-order-split/${trendyolOrderSplitFiles[key]}`, import.meta.url), "utf8"),
])) as OrderSplitDocuments;
const afterPackages = sample.after.match(/^    \{\n[\s\S]*?\n    \}/gm)!;
const sha256 = (raw: string) => createHash("sha256").update(raw, "utf8").digest("hex");
const check = (overrides: Partial<OrderSplitDocuments> = {}) => checkTrendyolOrderSplit({ ...sample, ...overrides });
function replace(raw: string, old: string, next: string) {
  assert.ok(raw.includes(old), old);
  return raw.replace(old, next);
}
// Rebind only in tests so changes to a page exercise the content validator, not just the digest check.
function bound(pages: Partial<Pick<OrderSplitDocuments, "before" | "after">>) {
  const docs = { ...sample, ...pages };
  return { ...docs, capture: JSON.stringify({ ...JSON.parse(docs.capture), beforeSha256: sha256(docs.before), afterSha256: sha256(docs.after) }) };
}
const before = (old: string, next: string) => bound({ before: replace(sample.before, old, next) });
const after = (old: string, next: string) => bound({ after: replace(sample.after, old, next) });
const control = (old: string, next: string) => ({ control: replace(sample.control, old, next) });
function withPackage(index: number, edit: (block: string) => string) {
  const pkg = afterPackages[index];
  return bound({ after: replace(sample.after, pkg, edit(pkg)) });
}
function flags(result: ReturnType<typeof checkTrendyolOrderSplit>) {
  assert.equal(result.authorizesIntake, false);
  assert.equal(result.providerCompletenessProven, false);
  assert.equal(result.fulfillmentProven, false);
  assert.equal(result.refundProven, false);
}
function pass(overrides?: Partial<OrderSplitDocuments>) {
  const result = check(overrides);
  if (result.status !== "synthetic_pass") assert.fail(JSON.stringify(result));
  flags(result);
  return result;
}
function reject(overrides: Partial<OrderSplitDocuments>, code: string, status: "blocked" | "invalid_package" = "blocked") {
  const result = check(overrides);
  if (result.status === "synthetic_pass") assert.fail(`unexpected pass: ${code}`);
  flags(result);
  assert.equal(result.status, status);
  assert.equal(result.issue.code, code);
  assert.equal(result.counts, null);
  assert.equal("lineage" in result, false);
  assert.equal("sourceRows" in result, false);
  return result.issue;
}

const counts = { originalLineCount: 3, originalUnitCount: 9, splitPackageCount: 2, splitLineCount: 4, distributedUnitCount: 9 };

test("one original line can be explicitly allocated to both children without counting the retired nine units again", () => {
  const result = checkTrendyolOrderSplit(Object.freeze({ ...sample }));
  assert.deepEqual(result, pass());
  if (result.status !== "synthetic_pass") assert.fail(JSON.stringify(result));
  assert.deepEqual(result.counts, counts);
  assert.deepEqual(result.lineage, { kind: "package_split",
    original: { document: "orders.v2.before.json", contentIndex: 0, status: "Created" },
    retired: { document: "orders.v2.after.json", contentIndex: 1, status: "UnPacked" },
    children: [
      { document: "orders.v2.after.json", contentIndex: 2, status: "Created", lineCount: 2, unitCount: 4 },
      { document: "orders.v2.after.json", contentIndex: 0, status: "Created", lineCount: 2, unitCount: 5 },
    ],
  });
  assert.deepEqual(result.sourceRows.map((row) => [row.originalQuantity, ...row.allocations.map((part) => part.quantity)]), [[4, 1, 3], [3, 3], [2, 2]]);
  assert.deepEqual(result.sourceRows[0].allocations.map(({ sourceRow }) => [sourceRow.contentIndex, sourceRow.lineIndex]), [[2, 1], [0, 0]]);
  assert.deepEqual(result.sourceRows.map((row) => row.controlSource.controlIndex), [1, 2, 0]);
  assert.equal(result.evidenceSha256, sha256(JSON.stringify([result.rules, ...keys.map((key) => sample[key])])));
  assert.doesNotMatch(JSON.stringify(result), /cancelledUnitCount|payout|stockQuantity/);
});

test("package positions and control order do not decide who gets a line", () => {
  assert.equal(afterPackages.length, 3);
  const result = pass(after(afterPackages.join(",\n"), [...afterPackages].reverse().join(",\n")));
  assert.deepEqual(result.counts, counts);
  assert.deepEqual(result.lineage.children.map(({ contentIndex, unitCount }) => [contentIndex, unitCount]), [[0, 4], [2, 5]]);
  assert.deepEqual(result.sourceRows[0].allocations.map(({ sourceRow, quantity }) => [sourceRow.contentIndex, quantity]), [[0, 1], [2, 3]]);
  assert.notEqual(result.evidenceSha256, pass().evidenceSha256);
});

test("the old and new pages have their own raw-byte pins and cannot substitute for each other", () => {
  for (const cut of ["before", "after"] as const) {
    assert.equal(reject({ [cut]: `\uFEFF${sample[cut]}` }, "page_binding_mismatch").document, cut);
  }
  reject({ after: sample.before, before: sample.after }, "page_binding_mismatch");
  reject({ capture: replace(sample.capture, '"beforeSha256"', '"missingBefore"') }, "invalid_page_binding");
});

test("requires exactly two split children plus the retired original in a complete page", () => {
  const early = replace(sample.after, `,\n${afterPackages[2]}`, ""); // Asynchronous second child not present yet.
  reject(bound({ after: early }), "incomplete_or_unsupported_page");
  reject(bound({ after: replace(early, '"totalElements": 3', '"totalElements": 2') }), "incomplete_or_unsupported_page");
  reject(after('"totalPages": 1', '"totalPages": 2'), "incomplete_or_unsupported_page");
  reject(after('"shipmentPackageId": 9223372036854775806', '"shipmentPackageId": 9223372036854775807'), "duplicate_package_id");
  reject(after('"shipmentPackageId": 9223372036854775806', '"shipmentPackageId": 9223372036854775804'), "unexpected_package_id");
  reject(control('"splitPackageIds": ["9223372036854775807", "9223372036854775806"]', '"splitPackageIds": ["9223372036854775807"]'), "expected_two_split_ids");
  reject(control('"splitPackageIds": ["9223372036854775807", "9223372036854775806"]', '"splitPackageIds": ["9223372036854775807", "9223372036854775805"]'), "split_package_id_reused");
});

test("both children require the exact original origin, not a sibling link or a guessed common order", () => {
  const explicitOrigin = '"originPackageIds": ["9223372036854775805"]';
  for (const value of ["null", "[]", "[9223372036854775805,9223372036854775807]", '"9223372036854775805"']) {
    assert.equal(reject(after(explicitOrigin, `"originPackageIds": ${value}`), "missing_or_ambiguous_origin").contentIndex, 2);
  }
  reject(after(`${explicitOrigin},`, ""), "missing_or_ambiguous_origin");
  reject(after(explicitOrigin, '"originPackageIds": [9223372036854775807]'), "origin_package_mismatch");
  reject(after(explicitOrigin, '"originPackageIds": [9223372036854775808]'), "invalid_int64");
  reject(before('"originPackageIds": null', '"originPackageIds": [9223372036854775807]'), "unexpected_origin");
});

test("does not treat cancellation, transfer, or an uncertain child state as the selected split", () => {
  for (const kind of ["cancel", "transfer", "order-creation"]) {
    reject(after('"createdBy": "split"', `"createdBy": "${kind}"`), "package_creation_mismatch");
  }
  reject(after('"shipmentPackageStatus": "UnPacked"', '"shipmentPackageStatus": "Cancelled"'), "package_status_mismatch");
  reject(after('"shipmentPackageStatus": "Created"', '"shipmentPackageStatus": "UnPacked"'), "package_status_mismatch");
  reject(after('"status": "Created"', '"status": "Picking"'), "package_status_mismatch");
  reject(after('"orderLineItemStatusName":"Created"', '"orderLineItemStatusName":"Cancelled"'), "line_status_mismatch");
});

test("same account, order, version, currency and canonical int64 IDs are required throughout", () => {
  reject(after('"orderNumber": "9101010"', '"orderNumber": "9101011"'), "order_mismatch");
  reject(before('"supplierId": 9007199254741103', '"supplierId": 9007199254741104'), "supplier_mismatch");
  reject(after('"sellerId":9007199254741103', '"sellerId":9007199254741104'), "line_seller_mismatch");
  reject(after('"currencyCode":"TRY"', '"currencyCode":"EUR"'), "line_currency_mismatch");
  reject(after('"orderCountryCode": "TR"', '"orderCountryCode": "GR"'), "unsupported_market_or_model");
  reject(after('"shipmentPackageId": 9223372036854775807,', '"shipmentPackageId": 9223372036854775807, "id": 9223372036854775806,'), "ambiguous_package_id");
  reject(before('"lineId":9007199254741201,', '"id":9007199254741201,'), "invalid_int64");
  reject(control('"apiVersion": "v2"', '"apiVersion": "v1"'), "unsupported_scope");
  reject(control('"splitPackageIds": ["9223372036854775807", "9223372036854775806"]', '"splitPackageIds": ["9223372036854775807", "9223372036854775804"]'), "control_scope_mismatch");
});

test("unique per-package line identities are needed even for matching quantities and equally named SKUs", () => {
  reject(after('"lineId":9007199254741211,', '"lineId":9007199254741210,'), "duplicate_line_id"); // Already quoted in that child.
  const wrong = reject(after('"lineId":9007199254741211,', '"lineId":9007199254741212,'), "controlled_split_line_missing");
  assert.equal(wrong.contentIndex, 2); // That ID exists in the other child, not here.
  reject(before('"lineId":9007199254741202,', '"lineId":9007199254741211,'), "uncontrolled_original_line");
  reject(withPackage(0, (text) => text.replace(/,\n        \{"lineId":9007199254741212.*$/m, "")), "split_line_count_mismatch");
});

test("a quantity swap can keep both package totals unchanged but must still block", () => {
  const packet = withPackage(2, (text) => text.replace(/"quantity":([13])/g, (_token, q: string) => `"quantity":${q === "1" ? 3 : 1}`));
  const issue = reject(packet, "split_quantity_mismatch");
  assert.deepEqual(issue, { code: "split_quantity_mismatch", document: "after", contentIndex: 2, lineIndex: 1, field: "quantity" });
  reject(before('"quantity":4,', '"quantity":5,'), "original_quantity_mismatch");
  for (const q of ["0", "-1", "1.0", "1e0", "null", "10001"]) reject(after('"quantity":1,', `"quantity":${q},`), "invalid_count");
});

test("per-line conservation and independent package totals cannot omit or assign a child row twice", () => {
  reject(control('"expectedOriginalUnitCount": 9', '"expectedOriginalUnitCount": 8'), "control_original_total_mismatch");
  reject(control('"expectedUnitCount":4', '"expectedUnitCount":5'), "control_package_totals_mismatch");
  reject(control('"expectedLineCount":2,"expectedUnitCount":4', '"expectedLineCount":1,"expectedUnitCount":4'), "control_package_totals_mismatch");
  reject(control('"originalQuantity":4', '"originalQuantity":5'), "control_line_balance_mismatch");
  reject(control('"originalLineId":"9007199254741203"', '"originalLineId":"9007199254741201"'), "duplicate_control_original_line");
  reject(control('"lineId":"9007199254741212","quantity":2', '"lineId":"9007199254741210","quantity":2'), "duplicate_control_allocation");
  reject(control('"shipmentPackageId":"9223372036854775807","lineId":"9007199254741212"', '"shipmentPackageId":"9223372036854775805","lineId":"9007199254741212"'), "uncontrolled_split_package");
  const twiceInOneChild = JSON.parse(sample.control);
  twiceInOneChild.expectedLines[1].allocations[1] = { shipmentPackageId: "9223372036854775806", lineId: "9007199254741213", quantity: 3 };
  reject({ control: JSON.stringify(twiceInOneChild) }, "multiple_allocations_to_same_package");
});

test("malformed, ambiguous and oversized JSON do not emit a partial receipt", () => {
  reject(bound({ before: '{"content":' }), "invalid_json", "invalid_package");
  reject(after('"quantity":1', '"quantity":2,"quantit\\u0079":1'), "duplicate_json_key", "invalid_package");
  reject({ control: "[]" }, "expected_object", "invalid_package");
  reject({ after: " ".repeat(trendyolOrderSplitLimits.after + 1) }, "file_too_large", "invalid_package");
});

test("the offline CLI is deterministic and read-only, redacts IDs, and distinguishes blocked evidence from invalid files", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "meridian-split-test-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const write = (doc: OrderSplitDocuments) => Promise.all(keys.map((key) => writeFile(join(dir, trendyolOrderSplitFiles[key]), doc[key])));
  await write(sample);
  const run = (path = dir) => spawnSync(process.execPath, ["--import", "tsx", "scripts/trendyol-order-split-check.ts", path], { encoding: "utf8", timeout: 12_000 });
  const valid = run();
  assert.equal(valid.status, 0, valid.stderr);
  assert.equal(valid.stderr, "");
  assert.deepEqual(JSON.parse(valid.stdout), pass());
  assert.doesNotMatch(valid.stdout, /900719925474|922337203685|9101010|SYN-T10|meridian-split-test-/);
  assert.equal(run().stdout, valid.stdout);
  for (const key of keys) assert.equal(await readFile(join(dir, trendyolOrderSplitFiles[key]), "utf8"), sample[key]);

  await write(after('"originPackageIds": ["9223372036854775805"]', '"originPackageIds": null'));
  const blocked = run();
  assert.equal(blocked.status, 1);
  assert.equal(JSON.parse(blocked.stdout).issue.code, "missing_or_ambiguous_origin");
  assert.equal(JSON.parse(blocked.stdout).counts, null);
  const page = join(dir, trendyolOrderSplitFiles.after);
  await writeFile(page, Buffer.from([0xc3, 0x28]));
  assert.equal(run().status, 2);
  await unlink(page);
  await symlink(join(dir, trendyolOrderSplitFiles.before), page);
  const redirected = run();
  assert.equal(redirected.status, 2);
  assert.equal(JSON.parse(redirected.stdout).issue.code, "unavailable_or_invalid_file");
  assert.doesNotMatch(redirected.stdout, /meridian-split-test-/);
  assert.equal(run("https://example.invalid/").status, 2);
});
