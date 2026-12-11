import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import controls from "../fixtures/finance/trendyol-pilot/controls.json";
import { openBook } from "./ledger/book";
import { compareControls, readControls } from "./ledger/controls";
import { readLedgerPackage } from "./ledger/input";
import { sampleFiles } from "./ledger/sample";
import { comparePaidOrder, readTrendyolPaidOrder } from "./ledger/trendyol";

const input = readFileSync("fixtures/finance/trendyol-pilot/payment-order.sample.json", "utf8");
const supplier = "123456", id = "9007199254740993";
const book = openBook(readLedgerPackage(sampleFiles).rows);
const parse = (raw = input) => readTrendyolPaidOrder(raw, supplier, id);

test("offline Trendyol payment-order keeps exact int64 IDs, kuruş and the Istanbul calendar day", () => {
  const paid = parse(input.replace("1794609000000", String(Date.parse("2026-11-13T22:30:00Z"))));
  assert.deepEqual(paid, { sellerId: supplier, id, amount: 79635, payoutDate: "2026-11-14", page: 0 });
  assert.throws(() => readTrendyolPaidOrder(input, supplier, "9007199254740992"), /tam olarak bir kez/);
  assert.throws(() => readTrendyolPaidOrder(input, supplier, "9223372036854775808"), /int64/);
  assert.equal(parse(input.replace("796.35", "796.3500")).amount, 79635);
});

test("payment-order preflight rejects ambiguous identifiers, seller mismatches, foreign regions and sub-kuruş", () => {
  assert.throws(() => readTrendyolPaidOrder(input, "222222", id), /seçilen satıcıya ait değil/);
  assert.throws(() => parse(input.replace('"PAID"', '"SENT"')), /TR \/ TRY PAID/);
  assert.throws(() => parse(input.replace('"TR"', '"DE"')), /TR \/ TRY PAID/);
  assert.throws(() => parse(input.replace('"size": 10', '"size": 500')), /sayfa yapısı/);
  assert.throws(() => parse(input.replace("796.35", "796.35001")), /kuruşa tam/);
  assert.throws(() => parse(input.replace("796.35", "7.9635e2")), /kuruşa tam/);
  const content = input.slice(input.indexOf("    {"), input.lastIndexOf("  ]")).trim();
  assert.throws(() => parse(input.replace(content, `${content},${content}`)), /tam olarak bir kez/);
});

test("payment-order rejects ambiguous object fields without mistaking text or separate objects for duplicates", () => {
  assert.throws(() => parse(input.replace('"amount": 796.35', '"amount": 796.34, "\\u0061mount": 796.35')), /yinelenen alan/);
  assert.throws(() => parse(input.replace('"page": 0', '"page": 1, "page": 0')), /yinelenen alan/);
  assert.equal(parse(input.replace('"regionName": "Türkiye"', '"regionName": "[{}] \\"amount\\": test", "metadata": [{"amount": 1}, {"amount": 2}]')).amount, 79635);
});

test("PAID payout verification compares the independent statement, never the observed bank", () => {
  const result = comparePaidOrder(book, parse(), "TY-1114-A");
  assert.equal(result.ok, true);
  assert.equal(result.ledgerStatementMinusPaidOrder, 0);
  assert.equal(result.ledgerBank, 79235);
  const mismatch = comparePaidOrder(book, parse(input.replace("796.35", "796.36")), "TY-1114-A");
  assert.equal(mismatch.ok, false);
  assert.equal(mismatch.ledgerStatementMinusPaidOrder, -1);
  const noStatement = comparePaidOrder(book, parse(), "TY-1118-D");
  assert.equal(noStatement.ok, false);
  assert.equal(noStatement.ledgerStatementMinusPaidOrder, null);
});

test("independent acceptance controls are exhaustive for observed batches and reject a one-kuruş variance", () => {
  const full = compareControls(book, readControls(controls));
  assert.equal(full.ok, true);
  assert.equal(full.compared, 41);
  const changed = structuredClone(controls);
  changed.batches["TY-1114-A"].bank--;
  assert.deepEqual(compareControls(book, readControls(changed)).differences, [{ field: "batches.TY-1114-A.bank", expected: 79234, actual: 79235 }]);
  const { "TY-1118-Z": _ignored, ...excluded } = controls.batches;
  assert.deepEqual(compareControls(book, readControls({ ...controls, batches: excluded })).differences, [{ field: "batches.TY-1118-Z", expected: null, actual: "unexpected" }]);
  assert.throws(() => readControls({ ...controls, bankInPeriod: 1252.35 }), /bankInPeriod/);
  assert.throws(() => readControls({ ...controls, profit: { ...controls.profit, extra: 0 } }), /profit.extra/);
});
