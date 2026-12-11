import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { mkdtemp, readFile, rm, symlink, unlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { checkTrendyolSale, trendyolSaleFiles, trendyolSaleLimits, type SaleDocuments } from "./source-intake/trendyol-sale";

const sample = Object.fromEntries((["capture", "page", "control"] as const).map((name) => [name,
  readFileSync(new URL(`../fixtures/finance/trendyol-sale/${trendyolSaleFiles[name]}`, import.meta.url), "utf8"),
])) as SaleDocuments;
const check = (overrides: Partial<SaleDocuments> = {}) => checkTrendyolSale({ ...sample, ...overrides });

function pass(overrides?: Partial<SaleDocuments>) {
  const result = check(overrides);
  if (result.status !== "synthetic_pass") assert.fail(JSON.stringify(result));
  return result;
}

function reject(overrides: Partial<SaleDocuments>, code: string, status: "blocked" | "invalid_package" = "blocked") {
  const result = check(overrides);
  if (result.status === "synthetic_pass") assert.fail(`unexpected pass: ${code}`);
  assert.equal(result.status, status);
  assert.equal(result.authorizesIntake, false);
  assert.equal(result.totals, null);
  assert.equal(result.issue.code, code);
  return result.issue;
}

const editPage = (from: string, to: string) => {
  assert.ok(sample.page.includes(from), from);
  return { page: sample.page.replace(from, to) };
};

test("Sale statement proof preserves adjacent int64s, original decimals and separate dates", () => {
  const result = pass();
  assert.equal(result.authorizesIntake, false);
  assert.deepEqual(result.counts, { distinctRows: 2, replayedRows: 0 });
  assert.deepEqual(result.totals, { currency: "TRY", saleCreditMinor: "114998" });
  const [first, second] = result.lines;
  assert.deepEqual(first, {
    origin: { document: "settlements.sale.json", contentIndex: 0 },
    statementId: "9007199254740992", sellerId: "9007199254741011", orderNumber: "9010100",
    shipmentPackageId: "9223372036854775807", paymentOrderId: "9007199254741003",
    transactionDate: { millis: "1794603599999", istanbulDay: "2026-11-13" },
    paymentDate: { millis: "1794949200000", istanbulDay: "2026-11-18" },
    debtOriginal: "0.0000", creditOriginal: "449.9900", creditMinor: 44_999n,
    commissionAmountOriginal: "67.4985", sellerRevenueOriginal: "382.4915",
  });
  assert.equal(second.statementId, "9007199254740993");
  assert.equal(second.origin.contentIndex, 1);
  assert.equal(second.transactionDate.istanbulDay, "2026-11-14");
  assert.equal(second.paymentOrderId, null);
  assert.equal(second.paymentDate, null);
  assert.equal(second.creditMinor, 69_999n);
});

test("a byte-identical complete page is a replay, not a second set of movements", () => {
  const replay = pass({ replay: sample.page });
  assert.deepEqual(replay.counts, { distinctRows: 2, replayedRows: 2 });
  assert.deepEqual(replay.lines, pass().lines);
  assert.deepEqual(replay.totals, pass().totals);
});

test("a changed replay is blocked even if the checked credit total hasn't changed", () => {
  assert.equal(reject({ replay: editPage("67.4985", "67.4986").page }, "changed_replay").document, "replay");
  reject({ replay: sample.page.trimEnd() }, "changed_replay");
  reject({ replay: " ".repeat(trendyolSaleLimits.pageBytes + 1) }, "file_too_large", "invalid_package");
});

test("compares a separate, scoped count and exact credit control; a one-kuruş change stops publication", () => {
  reject(editPage("449.9900", "449.9800"), "credit_total_mismatch");
  reject({ control: sample.control.replace('"114998"', '"114999"') }, "credit_total_mismatch");
  reject({ control: sample.control.replace('"expectedRowCount": 2', '"expectedRowCount": 1') }, "row_count_mismatch");
  reject({ control: sample.control.replace("9007199254741011", "9007199254741012") }, "control_scope_mismatch");
  reject({ control: sample.control.replace('"114998"', '114998') }, "invalid_control_minor");
  reject({ control: sample.control.replace('"expectedRowCount": 2', '"expectedRowCount": 0') }, "invalid_control_count");
});

test("Sale credit stays exact even when the kuruş total is beyond the safe number range", () => {
  const changed = editPage("449.9900", "90071992547409.93");
  const result = pass({ ...changed, control: sample.control.replace('"114998"', '"9007199254810992"') });
  assert.equal(result.lines[0].creditMinor, 9_007_199_254_740_993n);
  assert.equal(result.totals.saleCreditMinor, "9007199254810992");
  reject({ ...changed, control: sample.control.replace('"114998"', '"9007199254810991"') }, "credit_total_mismatch");
});

test("refuses a second page, an incomplete page, and a claimed empty window", () => {
  for (const [from, to] of [["\"totalPages\": 1", "\"totalPages\": 2"], ['"page": 0', '"page": 1'],
    ['"totalElements": 2', '"totalElements": 3'], ['"size": 500', '"size": 2']]) {
    reject(editPage(from, to), "incomplete_or_invalid_page");
  }
  reject({ page: '{"page":0,"size":500,"totalPages":1,"totalElements":0,"content":[]}' }, "incomplete_or_invalid_page");
});

test("one page cannot silently collapse duplicate IDs or use rounded identifiers", () => {
  assert.equal(reject(editPage("9007199254740993", "9007199254740992"), "duplicate_statement_id").contentIndex, 1);
  reject(editPage("9223372036854775807", "9223372036854775808"), "invalid_int64");
  reject(editPage('"9010100"', '"9010100.0"'), "invalid_int64");
});

test("pins the seller, synthetic scope, TRY and domestic Sale row type", () => {
  const issue = reject(editPage('"sellerId": 9007199254741011', '"sellerId": 9007199254741012'), "seller_mismatch");
  assert.equal(issue.contentIndex, 0);
  assert.equal(issue.field, "sellerId");
  reject(editPage('"TRY"', '"EUR"'), "market_or_currency_mismatch");
  reject(editPage('"TRENDYOLTR"', '"TRENDYOLAZJV"'), "market_or_currency_mismatch");
  reject(editPage('"Satış"', '"Return"'), "unsupported_transaction_type");
  reject({ capture: sample.capture.replace('"synthetic": true', '"synthetic": false') }, "unsupported_scope");
});

test("no rounding, no sign inference, and no filling unknown monetary fields", () => {
  reject(editPage("449.9900", "449.9901"), "sub_minor_credit");
  reject(editPage("449.9900", "-449.9900"), "negative_credit");
  reject(editPage("449.9900", "4.4999e2"), "invalid_decimal");
  reject(editPage('"credit": 449.9900', '"credit": null'), "invalid_decimal");
  reject(editPage('"debt": 0.0000', '"debt": 0.0001'), "unsupported_debt");
  reject(editPage("382.4915", '"unknown"'), "invalid_decimal");
  assert.equal(pass(editPage('"commissionAmount": 67.4985', '"commissionAmount": null')).lines[0].commissionAmountOriginal, null);
});

test("transaction window starts inclusively and ends exclusively; payout date does not determine membership", () => {
  assert.equal(pass(editPage("1794603599999", "1794596400000")).lines[0].transactionDate.millis, "1794596400000");
  reject(editPage("1794603599999", "1794596399999"), "transaction_outside_window");
  reject(editPage("1794603599999", "1794690000000"), "transaction_outside_window");
  reject(editPage("1794603599999", "1794603599"), "invalid_millis");
  reject({ capture: sample.capture.replace("1794690000000", String(1794596400000 + 16 * 86_400_000)) }, "unsupported_window");
});

test("lossless JSON rejects ambiguous keys, bad shapes, syntax and excessive document size", () => {
  reject(editPage('"credit": 449.9900', '"credit": 449.98, "cred\\u0069t": 449.9900'), "duplicate_json_key", "invalid_package");
  reject({ control: sample.control.replace('"expectedRowCount": 2', '"expectedRowCount": 1, "expectedRowCount": 2') }, "duplicate_json_key", "invalid_package");
  reject({ page: "null" }, "expected_object", "invalid_package");
  reject({ page: sample.page.slice(0, -5) }, "invalid_json", "invalid_package");
  reject({ capture: " ".repeat(trendyolSaleLimits.metadataBytes + 1) }, "file_too_large", "invalid_package");
  assert.deepEqual(pass({ page: `\uFEFF${sample.page}` }).totals, pass().totals);
});

test("offline CLI emits deterministic redacted receipts, uses independent controls and never alters files", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "meridian-sale-test-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const entries = (["capture", "page", "control"] as const).map((name) => [trendyolSaleFiles[name], sample[name]] as const);
  await Promise.all(entries.map(([name, text]) => writeFile(join(dir, name), text, { flag: "wx" })));
  await writeFile(join(dir, trendyolSaleFiles.replay), sample.page, { flag: "wx" });
  const run = () => spawnSync(process.execPath, ["--import", "tsx", "scripts/trendyol-sale-check.ts", dir], { encoding: "utf8", timeout: 10_000 });
  const valid = run();
  assert.equal(valid.status, 0, valid.stderr);
  assert.equal(valid.stderr, "");
  assert.doesNotMatch(valid.stdout, /90071992547410|9010100|67\.4985|sellerRevenue/);
  const receipt = JSON.parse(valid.stdout);
  assert.deepEqual(receipt.counts, { distinctRows: 2, replayedRows: 2 });
  assert.match(receipt.evidenceSha256, /^[a-f0-9]{64}$/);
  assert.equal(run().stdout, valid.stdout);
  for (const [name, text] of [...entries, [trendyolSaleFiles.replay, sample.page]]) assert.equal(await readFile(join(dir, name), "utf8"), text);

  await writeFile(join(dir, trendyolSaleFiles.control), sample.control.replace('"114998"', '"114999"'));
  const blocked = run();
  assert.equal(blocked.status, 1);
  assert.equal(JSON.parse(blocked.stdout).issue.code, "credit_total_mismatch");
  assert.equal(JSON.parse(blocked.stdout).totals, null);

  await unlink(join(dir, trendyolSaleFiles.page));
  await symlink(join(dir, trendyolSaleFiles.replay), join(dir, trendyolSaleFiles.page));
  const unreadable = run();
  assert.equal(unreadable.status, 2);
  assert.equal(JSON.parse(unreadable.stdout).status, "invalid_package");
  assert.doesNotMatch(unreadable.stdout, /meridian-sale-test-/);
});
