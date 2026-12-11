import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { mkdtemp, readFile, rm, symlink, unlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { checkTrendyolSalePages, trendyolSalePagesFiles, trendyolSalePagesLimits, type SalePagesDocument, type SalePagesDocuments } from "./source-intake/trendyol-sale-pages";

const keys = ["capture", "page0", "page1", "control"] as const;
const fixture = (key: SalePagesDocument) => readFileSync(new URL(`../fixtures/finance/trendyol-sale-pages/${trendyolSalePagesFiles[key]}`, import.meta.url), "utf8");
const sample = { capture: fixture("capture"), page0: fixture("page0"), page1: fixture("page1"), control: fixture("control") };
const hash = (raw: string) => createHash("sha256").update(raw, "utf8").digest("hex");
function replace(raw: string, from: string, to: string) {
  assert.ok(raw.includes(from), from);
  return raw.replace(from, to);
}
function edit(document: SalePagesDocument, from: string, to: string): Partial<typeof sample> {
  return { [document]: replace(sample[document], from, to) };
}
const check = (overrides: Partial<SalePagesDocuments> = {}) => checkTrendyolSalePages({ ...sample, ...overrides });
// For shape and content tests, simulate known changed input with a new local binding. Production never does this automatically.
function bound(overrides: Partial<typeof sample>): typeof sample {
  const docs = { ...sample, ...overrides };
  const capture = JSON.parse(docs.capture);
  capture.pages = [docs.page0, docs.page1].map((text, page) => ({ page, sha256: hash(text) }));
  return { ...docs, capture: JSON.stringify(capture) };
}
const onPage = (document: "page0" | "page1", from: string, to: string) => bound(edit(document, from, to));

function pass(overrides?: Partial<SalePagesDocuments>) {
  const result = check(overrides);
  if (result.status !== "synthetic_pass") assert.fail(JSON.stringify(result));
  assert.equal(result.authorizesIntake, false);
  assert.equal(result.providerCompletenessProven, false);
  assert.equal(result.bankMovementProven, false);
  return result;
}

function reject(overrides: Partial<SalePagesDocuments>, code: string, status: "blocked" | "invalid_package" = "blocked") {
  const result = check(overrides);
  if (result.status === "synthetic_pass") assert.fail(`unexpected pass: ${code}`);
  assert.equal(result.status, status);
  assert.equal(result.counts, null);
  assert.equal(result.totals, null);
  assert.equal(result.authorizesIntake, false);
  assert.equal(result.providerCompletenessProven, false);
  assert.equal(result.bankMovementProven, false);
  assert.equal(result.issue.code, code);
  return result.issue;
}

const lastRow = (raw: string) => raw.trimEnd().split("\n").at(-3)!;

test("two bound pages preserve 501 distinct rows, exact TRY, source positions and separate dates", () => {
  const result = pass();
  assert.deepEqual(result.counts, { pages: 2, distinctRows: 501 });
  assert.deepEqual(result.totals, { currency: "TRY", saleCreditMinor: "628437" });
  assert.deepEqual(result.pageSummaries, [
    { document: "settlements.sale.page-0.json", page: 0, rows: 500 },
    { document: "settlements.sale.page-1.json", page: 1, rows: 1 },
  ]);
  const [first, next] = result.lines;
  assert.equal(first.statementId, "9007199254742000");
  assert.equal(next.statementId, "9007199254742001");
  assert.equal(first.sellerId, "9007199254741011");
  assert.equal(first.shipmentPackageId, "9223372036854775807");
  assert.equal(first.paymentOrderId, "9007199254741003");
  assert.equal(first.creditOriginal, "12.3400");
  assert.equal(first.commissionAmountOriginal, "1.8510");
  assert.equal(first.sellerRevenueOriginal, "10.4890");
  assert.deepEqual(first.transactionDate, { millis: "1794949200000", istanbulDay: "2026-11-18" });
  assert.deepEqual(first.paymentDate, { millis: "1795554000000", istanbulDay: "2026-11-25" });
  const last = result.lines.at(-1)!;
  assert.equal(last.statementId, "9007199254742500");
  assert.equal(last.creditMinor, 8_176n);
  assert.deepEqual(last.origin, { document: "settlements.sale.page-1.json", page: 1, contentIndex: 0 });
  assert.deepEqual(last.transactionDate, { millis: "1795035599999", istanbulDay: "2026-11-18" });
  assert.deepEqual(pass(), result);
});

test("requires both numbered pages; a retry cannot take the missing page's slot", () => {
  assert.equal(reject({ page0: undefined }, "missing_page").document, "page0");
  assert.equal(reject({ page1: undefined }, "missing_page").document, "page1");
  assert.equal(reject(bound({ page1: sample.page0 }), "wrong_page_number").document, "page1");
  assert.equal(reject(bound({ page0: sample.page1, page1: sample.page0 }), "wrong_page_number").document, "page0");
});

test("binds raw page bytes to the retained cut, even when a changed page has the same metadata and totals", () => {
  assert.equal(reject(edit("page1", '"debt":0.0000', '"debt":0.0'), "page_binding_mismatch").document, "page1");
  reject({ page0: `\uFEFF${sample.page0}` }, "page_binding_mismatch");
  const capture = JSON.parse(sample.capture);
  reject({ capture: JSON.stringify({ ...capture, pages: capture.pages.slice(0, 1) }) }, "invalid_page_manifest");
  reject({ capture: JSON.stringify({ ...capture, pages: [capture.pages[0], capture.pages[0]] }) }, "invalid_page_manifest");
  reject(edit("control", '"SYN-T07-CUT-01"', '"SYN-T07-CUT-02"'), "control_scope_mismatch");
  assert.equal(reject(edit("control", "1795035600000", "1795035600001"), "control_scope_mismatch").field, "untilMillis");
});

test("refuses drifting page totals, an unexpected page size or a truncated first or final page", () => {
  reject(onPage("page1", '"totalElements": 501', '"totalElements": 502'), "page_totals_conflict");
  reject(onPage("page1", '"size": 500', '"size": 1000'), "page_size_mismatch");
  for (const [from, to] of [['"totalPages": 2', '"totalPages": 3'], ['"totalElements": 501', '"totalElements": 500'], ['"totalElements": 501', '"totalElements": 1001']]) {
    reject(onPage("page0", from, to), "unsupported_page_totals");
  }
  reject(onPage("page0", "    " + lastRow(sample.page0).trimStart(), ""), "invalid_json", "invalid_package");
  const tail = lastRow(sample.page0);
  reject(onPage("page0", `,\n${tail}`, ""), "page_length_mismatch");
  reject(onPage("page1", lastRow(sample.page1), ""), "page_length_mismatch");
  reject(onPage("page1", '"content":', '"rows":'), "expected_page_rows");
});

test("duplicate movement identity blocks across pages even when the duplicated raw row is identical", () => {
  const expected = { document: "page1", code: "duplicate_statement_id", field: "id", contentIndex: 0,
    firstSeen: { document: "page0", contentIndex: 499 } };
  assert.deepEqual(reject(onPage("page1", '"id":"9007199254742500"', '"id":"9007199254742499"'), "duplicate_statement_id"), expected);
  assert.deepEqual(reject(onPage("page1", lastRow(sample.page1), lastRow(sample.page0)), "duplicate_statement_id"), expected);
  assert.equal(reject(onPage("page0", '"id":"9007199254742001"', '"id":"9007199254742000"'), "duplicate_statement_id").contentIndex, 1);
});

test("matching counts and net credit cannot hide a different movement or an offsetting kuruş swap", () => {
  reject(onPage("page1", '"id":"9007199254742500"', '"id":"9007199254742501"'), "unexpected_statement_id");
  const changed = bound({ ...edit("page0", "44.9500", "44.9600"), ...edit("page1", "81.7600", "81.7500") });
  assert.equal(reject(changed, "statement_credit_mismatch").contentIndex, 499);
  reject(onPage("page1", "81.7600", "81.7500"), "statement_credit_mismatch");
});

test("requires independent, unique per-movement controls and an independently stated count and total", () => {
  reject(edit("control", '"628437"', '"628438"'), "credit_total_mismatch");
  reject(edit("control", '"expectedRowCount": 501', '"expectedRowCount": 500'), "invalid_control_count");
  reject(edit("control", '"expectedRowCount": 501', '"expectedRowCount": 502'), "control_movement_count_mismatch");
  reject(edit("control", '"statementId":"9007199254742001"', '"statementId":"9007199254742000"'), "duplicate_control_statement_id");
  reject(edit("control", '"creditMinor":"8176"', '"creditMinor":8176'), "invalid_control_minor");
  const control = JSON.parse(sample.control);
  control.expectedMovements.push({ statementId: "9007199254742501", creditMinor: "1234" });
  control.expectedRowCount++;
  reject({ control: JSON.stringify(control) }, "row_count_mismatch");
  const unordered = JSON.parse(sample.control);
  unordered.expectedMovements.reverse();
  assert.deepEqual(pass({ control: JSON.stringify(unordered) }).totals, pass().totals);
});

test("enforces seller, market, single Sale selector and the exact transaction window on both pages", () => {
  reject(onPage("page1", "9007199254741011", "9007199254741012"), "seller_mismatch");
  reject(onPage("page0", '"TRENDYOLTR"', '"TRENDYOLAZJV"'), "market_or_currency_mismatch");
  reject(onPage("page1", '"TRY"', '"EUR"'), "market_or_currency_mismatch");
  reject(onPage("page1", '"Satış"', '"İade"'), "unsupported_transaction_type");
  reject(onPage("page1", "1795035599999", "1795035600000"), "transaction_outside_window");
  reject(onPage("page0", '"transactionDate":1794949200000', '"transactionDate":1794949199999'), "transaction_outside_window");
  reject(edit("capture", '"synthetic": true', '"synthetic": false'), "unsupported_scope");
  reject(edit("capture", '"pageSize": 500', '"pageSize": 2'), "unsupported_page_size");
  reject(edit("capture", "1795035600000", String(1794949200000 + 16 * 86_400_000)), "unsupported_window");
  for (const selector of ['"transactionTypes": ["Sale", "Return"]', '"paymentOrderId": 123', '"paymentDate": "2026-11-18"']) {
    reject(edit("capture", '"market":', `${selector}, "market":`), "unsupported_selector");
  }
});

test("uses the exact T01 money and identifier rules on page 1 without rounding or filling fields", () => {
  reject(onPage("page1", "81.7600", "81.7601"), "sub_minor_credit");
  reject(onPage("page1", "81.7600", "-81.7600"), "negative_credit");
  reject(onPage("page1", "81.7600", "null"), "invalid_decimal");
  reject(onPage("page1", '"debt":0.0000', '"debt":0.0001'), "unsupported_debt");
  reject(onPage("page1", '"id":"9007199254742500"', '"id":9223372036854775808'), "invalid_int64");
  const big = onPage("page1", "81.7600", "90071992547409.9300");
  const control = sample.control.replace('"628437"', '"9007199255361254"').replace('"creditMinor":"8176"', '"creditMinor":"9007199254740993"');
  assert.equal(pass({ ...big, control }).totals.saleCreditMinor, "9007199255361254");
  reject({ ...big, control: control.replace('"creditMinor":"9007199254740993"', '"creditMinor":"9007199254740992"') }, "statement_credit_mismatch");
});

test("supports the documented size 1000 only for a full two-page bounded packet", () => {
  const startId = 9_007_199_254_744_000n;
  const rows = Array.from({ length: 2000 }, (_, i) => {
    const id = (startId + BigInt(i)).toString();
    return { id, row: replace(lastRow(sample.page1), "9007199254742500", id) };
  });
  const page = (n: 0 | 1) => `{"page":${n},"size":1000,"totalPages":2,"totalElements":2000,"content":[${rows.slice(n * 1000, (n + 1) * 1000).map((row) => row.row).join(",")}]}`;
  const control = { ...JSON.parse(sample.control), pageSize: 1000, expectedRowCount: 2000, expectedCreditMinor: "16352000",
    expectedMovements: rows.map(({ id }) => ({ statementId: id, creditMinor: "8176" })) };
  const result = pass(bound({ capture: sample.capture.replace('"pageSize": 500', '"pageSize": 1000'), control: JSON.stringify(control), page0: page(0), page1: page(1) }));
  assert.deepEqual(result.counts, { pages: 2, distinctRows: 2000 });
  assert.equal(result.totals.saleCreditMinor, "16352000");
});

test("bounded lossless parsing rejects duplicate decoded keys, malformed JSON and unsupported document shapes", () => {
  reject(onPage("page1", '"credit":81.7600', '"credit":81.75,"cred\\u0069t":81.7600'), "duplicate_json_key", "invalid_package");
  reject(edit("capture", '"synthetic": true', '"synthetic": false, "synthetic": true'), "duplicate_json_key", "invalid_package");
  reject(bound({ page1: sample.page1.slice(0, -5) }), "invalid_json", "invalid_package");
  reject({ control: "[]" }, "expected_object", "invalid_package");
  reject({ page1: " ".repeat(trendyolSalePagesLimits.page1 + 1) }, "file_too_large", "invalid_package");
});

test("CLI receipts are redacted, deterministic, read-only and fail closed on a missing or non-regular page", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "meridian-sale-pages-test-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  await Promise.all(keys.map((key) => writeFile(join(dir, trendyolSalePagesFiles[key]), sample[key])));
  const run = (path = dir) => spawnSync(process.execPath, ["--import", "tsx", "scripts/trendyol-sale-pages-check.ts", path], { encoding: "utf8", timeout: 10_000 });
  const valid = run();
  assert.equal(valid.status, 0, valid.stderr);
  assert.equal(valid.stderr, "");
  const receipt = JSON.parse(valid.stdout);
  assert.equal(receipt.status, "synthetic_pass");
  assert.equal(receipt.authorizesIntake, false);
  assert.equal(receipt.providerCompletenessProven, false);
  assert.deepEqual(receipt.pageSummaries, pass().pageSummaries);
  assert.deepEqual(receipt.totals, { currency: "TRY", saleCreditMinor: "628437" });
  assert.match(receipt.evidenceSha256, /^[0-9a-f]{64}$/);
  assert.doesNotMatch(valid.stdout, /900719925474|SYN-T07|1\.8510|statementId|meridian-sale-pages-test-/);
  assert.equal(run().stdout, valid.stdout);
  for (const key of keys) assert.equal(await readFile(join(dir, trendyolSalePagesFiles[key]), "utf8"), sample[key]);

  await unlink(join(dir, trendyolSalePagesFiles.page1));
  const missing = run();
  assert.equal(missing.status, 1);
  assert.equal(JSON.parse(missing.stdout).issue.code, "missing_page");
  assert.equal(JSON.parse(missing.stdout).totals, null);
  assert.doesNotMatch(missing.stdout, /meridian-sale-pages-test-/);

  await symlink(join(dir, trendyolSalePagesFiles.page0), join(dir, trendyolSalePagesFiles.page1));
  const unreadable = run();
  assert.equal(unreadable.status, 2);
  assert.equal(JSON.parse(unreadable.stdout).status, "invalid_package");
  assert.doesNotMatch(unreadable.stdout, /meridian-sale-pages-test-/);
  assert.equal(run("https://example.invalid/").status, 2);
});
