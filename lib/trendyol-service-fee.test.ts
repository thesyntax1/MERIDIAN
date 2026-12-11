import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { mkdtemp, readFile, rm, symlink, unlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { checkTrendyolServiceFee, trendyolServiceFeeFiles, trendyolServiceFeeLimits, type ServiceFeeDocument, type ServiceFeeDocuments } from "./source-intake/trendyol-service-fee";

const keys = ["capture", "page", "control"] as const;
const fixture = (key: ServiceFeeDocument) => readFileSync(new URL(`../fixtures/finance/trendyol-service-fee/${trendyolServiceFeeFiles[key]}`, import.meta.url), "utf8");
const sample = { capture: fixture("capture"), page: fixture("page"), control: fixture("control") };
function edit(document: ServiceFeeDocument, from: string, to: string): Partial<ServiceFeeDocuments> {
  assert.ok(sample[document].includes(from), from);
  return { [document]: sample[document].replace(from, to) };
}
const page = (from: string, to: string) => edit("page", from, to);
const control = (from: string, to: string) => edit("control", from, to);
const check = (overrides: Partial<ServiceFeeDocuments> = {}) => checkTrendyolServiceFee({ ...sample, ...overrides });
const proofFlags = { authorizesIntake: false, providerFeeMappingProven: false, payoutAllocationProven: false, bankMovementProven: false };
function assertUnproven(result: Record<string, unknown>) {
  for (const [field, value] of Object.entries(proofFlags)) assert.equal(result[field], value, field);
}
function pass(overrides?: Partial<ServiceFeeDocuments>) {
  const result = check(overrides);
  if (result.status !== "synthetic_pass") assert.fail(JSON.stringify(result));
  assertUnproven(result);
  return result;
}
function reject(overrides: Partial<ServiceFeeDocuments>, code: string, status: "blocked" | "invalid_package" = "blocked") {
  const result = check(overrides);
  if (result.status === "synthetic_pass") assert.fail(`unexpected pass: ${code}`);
  assert.equal(result.status, status);
  assert.equal(result.movement, null);
  assertUnproven(result);
  assert.equal(result.issue.code, code);
  return result.issue;
}

test("synthetic platform fee matches a separate panel check by exact movement, Istanbul timestamp, debit and zero credit", () => {
  const result = pass();
  assert.deepEqual(result.movement, {
    origin: { document: "otherfinancials.fee.json", contentIndex: 0 }, sourceLabel: "SENTETIK-HAM-ETIKET-T06",
    movementId: "SYN-T06-MOV-01", sellerId: "9007199254741011", paymentOrderId: "9223372036854775807",
    transactionDate: { millis: "1794949199999", istanbulDay: "2026-11-17" },
    paymentDate: { millis: "1795035600000", istanbulDay: "2026-11-19" },
    currency: "TRY", direction: "debit", debtOriginal: "83.4700", creditOriginal: "0.0000",
    debtMinor: "8347", creditMinor: "0", statementEffectMinor: "-8347",
  });
  assert.deepEqual(check(), result);
});

test("requires a documented single fee filter and rejects alternate query selectors", () => {
  for (const [from, to] of [['"otherfinancials"', '"settlements"'], ['"DeductionInvoices"', '"PaymentOrder"'],
    ['"transactionSubType": "PlatformServiceFee",', ''], ['"transactionSubType": "PlatformServiceFee"', '"transactionSubType": "Shipping"']]) {
    assert.equal(reject(edit("capture", from, to), "unsupported_fee_filter").document, "capture");
  }
  for (const [field, value] of [['transactionTypes', '["DeductionInvoices", "PaymentOrder"]'], ['paymentDate', '"2026-11-19"'], ['paymentOrderId', '123']]) {
    assert.equal(reject(edit("capture", '"market":', `"${field}": ${value}, "market":`), "unsupported_selector").field, field);
  }
});

test("a requested subtype alone cannot classify a row; independent category and exact observed label are required", () => {
  reject(control('"feeCategory": "PlatformServiceFee",', ""), "missing_independent_fee_category");
  reject(control('"synthetic_panel"', '"capture"'), "missing_independent_fee_category");
  reject(control('"expectedSourceLabel": "SENTETIK-HAM-ETIKET-T06",', ""), "invalid_source_label");
  reject(page('"SENTETIK-HAM-ETIKET-T06"', '"DeductionInvoices"'), "source_label_mismatch");
  reject(page('"transactionType":', '"transactionSubType": "PlatformServiceFee", "transactionType":'), "unverified_response_subtype");
  // Only exact equality is checked; no automatic normalization table from opaque labels to fee types.
  const anotherLabel = '"Yerel prova etiketi Ω"';
  assert.equal(pass({ ...page('"SENTETIK-HAM-ETIKET-T06"', anotherLabel), ...control('"SENTETIK-HAM-ETIKET-T06"', anotherLabel) }).movement.sourceLabel,
    "Yerel prova etiketi Ω");
});

test("payment, shipping invoice, sale and return labels cannot pass as a fee even with the same amount and control label", () => {
  for (const name of ["Ödeme", "Kargo Faturası", "Kargo Fatura", "Satış", "İade"]) {
    const issue = reject({ ...page('"SENTETIK-HAM-ETIKET-T06"', `"${name}"`), ...control('"SENTETIK-HAM-ETIKET-T06"', `"${name}"`) }, "not_a_fee_movement");
    assert.equal(issue.field, "transactionType");
    assert.equal(issue.contentIndex, 0);
  }
  reject(page('"orderNumber": null', '"orderNumber": "9010100"'), "unsupported_order_reference");
  reject(page('"shipmentPackageId": null', '"shipmentPackageId": 9223372036854775806'), "unsupported_order_reference");
});

test("checks seller, synthetic domestic TRY and exact scope before publishing any amount", () => {
  reject(page("9007199254741011", "9007199254741012"), "seller_mismatch");
  assert.equal(reject(control("9007199254741011", "9007199254741012"), "control_scope_mismatch").field, "sellerId");
  assert.equal(reject(control("1794949200000", "1794949200001"), "control_scope_mismatch").field, "untilMillis");
  reject(edit("capture", '"TR"', '"AZ"'), "unsupported_scope");
  reject(control('"TRY"', '"EUR"'), "unsupported_scope");
  reject(edit("capture", '"synthetic": true', '"synthetic": false'), "unsupported_scope");
  reject(page('"TRENDYOLTR"', '"TRENDYOLAZJV"'), "market_or_currency_mismatch");
  reject(page('"affiliate":', '"currency": "EUR", "affiliate":'), "market_or_currency_mismatch");
  reject(page('"storeId": null', '"storeId": 41'), "market_or_currency_mismatch");
});

test("a different movement or millisecond is not confirmed by the same amount or day", () => {
  reject(page('"SYN-T06-MOV-01"', '"SYN-T06-MOV-02"'), "movement_id_mismatch");
  reject(page('"id":', '"invoiceId":'), "invalid_movement_reference");
  reject(page('"SYN-T06-MOV-01"', '9007199254740994'), "invalid_movement_reference");
  reject(page("1794949199999", "1794949199998"), "transaction_time_mismatch");
  reject(control('"2026-11-17"', '"2026-11-18"'), "control_day_mismatch");
  reject(page("1794949199999", "1794949199"), "invalid_millis");
  reject(page('"transactionDate": 1794949199999,', ''), "invalid_millis");
  // The selected movement can be reconciled in the synthetic packet without any payout context.
  const noPayout = pass({ page: sample.page.replace('"paymentOrderId": 9223372036854775807,', '').replace('"paymentDate": 1795035600000', '"paymentDate": null') });
  assert.equal(noPayout.movement.paymentOrderId, null);
  assert.equal(noPayout.movement.paymentDate, null);
  assert.equal(noPayout.movement.debtMinor, "8347");
});

test("date slice is half-open, bounded and based on transaction time, not payment time", () => {
  reject(page("1794949199999", "1794949200000"), "transaction_outside_window");
  reject(page("1794949199999", "1794862799999"), "transaction_outside_window");
  assert.equal(pass({ ...page("1794949199999", "1794862800000"), ...control("1794949199999", "1794862800000") }).movement.transactionDate.millis, "1794862800000");
  reject(edit("capture", "1794949200000", String(1794862800000 + 16 * 86_400_000)), "unsupported_window");
});

test("checks each explicit monetary side and exact kuruş; missing is not zero and equal net is insufficient", () => {
  reject(page("83.4700", "83.4600"), "fee_debt_mismatch");
  reject(control('"8347"', '"8348"'), "fee_debt_mismatch");
  reject(control('"expectedDirection": "debit"', '"expectedDirection": "credit"'), "unsupported_control_direction");
  reject(control('"expectedCreditMinor": "0"', '"legacyCredit": "0"'), "invalid_control_minor");
  reject(control('"8347"', '8347'), "invalid_control_minor");
  assert.equal(reject(page('"credit": 0.0000', '"feeCredit": 0.0000'), "invalid_decimal").field, "credit");
  reject(page('"credit": 0.0000', '"credit": null'), "invalid_decimal");
  reject(page('"debt": 83.4700', '"commissionAmount": 83.4700'), "invalid_decimal");
  reject(page("83.4700", "-83.4700"), "unsupported_debt");
  reject(page("83.4700", "0"), "unsupported_debt");
  reject(page("83.4700", "83.4701"), "sub_minor_amount");
  reject(page("83.4700", "8.347e1"), "invalid_decimal");
  reject(page("0.0000", "0.0001"), "sub_minor_amount");
  reject({ page: sample.page.replace("83.4700", "84.4700").replace("0.0000", "1.0000") }, "unsupported_credit");
  assert.equal(pass(page('"receiptId": null', '"receiptId": null, "commissionAmount": 2.00123, "sellerRevenue": -11.15')).movement.debtMinor, "8347");
});

test("lossless decimal tokens distinguish adjacent minor units beyond Number.MAX_SAFE_INTEGER", () => {
  const fixture = page("83.4700", "90071992547409.9300");
  const result = pass({ ...fixture, ...control('"8347"', '"9007199254740993"') });
  assert.equal(result.movement.debtOriginal, "90071992547409.9300");
  assert.equal(result.movement.statementEffectMinor, "-9007199254740993");
  reject({ ...fixture, ...control('"8347"', '"9007199254740992"') }, "fee_debt_mismatch");
});

test("rejects empty, larger and incomplete pages without inferring there are no fees", () => {
  for (const [from, to] of [['"totalPages": 1', '"totalPages": 2'], ['"page": 0', '"page": 1'], ['"size": 500', '"size": 1'],
    ['"totalElements": 1', '"totalElements": 0'], ['"content": [', '"content": [{},']]) {
    reject(page(from, to), "incomplete_or_unsupported_page");
  }
  reject({ page: '{"page":0,"size":500,"totalPages":1,"totalElements":0,"content":[]}' }, "incomplete_or_unsupported_page");
  reject({ page: '{"page":0,"size":500,"totalPages":1,"totalElements":1,"content":[null]}' }, "expected_row_object");
});

test("bounded JSON rejects duplicate decoded keys, syntax errors and non-object documents", () => {
  reject(page('"credit": 0.0000', '"credit": 120, "cred\\u0069t": 0.0000'), "duplicate_json_key", "invalid_package");
  reject(control('"feeCategory": "PlatformServiceFee"', '"feeCategory": "Other", "feeCategory": "PlatformServiceFee"'), "duplicate_json_key", "invalid_package");
  reject({ page: sample.page.slice(0, -2) }, "invalid_json", "invalid_package");
  reject({ control: "[]" }, "expected_object", "invalid_package");
  reject({ page: " ".repeat(trendyolServiceFeeLimits.page + 1) }, "file_too_large", "invalid_package");
  assert.deepEqual(pass({ page: `\uFEFF${sample.page}` }).movement, pass().movement);
});

test("CLI is read-only and deterministic and keeps source identity, labels and paths out of receipts", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "meridian-fee-test-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const put = (key: ServiceFeeDocument, text: string) => writeFile(join(dir, trendyolServiceFeeFiles[key]), text);
  await Promise.all(keys.map((key) => put(key, sample[key])));
  const run = (path = dir) => spawnSync(process.execPath, ["--import", "tsx", "scripts/trendyol-service-fee-check.ts", path], { encoding: "utf8", timeout: 10_000 });
  const valid = run();
  assert.equal(valid.status, 0, valid.stderr);
  assert.equal(valid.stderr, "");
  const receipt = JSON.parse(valid.stdout);
  assert.equal(receipt.status, "synthetic_pass");
  assertUnproven(receipt);
  assert.deepEqual(receipt.movement, { currency: "TRY", direction: "debit", debtMinor: "8347", creditMinor: "0", statementEffectMinor: "-8347",
    transactionDate: { millis: "1794949199999", istanbulDay: "2026-11-17" }, sourceRow: { document: "otherfinancials.fee.json", contentIndex: 0 } });
  assert.doesNotMatch(valid.stdout, /SYN-T06-MOV|SENTETIK-HAM|9007199254741011|922337203685477|83\.4700|meridian-fee-test-/);
  assert.match(receipt.evidenceSha256, /^[0-9a-f]{64}$/);
  assert.equal(run().stdout, valid.stdout);
  for (const key of keys) assert.equal(await readFile(join(dir, trendyolServiceFeeFiles[key]), "utf8"), sample[key]);

  await put("control", sample.control.replace('"8347"', '"8348"'));
  const blocked = run();
  assert.equal(blocked.status, 1);
  assert.equal(JSON.parse(blocked.stdout).issue.code, "fee_debt_mismatch");
  assert.equal(JSON.parse(blocked.stdout).movement, null);
  assert.doesNotMatch(blocked.stdout, /8347|8348|meridian-fee-test-/);

  await unlink(join(dir, trendyolServiceFeeFiles.page));
  await symlink(join(dir, trendyolServiceFeeFiles.capture), join(dir, trendyolServiceFeeFiles.page));
  const unreadable = run();
  assert.equal(unreadable.status, 2);
  assert.equal(JSON.parse(unreadable.stdout).status, "invalid_package");
  assert.doesNotMatch(unreadable.stdout, /meridian-fee-test-/);
  assert.equal(run("https://example.invalid/").status, 2);
});
