import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { mkdtemp, readFile, rm, symlink, unlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { checkTrendyolReturn, trendyolReturnFiles, trendyolReturnLimits, type ReturnDocument, type ReturnDocuments } from "./source-intake/trendyol-return";

const keys = ["capture", "page", "control"] as const;
const fixture = (key: ReturnDocument) => readFileSync(new URL(`../fixtures/finance/trendyol-return/${trendyolReturnFiles[key]}`, import.meta.url), "utf8");
const sample = { capture: fixture("capture"), page: fixture("page"), control: fixture("control") };
function replace(raw: string, from: string, to: string) {
  assert.ok(raw.includes(from), from);
  return raw.replace(from, to);
}
const edit = (document: ReturnDocument, from: string, to: string): Partial<ReturnDocuments> => ({ [document]: replace(sample[document], from, to) });
const page = (from: string, to: string) => edit("page", from, to);
const control = (from: string, to: string) => edit("control", from, to);
const check = (overrides: Partial<ReturnDocuments> = {}) => checkTrendyolReturn({ ...sample, ...overrides });

function pass(overrides?: Partial<ReturnDocuments>) {
  const result = check(overrides);
  if (result.status !== "synthetic_pass") assert.fail(JSON.stringify(result));
  assert.equal(result.authorizesIntake, false);
  assert.equal(result.refundPaymentProven, false);
  assert.equal(result.bankMovementProven, false);
  return result;
}

function reject(overrides: Partial<ReturnDocuments>, code: string, status: "blocked" | "invalid_package" = "blocked") {
  const result = check(overrides);
  if (result.status === "synthetic_pass") assert.fail(`unexpected pass: ${code}`);
  assert.equal(result.status, status);
  assert.equal(result.authorizesIntake, false);
  assert.equal(result.refundPaymentProven, false);
  assert.equal(result.bankMovementProven, false);
  assert.equal(result.movement, null);
  assert.equal(result.issue.code, code);
  return result.issue;
}

test("Return observation keeps debit magnitude, negative statement effect, references, dates and source decimals distinct", () => {
  const result = pass();
  assert.deepEqual(result.movement, {
    origin: { document: "settlements.return.json", contentIndex: 0 },
    statementId: "9007199254740994", sellerId: "9007199254741011", orderNumber: "09010200",
    shipmentPackageId: "9223372036854775805", paymentOrderId: "9007199254741005",
    transactionDate: { millis: "1794949200123", istanbulDay: "2026-11-18" },
    paymentDate: { millis: "1795554000000", istanbulDay: "2026-11-25" },
    direction: "debit", currency: "TRY", debtOriginal: "187.4900", creditOriginal: "0.0000",
    debtMinor: "18749", statementEffectMinor: "-18749", commissionAmountOriginal: "28.1235", sellerRevenueOriginal: "-159.3665",
  });
  assert.equal(new Date(1794949200123).toISOString().slice(0, 10), "2026-11-17");
  assert.deepEqual(check(), result);
});

test("one kuruş or an independently checked direction mismatch blocks the movement", () => {
  assert.equal(reject(page("187.4900", "187.4800"), "return_debt_mismatch").field, "expectedDebtMinor");
  reject(control('"18749"', '"18750"'), "return_debt_mismatch");
  reject(control('"expectedDirection": "debit"', '"expectedDirection": "credit"'), "return_direction_mismatch");
  reject(control('"expectedDirection": "debit",', ""), "return_direction_mismatch");
  for (const value of ['"-18749"', '"018749"', '"0"', '"187.49"', "18749", "null"]) {
    reject(control('"18749"', value), "invalid_control_minor");
  }
});

test("requires both explicit amounts; no zero fill, commission fallback or inference from a claim", () => {
  for (const [field, original] of [["debt", "187.4900"], ["credit", "0.0000"]]) {
    assert.deepEqual(reject(page(`"${field}": ${original},`, ""), "invalid_decimal"),
      { code: "invalid_decimal", document: "page", contentIndex: 0, field });
    reject(page(`"${field}": ${original}`, `"${field}": null`), "invalid_decimal");
  }
  const claimPage = readFileSync(new URL("../fixtures/finance/trendyol-claim/claims.json", import.meta.url), "utf8");
  assert.match(claimPage, /"Accepted"/);
  assert.equal(check({ page: claimPage }).status, "blocked");
  assert.equal(reject(page('"debt": 187.4900,', '"status": "Accepted",'), "invalid_decimal").field, "debt");
  const evidenceOnly = pass({ page: sample.page.replace("28.1235", "0.12345").replace("-159.3665", "99.00999") }).movement;
  assert.equal(evidenceOnly.statementEffectMinor, "-18749");
  assert.equal(evidenceOnly.commissionAmountOriginal, "0.12345");
  assert.equal(evidenceOnly.sellerRevenueOriginal, "99.00999");
});

test("does not flip, net or round two-sided or sign-conflicting entries", () => {
  for (const value of ["0", "-187.4900"]) reject(page("187.4900", value), "unsupported_debt");
  reject(page("187.4900", "187.4901"), "sub_minor_debt");
  reject(page("187.4900", "1.8749e2"), "invalid_decimal");
  reject(page("187.4900", '"187,49"'), "invalid_decimal");
  for (const value of ["1.00", "-1.00", "0.0001"]) reject(page('"credit": 0.0000', `"credit": ${value}`), "unsupported_credit");
  // Increasing both fields would preserve credit minus debt, but is not the supported debit-only profile.
  reject({ page: sample.page.replace("187.4900", "188.4900").replace('"credit": 0.0000', '"credit": 1.00') }, "unsupported_credit");
});

test("TRY amounts remain exact above Number's safe integer limit", () => {
  const changed = page("187.4900", "90071992547409.9300");
  const result = pass({ ...changed, ...control('"18749"', '"9007199254740993"') }).movement;
  assert.equal(result.debtOriginal, "90071992547409.9300");
  assert.equal(result.debtMinor, "9007199254740993");
  assert.equal(result.statementEffectMinor, "-9007199254740993");
  reject({ ...changed, ...control('"18749"', '"9007199254740992"') }, "return_debt_mismatch");
});

test("pins synthetic TR/TRY scope and rejects conflicting query selectors", () => {
  assert.equal(reject(control("9007199254741011", "9007199254741012"), "control_scope_mismatch").field, "sellerId");
  assert.equal(reject(control("1795035600000", "1795035600001"), "control_scope_mismatch").field, "untilMillis");
  const issue = reject(page("9007199254741011", "9007199254741012"), "seller_mismatch");
  assert.equal(issue.contentIndex, 0);
  assert.equal(issue.field, "sellerId");
  for (const [from, to] of [['"TR"', '"AZ"'], ['"TRY"', '"EUR"'], ['"settlements"', '"otherfinancials"'], ['"Return"', '"ManualRefund"'], ['"synthetic": true', '"synthetic": false']]) {
    reject(edit("capture", from, to), "unsupported_scope");
  }
  for (const selector of ['"paymentOrderId": 9007199254741005', '"transactionTypes": ["Sale", "Return"]', '"paymentDate": "2026-11-25"']) {
    reject(edit("capture", '"market":', `${selector}, "market":`), "unsupported_selector");
  }
  for (const [from, to] of [['"TRENDYOLTR"', '"TRENDYOLAZJV"'], ['"Türkiye"', '"Azerbaycan"'], ['"storeId": null', '"storeId": 1'], ['"affiliate":', '"currency": "EUR", "affiliate":']]) {
    reject(page(from, to), "market_or_currency_mismatch");
  }
  for (const rowType of ["Satış", "Return", "Kısmi İade", "İade Faturası", "Ödeme"]) {
    reject(page('"İade"', `"${rowType}"`), "unsupported_transaction_type");
  }
});

test("ties the same amount to independent movement and order identities, without using payout or receipt as keys", () => {
  reject(page('"9007199254740994"', '"9007199254740995"'), "statement_id_mismatch");
  reject(page('"09010200"', '"9010200"'), "order_number_mismatch");
  reject(page('"id": "9007199254740994"', '"receiptId": "9007199254740994"'), "invalid_text_reference");
  reject(page('"id": "9007199254740994"', '"id": 9007199254740994'), "invalid_text_reference");
  reject(page("9223372036854775805", "9223372036854775808"), "invalid_int64");
  const unlinked = pass({ page: sample.page.replace('"shipmentPackageId": 9223372036854775805,', "")
    .replace('"paymentOrderId": 9007199254741005', '"paymentOrderId": null').replace('"paymentDate": 1795554000000', '"paymentDate": null') }).movement;
  assert.equal(unlinked.shipmentPackageId, null);
  assert.equal(unlinked.paymentOrderId, null);
  assert.equal(unlinked.paymentDate, null);
  assert.equal(unlinked.statementId, pass().movement.statementId);
  assert.equal(unlinked.debtMinor, "18749");
});

test("exact movement milliseconds and Istanbul day must match independently of the payment date", () => {
  reject(page("1794949200123", "1794949200124"), "transaction_time_mismatch");
  reject(control('"2026-11-18"', '"2026-11-17"'), "transaction_day_mismatch");
  reject(control('"2026-11-18"', '"2026-11-31"'), "invalid_control_day");
  assert.equal(reject(page('"transactionDate": 1794949200123,', ""), "invalid_millis").field, "transactionDate");
  reject(page("1794949200123", "1794949200"), "invalid_millis");
  reject(page("1795554000000", "1795554000"), "invalid_millis");
  assert.equal(pass(page("1795554000000", "1795035600000")).movement.paymentDate?.istanbulDay, "2026-11-19");
});

test("checks a bounded half-open transaction window, not a payment window", () => {
  const start = pass({ ...page("1794949200123", "1794949200000"), ...control("1794949200123", "1794949200000") });
  assert.equal(start.movement.transactionDate.millis, "1794949200000");
  reject(page("1794949200123", "1794949199999"), "transaction_outside_window");
  reject(page("1794949200123", "1795035600000"), "transaction_outside_window");
  reject(edit("capture", "1795035600000", "1794949200000"), "unsupported_window");
  reject(edit("capture", "1795035600000", String(1794949200000 + 16 * 86_400_000)), "unsupported_window");
});

test("empty, partial, ambiguous or repeated rows cannot yield a movement", () => {
  for (const [from, to] of [['"page": 0', '"page": 1'], ['"totalPages": 1', '"totalPages": 2'],
    ['"totalElements": 1', '"totalElements": 2'], ['"size": 500', '"size": 1'], ['"content": [', '"content": [{},']]) {
    reject(page(from, to), "incomplete_or_unsupported_page");
  }
  reject({ page: '{"page":0,"size":500,"totalPages":1,"totalElements":1,"content":[]}' }, "incomplete_or_unsupported_page");
  reject({ page: '{"page":0,"size":500,"totalPages":1,"totalElements":1,"content":[null]}' }, "expected_row_object");
  const row = sample.page.slice(sample.page.indexOf('    {'), sample.page.lastIndexOf('    }') + 5);
  reject({ page: sample.page.replace('"totalElements": 1', '"totalElements": 2').replace(row, `${row},\n${row}`) }, "incomplete_or_unsupported_page");
});

test("lossless bounded input rejects invalid shapes and duplicate JSON keys", () => {
  reject(page('"debt": 187.4900', '"debt": 15, "de\\u0062t": 187.4900'), "duplicate_json_key", "invalid_package");
  reject(control('"expectedDebtMinor": "18749"', '"expectedDebtMinor": "18748", "expectedDebtMinor": "18749"'), "duplicate_json_key", "invalid_package");
  reject({ capture: "[]" }, "expected_object", "invalid_package");
  reject({ page: sample.page.slice(0, -3) }, "invalid_json", "invalid_package");
  reject({ page: " ".repeat(trendyolReturnLimits.page + 1) }, "file_too_large", "invalid_package");
  assert.deepEqual(pass({ page: `\uFEFF${sample.page}` }).movement, pass().movement);
});

test("offline CLI receipts are deterministic, redacted and never modify source files", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "meridian-return-test-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const put = (key: ReturnDocument, text: string) => writeFile(join(dir, trendyolReturnFiles[key]), text);
  await Promise.all(keys.map((key) => put(key, sample[key])));
  const run = (path = dir) => spawnSync(process.execPath, ["--import", "tsx", "scripts/trendyol-return-check.ts", path], { encoding: "utf8", timeout: 10_000 });
  const valid = run();
  assert.equal(valid.status, 0, valid.stderr);
  assert.equal(valid.stderr, "");
  assert.doesNotMatch(valid.stdout, /900719925474|09010200|922337203685|187\.4900|28\.1235|sellerRevenue|meridian-return-test-/);
  const receipt = JSON.parse(valid.stdout);
  assert.equal(receipt.status, "synthetic_pass");
  assert.equal(receipt.authorizesIntake, false);
  assert.equal(receipt.refundPaymentProven, false);
  assert.equal(receipt.bankMovementProven, false);
  assert.deepEqual(receipt.movement, { currency: "TRY", direction: "debit", debtMinor: "18749", statementEffectMinor: "-18749",
    transactionDate: { millis: "1794949200123", istanbulDay: "2026-11-18" },
    sourcePaymentDate: { millis: "1795554000000", istanbulDay: "2026-11-25" },
    sourceRow: { document: "settlements.return.json", contentIndex: 0 } });
  assert.match(receipt.evidenceSha256, /^[a-f0-9]{64}$/);
  assert.equal(run().stdout, valid.stdout);
  for (const key of keys) assert.equal(await readFile(join(dir, trendyolReturnFiles[key]), "utf8"), sample[key]);

  await put("control", sample.control.replace('"18749"', '"18748"'));
  const blocked = run();
  assert.equal(blocked.status, 1);
  assert.equal(JSON.parse(blocked.stdout).issue.code, "return_debt_mismatch");
  assert.equal(JSON.parse(blocked.stdout).movement, null);
  assert.doesNotMatch(blocked.stdout, /18749|18748|meridian-return-test-/);

  await unlink(join(dir, trendyolReturnFiles.page));
  await symlink(join(dir, trendyolReturnFiles.capture), join(dir, trendyolReturnFiles.page));
  const unreadable = run();
  assert.equal(unreadable.status, 2);
  assert.equal(JSON.parse(unreadable.stdout).status, "invalid_package");
  assert.equal(JSON.parse(unreadable.stdout).movement, null);
  assert.doesNotMatch(unreadable.stdout, /meridian-return-test-/);
  assert.equal(run("https://example.invalid/").status, 2);
});
