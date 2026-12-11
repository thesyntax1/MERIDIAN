import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { mkdtemp, readFile, rm, symlink, unlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { checkTrendyolOrderCancel, trendyolOrderCancelFiles, trendyolOrderCancelLimits, type OrderCancelDocuments } from "./source-intake/trendyol-order-cancel";

const keys = ["capture", "before", "after", "control"] as const;
const sample = Object.fromEntries(keys.map((key) => [key,
  readFileSync(new URL(`../fixtures/finance/trendyol-order-cancel/${trendyolOrderCancelFiles[key]}`, import.meta.url), "utf8"),
])) as OrderCancelDocuments;
const sha256 = (raw: string) => createHash("sha256").update(raw, "utf8").digest("hex");
const check = (overrides: Partial<OrderCancelDocuments> = {}) => checkTrendyolOrderCancel({ ...sample, ...overrides });

function replace(raw: string, old: string, next: string) {
  assert.ok(raw.includes(old), old);
  return raw.replace(old, next);
}
// Test-only rebinding simulates an independently captured page so that structural checks are reached.
function bound(pages: Partial<Pick<OrderCancelDocuments, "before" | "after">>) {
  const docs = { ...sample, ...pages };
  const capture = { ...JSON.parse(docs.capture), beforeSha256: sha256(docs.before), afterSha256: sha256(docs.after) };
  return { ...docs, capture: JSON.stringify(capture) };
}
const before = (old: string, next: string) => bound({ before: replace(sample.before, old, next) });
const after = (old: string, next: string) => bound({ after: replace(sample.after, old, next) });
const control = (old: string, next: string) => ({ control: replace(sample.control, old, next) });

function flags(result: ReturnType<typeof checkTrendyolOrderCancel>) {
  assert.equal(result.authorizesIntake, false);
  assert.equal(result.providerCompletenessProven, false);
  assert.equal(result.fulfillmentProven, false);
  assert.equal(result.refundProven, false);
}
function pass(overrides?: Partial<OrderCancelDocuments>) {
  const result = check(overrides);
  if (result.status !== "synthetic_pass") assert.fail(JSON.stringify(result));
  flags(result);
  return result;
}
function reject(overrides: Partial<OrderCancelDocuments>, code: string, status: "blocked" | "invalid_package" = "blocked") {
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

const counts = { originalLineCount: 3, replacementLineCount: 2, originalUnitCount: 8, remainingUnitCount: 5, cancelledUnitCount: 3 };

test("partial cancellation preserves the prior package; the cancelled package is not a cancelled unit total", () => {
  const result = checkTrendyolOrderCancel(Object.freeze({ ...sample }));
  assert.deepEqual(result, pass());
  if (result.status !== "synthetic_pass") assert.fail(JSON.stringify(result));
  assert.deepEqual(result.counts, counts);
  assert.deepEqual(result.lineage, { kind: "partial_cancellation",
    original: { document: "orders.v2.before.json", contentIndex: 0, status: "Created" },
    retired: { document: "orders.v2.after.json", contentIndex: 1, status: "Cancelled" },
    replacement: { document: "orders.v2.after.json", contentIndex: 0, status: "Created" },
  });
  assert.deepEqual(result.sourceRows.map((row) => [row.originalQuantity, row.remainingQuantity, row.cancelledQuantity]), [[3, 2, 1], [2, 0, 2], [3, 3, 0]]);
  assert.deepEqual(result.sourceRows.map((row) => row.replacementSource?.lineIndex ?? null), [1, null, 0]);
  assert.deepEqual(result.sourceRows.map((row) => row.controlSource.controlIndex), [2, 0, 1]);
  assert.equal(result.evidenceSha256, sha256(JSON.stringify([result.rules, ...keys.map((key) => sample[key])])));
});

test("reordering the after packages does not change allocation or replace the original evidence", () => {
  const packages = sample.after.match(/^    \{\n[\s\S]*?\n    \}/gm)!;
  assert.equal(packages.length, 2);
  const [replacement, retired] = packages;
  const result = pass(bound({ after: replace(sample.after, `${replacement},\n${retired}`, `${retired},\n${replacement}`) }));
  assert.deepEqual(result.counts, counts);
  assert.deepEqual(result.lineage.original, pass().lineage.original);
  assert.equal(result.lineage.retired.contentIndex, 0);
  assert.equal(result.lineage.replacement.contentIndex, 1);
  assert.equal(result.sourceRows[0].replacementSource?.contentIndex, 1);
  assert.notEqual(result.evidenceSha256, pass().evidenceSha256);
});

test("requires exact, byte-bound evidence for both pages rather than inferred adjacency", () => {
  assert.equal(reject({ before: `${sample.before} ` }, "page_binding_mismatch").document, "before");
  assert.equal(reject({ after: `\uFEFF${sample.after}` }, "page_binding_mismatch").document, "after");
  reject({ before: sample.after }, "page_binding_mismatch");
  reject({ capture: replace(sample.capture, '"beforeSha256"', '"missingBefore"') }, "invalid_page_binding");
  assert.deepEqual(pass(bound({ after: `${sample.after} ` })).counts, counts);
});

test("only a replacement created by cancel and exactly linked to the prior package is accepted", () => {
  for (const kind of ["split", "transfer", "order-creation"]) {
    assert.equal(reject(after('"createdBy": "cancel"', `"createdBy": "${kind}"`), "package_creation_mismatch").contentIndex, 0);
  }
  const origin = '"originPackageIds": [9223372036854775807]';
  for (const value of ["null", "[]", "[9223372036854775807,9223372036854775806]", "[9223372036854775807,9223372036854775807]"]) {
    reject(after(origin, `"originPackageIds": ${value}`), "missing_or_ambiguous_origin");
  }
  reject(after(`${origin},`, ""), "missing_or_ambiguous_origin");
  assert.equal(reject(after(origin, '"originPackageIds": [9223372036854775806]'), "origin_package_mismatch").field, "originPackageIds[0]");
  reject(after(origin, '"originPackageIds": [9223372036854775808]'), "invalid_int64");
  reject(before('"originPackageIds": null', '"originPackageIds": [9223372036854775806]'), "unexpected_origin");
});

test("requires the archived Cancelled package and rejects conflicting lifecycle statuses or inactive line evidence", () => {
  assert.equal(reject(after('"shipmentPackageStatus": "Cancelled"', '"shipmentPackageStatus": "UnPacked"'), "package_status_mismatch").contentIndex, 1);
  reject(after('"status": "Created"', '"status": "Cancelled"'), "package_status_mismatch");
  reject(before('"shipmentPackageStatus": "Created"', '"shipmentPackageStatus": "Delivered"'), "package_status_mismatch");
  reject(after('"orderLineItemStatusName":"Created"', '"orderLineItemStatusName":"Awaiting"'), "line_status_mismatch");
});

test("keeps seller, order, TR/TRY and the exact v2 package identities in scope", () => {
  reject(after('"orderNumber": "9090909"', '"orderNumber": "9090910"'), "order_mismatch");
  reject(before('"supplierId": 9007199254741101', '"supplierId": 9007199254741102'), "supplier_mismatch");
  reject(after('"sellerId":9007199254741101', '"sellerId":9007199254741102'), "line_seller_mismatch");
  reject(after('"currencyCode":"TRY"', '"currencyCode":"EUR"'), "line_currency_mismatch");
  reject(after('"orderCountryCode": "TR"', '"orderCountryCode": "GR"'), "unsupported_market_or_model");
  reject(before('"micro": false', '"micro": true'), "unsupported_market_or_model");
  reject(before('"shipmentPackageId": 9223372036854775807,', '"shipmentPackageId": 9223372036854775807, "id": 9223372036854775806,'), "ambiguous_package_id");
  reject(after('"lineId":9007199254740997,', '"lineId":9007199254740997,"id":9007199254740996,'), "ambiguous_line_id");
  reject(before('"shipmentPackageId": 9223372036854775807,', '"id": 9223372036854775807,'), "invalid_int64");
  reject(control('"apiVersion": "v2"', '"apiVersion": "v1"'), "unsupported_scope");
  assert.equal(reject(control('"captureRef": "SYN-T09-PARTIAL-CANCEL-01"', '"captureRef": "OTHER-CAPTURE"'), "control_scope_mismatch").field, "captureRef");
});

test("missing or duplicate packages block even if the other package and all remaining lines match", () => {
  reject(after('"totalElements": 2', '"totalElements": 1'), "incomplete_or_unsupported_page");
  reject(before('"totalPages": 1', '"totalPages": 2'), "incomplete_or_unsupported_page");
  reject(after('"size": 20', '"size": 1'), "invalid_count");
  reject(after('"shipmentPackageId": 9223372036854775806', '"shipmentPackageId": 9223372036854775807'), "duplicate_package_id");
  reject(after('"shipmentPackageId": 9223372036854775806', '"shipmentPackageId": 9223372036854775805'), "unexpected_package_id");
  reject({ capture: replace(sample.capture, '"replacementPackageId": "9223372036854775806"', '"replacementPackageId": "9223372036854775807"') }, "replacement_id_reused");
});

test("does not infer line links from matching SKU, quantity, order or a former line ID", () => {
  reject(after('"lineId":9007199254740996', '"lineId":9007199254740997'), "duplicate_line_id");
  reject(after('"lineId":9007199254740996', '"lineId":9007199254740993'), "controlled_replacement_line_missing");
  reject(after('"lineId":9007199254740997', '"lineId":9007199254740998'), "controlled_replacement_line_missing");
  reject(before('"lineId":9007199254740994', '"lineId":9007199254740998'), "uncontrolled_original_line");
  reject(control('"replacementLineId":"9007199254740996"', '"replacementLineId":"9007199254740997"'), "duplicate_control_replacement_line");
  const reused = { ...after('"lineId":9007199254740996', '"lineId":9007199254740993'), ...control('"replacementLineId":"9007199254740996"', '"replacementLineId":"9007199254740993"') };
  assert.deepEqual(pass(reused).counts, counts); // Allowed only because scope and an explicit paired control agree.
});

test("unchanged sums cannot hide per-line quantity swaps in either page", () => {
  const swap = (text: string) => {
    let i = 0;
    return text.replace(/"quantity":([23])/g, (token, q: string) => i++ < 2 ? `"quantity":${q === "2" ? 3 : 2}` : token);
  };
  const old = reject(bound({ before: swap(sample.before) }), "original_quantity_mismatch");
  assert.deepEqual(old, { document: "before", contentIndex: 0, lineIndex: 0, code: "original_quantity_mismatch", field: "quantity" });
  const remaining = reject(bound({ after: swap(sample.after) }), "remaining_quantity_mismatch");
  assert.deepEqual(remaining, { document: "after", contentIndex: 0, lineIndex: 1, code: "remaining_quantity_mismatch", field: "quantity" });
  for (const q of ["0", "-2", "2.0", "2e0", "null", "10001"]) reject(after('"quantity":2,', `"quantity":${q},`), "invalid_count");
});

test("requires explicit cancellation quantities, complete independent controls and a positive partial balance", () => {
  reject(control('"cancelledQuantity":0,', ""), "invalid_count");
  reject(control(',"replacementLineId":null', ""), "invalid_control_replacement_line");
  reject(control('"cancelledQuantity":1', '"cancelledQuantity":2'), "control_line_balance_mismatch");
  reject(control('"expectedOriginalLineCount": 3', '"expectedOriginalLineCount": 2'), "invalid_control_lines");
  reject(control('"expectedReplacementLineCount": 2', '"expectedReplacementLineCount": 3'), "control_replacement_count_mismatch");
  reject(control('"expectedCancelledUnitCount": 3', '"expectedCancelledUnitCount": 2'), "control_unit_totals_mismatch");
  reject(control('"expectedCancelledUnitCount": 3', '"expectedCancelledUnitCount": 0'), "invalid_count");
  reject(control('"expectedRemainingUnitCount": 5', '"expectedRemainingUnitCount": 0'), "invalid_count");
  reject(control('"originalLineId":"9007199254740994"', '"originalLineId":"9007199254740995"'), "duplicate_control_original_line");
});

test("fails closed on malformed, ambiguous or over-limit documents", () => {
  reject(bound({ before: '{"content":' }), "invalid_json", "invalid_package");
  reject(after('"quantity":2', '"quantity":1,"quantit\\u0079":2'), "duplicate_json_key", "invalid_package");
  reject({ control: "[]" }, "expected_object", "invalid_package");
  reject({ before: " ".repeat(trendyolOrderCancelLimits.before + 1) }, "file_too_large", "invalid_package");
});

test("offline CLI gives deterministic redacted receipts, never changes source files, and refuses blocked or invalid packets", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "meridian-cancel-test-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const write = (doc: OrderCancelDocuments) => Promise.all(keys.map((key) => writeFile(join(dir, trendyolOrderCancelFiles[key]), doc[key])));
  await write(sample);
  const run = (path = dir) => spawnSync(process.execPath, ["--import", "tsx", "scripts/trendyol-order-cancel-check.ts", path], { encoding: "utf8", timeout: 12_000 });
  const valid = run();
  assert.equal(valid.status, 0, valid.stderr);
  assert.equal(valid.stderr, "");
  assert.deepEqual(JSON.parse(valid.stdout), pass());
  assert.doesNotMatch(valid.stdout, /900719925474|922337203685|9090909|SYN-T09|meridian-cancel-test-/);
  assert.equal(run().stdout, valid.stdout);
  for (const key of keys) assert.equal(await readFile(join(dir, trendyolOrderCancelFiles[key]), "utf8"), sample[key]);

  await write(after('"originPackageIds": [9223372036854775807]', '"originPackageIds": null'));
  const blocked = run();
  assert.equal(blocked.status, 1);
  assert.equal(JSON.parse(blocked.stdout).counts, null);
  assert.equal(JSON.parse(blocked.stdout).issue.code, "missing_or_ambiguous_origin");
  const page = join(dir, trendyolOrderCancelFiles.after);
  await writeFile(page, Buffer.from([0xc3, 0x28]));
  assert.equal(run().status, 2);
  await unlink(page);
  assert.equal(run().status, 2);
  await symlink(join(dir, trendyolOrderCancelFiles.before), page);
  const redirected = run();
  assert.equal(redirected.status, 2);
  assert.equal(JSON.parse(redirected.stdout).issue.code, "unavailable_or_invalid_file");
  assert.doesNotMatch(redirected.stdout, /meridian-cancel-test-/);
  assert.equal(run("https://example.invalid/").status, 2);
});
