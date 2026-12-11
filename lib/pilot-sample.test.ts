import assert from "node:assert/strict";
import { test } from "node:test";
import controls from "../fixtures/finance/seller-acceptance/controls.json";
import { pilotSampleCases, pilotSampleCsv, pilotSampleRange, pilotSampleRules } from "./pilot-sample";

test("the public sample is the three synthetic acceptance cases, never a workspace report", () => {
  assert.deepEqual(pilotSampleRange, { from: "2026-11-06", to: "2026-11-17", channel: "Trendyol" });
  assert.equal(pilotSampleRules, "TRY-SELLER-1");
  assert.deepEqual(pilotSampleCases.map(({ id }) => id), Object.keys(controls.batches));
  for (const { id, expected, posted, bank, platformDelta, bankDelta } of pilotSampleCases) {
    assert.deepEqual({ expected, posted, bank, platformDelta, bankDelta, status: controls.batches[id].status }, controls.batches[id]);
    assert.equal(platformDelta, posted - expected);
    assert.equal(bankDelta, bank === null ? null : bank - posted);
  }
  assert.deepEqual(pilotSampleCases.map(({ findings }) => findings.length), [4, 2, 1]);
  assert.equal(pilotSampleCases[2].findings[0].open, true);
});

test("sample CSV has scope, exact integer differences and empty unknown bank fields", () => {
  const csv = pilotSampleCsv();
  assert.equal(csv.charCodeAt(0), 0xfeff);
  assert.doesNotMatch(csv, /900719925474099[3-5]|paymentId|bankRef|sellerId/);
  const [header, ...rows] = csv.slice(1).trimEnd().split("\r\n").map((line) => line.split(";"));
  assert.equal(rows.length, 3);
  for (const row of rows) {
    assert.equal(row.length, header.length);
    assert.deepEqual(row.slice(0, 5), ['"SENTETIK"', '"TRY-SELLER-1"', '"2026-11-06"', '"2026-11-17"', '"Trendyol"']);
  }
  assert.deepEqual(rows.map((row) => row.slice(7, 12)), [["81325", "79635", "79235", "-1690", "-400"], ["46000", "46000", "46000", "0", "0"], ["15000", "15000", "", "0", ""]]);
});
