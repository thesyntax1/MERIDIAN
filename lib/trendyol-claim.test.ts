import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { mkdtemp, readFile, rm, symlink, unlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { checkTrendyolClaim, trendyolClaimFiles, trendyolClaimLimits, type ClaimDocuments } from "./source-intake/trendyol-claim";
import { checkTrendyolOrderLines } from "./source-intake/trendyol-order-lines";

const fixture = (folder: string, file: string) => readFileSync(new URL(`../fixtures/finance/${folder}/${file}`, import.meta.url), "utf8");
const sample = { capture: fixture("trendyol-claim", "capture.json"), page: fixture("trendyol-claim", "claims.json"), control: fixture("trendyol-claim", "control.json") };
const check = (overrides: Partial<ClaimDocuments> = {}) => checkTrendyolClaim({ ...sample, ...overrides });
const edit = (key: keyof ClaimDocuments, from: string, to: string): Partial<ClaimDocuments> => {
  assert.ok(sample[key].includes(from), from);
  return { [key]: sample[key].replace(from, to) };
};
const page = (from: string, to: string) => edit("page", from, to);
const claimId = "6214bc46-48d1-4a30-82d6-9abe071e3dc1";
const itemA = "c1300aa0-62ad-4021-a88d-ffd1dabf6101", itemB = "c1300aa0-62ad-4021-a88d-ffd1dabf6102";
const swappedStatuses = sample.page.replace(/"name": "(Created|Accepted)"/g, (_match, value: string) => `"name": "${value === "Created" ? "Accepted" : "Created"}"`);

function pass(overrides?: Partial<ClaimDocuments>) {
  const result = check(overrides);
  if (result.status !== "synthetic_pass") assert.fail(JSON.stringify(result));
  return result;
}

function reject(overrides: Partial<ClaimDocuments>, code: string, status: "blocked" | "invalid_package" = "blocked") {
  const result = check(overrides);
  if (result.status === "synthetic_pass") assert.fail(`unexpected pass: ${code}`);
  assert.equal(result.status, status);
  assert.equal(result.authorizesIntake, false);
  assert.equal(result.refundPaymentProven, false);
  assert.equal(result.counts, null);
  assert.equal(result.issue.code, code);
  assert.equal("items" in result, false);
  return result.issue;
}

const counts = { claimCount: 1, orderLineGroupCount: 1, requestedUnits: 2, priorOrderedUnits: 3, unitsByStatus: { Created: 1, Accepted: 1 } };

test("getClaims proof preserves distinct request, package, line-group and unit IDs and Istanbul dates", () => {
  const result = pass();
  assert.equal(result.refundPaymentProven, false);
  assert.equal(result.authorizesIntake, false);
  assert.deepEqual(result.counts, counts);
  assert.deepEqual(result.claim, { claimId, orderNumber: "9010100", orderShipmentPackageId: "9007199254741141",
    orderOutboundPackageId: "9223372036854775807", orderLineId: "9007199254741100",
    claimDate: { millis: "1794862800000", istanbulDay: "2026-11-17" }, lastModifiedDate: { millis: "1794949200000", istanbulDay: "2026-11-18" } });
  assert.deepEqual(result.items, [
    { claimItemId: itemA, orderLineItemId: "9007199254741102", status: "Created", origin: { document: "claims.json", contentIndex: 0, orderLineIndex: 0, claimItemIndex: 0 } },
    { claimItemId: itemB, orderLineItemId: "9007199254741103", status: "Accepted", origin: { document: "claims.json", contentIndex: 0, orderLineIndex: 0, claimItemIndex: 1 } },
  ]);
  assert.deepEqual(check(), result);
});

test("the synthetic outbound reference can reach T02's package without equating the claim and sale lines", () => {
  const orders = checkTrendyolOrderLines({ capture: fixture("trendyol-order-lines", "capture.json"), page: fixture("trendyol-order-lines", "orders.v2.json"),
    control: fixture("trendyol-order-lines", "control.json") });
  assert.equal(orders.status, "synthetic_pass");
  const claim = pass();
  assert.equal(claim.claim.orderNumber, orders.package.orderNumber);
  assert.equal(claim.claim.orderOutboundPackageId, orders.package.shipmentPackageId);
  assert.notEqual(claim.claim.orderShipmentPackageId, orders.package.shipmentPackageId);
  assert.ok(!orders.lines.some((line) => line.lineId === claim.claim.orderLineId || claim.items.some((unit) => unit.orderLineItemId === line.lineId)));
  assert.ok(claim.items.every((unit) => !("refundMinor" in unit) && !("saleLineId" in unit)));
});

test("local scope must agree with the control and selected request; it cannot prove seller ownership", () => {
  assert.equal(reject(edit("control", '"9007199254741011"', '"9007199254741012"'), "control_scope_mismatch").field, "sellerId");
  reject(edit("capture", '"synthetic": true', '"synthetic": false'), "unsupported_scope");
  reject(edit("capture", '"getClaims"', '"orders"'), "unsupported_scope");
  reject(page('"orderNumber": "9010100"', '"orderNumber": "9010101"'), "order_mismatch");
  reject(page('"channelId": 1', '"channelId": 25'), "unsupported_claim_channel");
  reject(page(`"claimId": "${claimId}"`, `"claimId": "${itemA}"`), "claim_id_mismatch");
  reject(page(`"id": "${claimId}"`, `"id": "${itemA}"`), "ambiguous_claim_id");
  reject(page(`"claimId": "${claimId}",`, ""), "invalid_claim_identifier");
});

test("the return package cannot stand in for outbound or order-line evidence", () => {
  reject(page('"orderShipmentPackageId": 9007199254741141', '"orderShipmentPackageId": 9223372036854775807'), "return_package_mismatch");
  reject(page('"orderOutboundPackageId": 9223372036854775807', '"orderOutboundPackageId": 9007199254741141'), "outbound_package_mismatch");
  reject(page('"orderOutboundPackageId": 9223372036854775807,', ""), "invalid_int64");
  reject(page("9007199254741100", "9007199254741053"), "order_line_reference_mismatch");
  reject(page('"channelId": 1,', '"channelId": 1, "replacementOutboundpackageinfo": {},'), "unsupported_followup_package");
});

test("one complete page and one non-empty order-line group are required", () => {
  for (const [from, to] of [['"totalPages": 1', '"totalPages": 2'], ['"page": 0', '"page": 1'], ['"totalElements": 1', '"totalElements": 2']]) {
    reject(page(from, to), "incomplete_or_unsupported_page");
  }
  reject({ page: '{"page":0,"size":1,"totalPages":1,"totalElements":1,"content":[]}' }, "incomplete_or_unsupported_page");
  reject(page('"items": [', '"missingGroups": ['), "missing_or_multiple_order_line_groups");
  reject(page('"claimItems": [', '"missingClaimItems": ['), "claim_unit_count_mismatch");
  const second = sample.page.indexOf(`,\n            {\n              "id": "${itemB}"`);
  const end = sample.page.indexOf("\n          ]", second);
  assert.ok(second > 0 && end > second);
  reject({ page: sample.page.slice(0, second) + sample.page.slice(end) }, "claim_unit_count_mismatch");
});

test("duplicate requests or physical-unit IDs are not silently counted twice", () => {
  assert.equal(reject(page(itemB, itemA), "duplicate_claim_item").claimItemIndex, 1);
  reject(page("9007199254741103", "9007199254741102"), "duplicate_order_unit");
  reject(page(itemA, "c1300aa0-62ad-4021-a88d-ffd1dabf6103"), "uncontrolled_claim_item");
  reject(page("9007199254741102", "9007199254741104"), "order_unit_reference_mismatch");
  reject(page("9007199254741102", "9223372036854775808"), "invalid_int64");
  reject(page('"orderLineItemId": 9007199254741102,', ""), "invalid_int64");
});

test("status must match each claim item, not just the total or accepted-by-seller flag", () => {
  const issue = reject({ page: swappedStatuses }, "claim_status_mismatch");
  assert.deepEqual(issue, { code: "claim_status_mismatch", document: "page", contentIndex: 0, orderLineIndex: 0, claimItemIndex: 0, field: "claimItemStatus.name" });
  reject(page('"name": "Created"', '"name": "Rejected"'), "unsupported_claim_status");
  reject(page('"claimItemStatus": { "name": "Created" },', ""), "unsupported_claim_status");
  assert.deepEqual(pass(page('"acceptedBySeller": true', '"acceptedBySeller": false')).counts, counts);
  assert.equal(pass().refundPaymentProven, false);
});

test("the independent control carries the partial baseline and unique item/status pairs", () => {
  reject(edit("control", '"priorOrderedUnits": 3', '"priorOrderedUnits": 2'), "not_a_partial_claim");
  reject(edit("control", '"expectedRequestedUnits": 2', '"expectedRequestedUnits": 1'), "invalid_control_items");
  reject(edit("control", itemB, itemA), "duplicate_control_claim_item");
  reject(edit("control", "9007199254741103", "9007199254741102"), "duplicate_control_order_unit");
  reject(edit("control", '"status": "Created"', '"status": "Accepted"'), "claim_status_mismatch");
});

test("claim date is compared exactly and separate from modification date", () => {
  reject(page('"claimDate": 1794862800000', '"claimDate": 1794862800001'), "claim_date_mismatch");
  reject(page('"lastModifiedDate": 1794949200000', '"lastModifiedDate": 1794862799999'), "invalid_claim_chronology");
  reject(page('"claimDate": 1794862800000', '"claimDate": 1794862800'), "invalid_millis");
  assert.equal(pass({ ...page("1794862800000", "1794862799999"), ...edit("control", "1794862800000", "1794862799999") }).claim.claimDate.istanbulDay, "2026-11-16");
});

test("lossless JSON rejects ambiguous keys, missing objects and documents over the byte cap", () => {
  reject(page('"orderLineItemId": 9007199254741102', '"orderLineItemId": 1, "orderLineItem\\u0049d": 9007199254741102'), "duplicate_json_key", "invalid_package");
  reject({ page: "null" }, "expected_object", "invalid_package");
  reject({ page: sample.page.slice(0, -10) }, "invalid_json", "invalid_package");
  reject({ capture: " ".repeat(trendyolClaimLimits.capture + 1) }, "file_too_large", "invalid_package");
});

test("offline claim CLI receipts are deterministic, redacted and never treat acceptance as money", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "meridian-claim-test-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const entries = (["capture", "page", "control"] as const).map((key) => [trendyolClaimFiles[key], sample[key]] as const);
  await Promise.all(entries.map(([name, text]) => writeFile(join(dir, name), text, { flag: "wx" })));
  const run = () => spawnSync(process.execPath, ["--import", "tsx", "scripts/trendyol-claim-check.ts", dir], { encoding: "utf8", timeout: 12_000 });
  const valid = run();
  assert.equal(valid.status, 0, valid.stderr);
  const receipt = JSON.parse(valid.stdout);
  assert.equal(receipt.authorizesIntake, false);
  assert.equal(receipt.refundPaymentProven, false);
  assert.equal(receipt.claimDay, "2026-11-17");
  assert.deepEqual(receipt.counts, counts);
  assert.deepEqual(receipt.sourceRows, pass().items.map((item) => item.origin));
  assert.match(receipt.evidenceSha256, /^[a-f0-9]{64}$/);
  assert.doesNotMatch(valid.stdout, /6214bc46|c1300aa0|90071992547411|92233720368|meridian-claim-test-/);
  assert.equal(run().stdout, valid.stdout);
  for (const [name, text] of entries) assert.equal(await readFile(join(dir, name), "utf8"), text);

  const path = join(dir, trendyolClaimFiles.page);
  await writeFile(path, swappedStatuses);
  const blocked = run();
  assert.equal(blocked.status, 1);
  const failure = JSON.parse(blocked.stdout);
  assert.equal(failure.issue.code, "claim_status_mismatch");
  assert.equal(failure.counts, null);
  assert.equal(failure.refundPaymentProven, false);
  await writeFile(path, Buffer.from([0xc3, 0x28]));
  assert.equal(run().status, 2);
  await unlink(path);
  await symlink(join(dir, trendyolClaimFiles.control), path);
  const invalid = run();
  assert.equal(invalid.status, 2);
  assert.equal(JSON.parse(invalid.stdout).status, "invalid_package");
  assert.doesNotMatch(invalid.stdout, /meridian-claim-test-/);
});
