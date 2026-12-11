import assert from "node:assert/strict";
import { test } from "node:test";
import { customerCsv } from "./customer";
import { demoCustomerBoard } from "./customer-demo";

// Synthetic control totals are independent of the display function and cover unknown vs explicit zero.
test("the public sample uses ledger movements; missing costs and missing bank evidence are not zero", () => {
  const b = demoCustomerBoard();
  assert.deepEqual(b.scope, { version: 1, channel: "all", from: "2026-11-05", to: "2026-11-18" });
  assert.deepEqual(b.totals, { net: 185910, result: 89900, units: 9, orders: 6, costed: 6, missing: 1, bank: 125235 });
  assert.equal(b.chart.reduce((sum, r) => sum + r.result, 0), 89900);
  assert.equal(b.chart.some(({ on }) => on === "2026-11-12"), false);
  const cash = Object.fromEntries(b.batches.map((r) => [r.id, r]));
  assert.equal(cash["TY-1117-C"].bank, null);
  assert.equal(cash["TY-1118-Z"].bank, 0);
  assert.equal(cash["TY-1118-Z"].status, "amounts_equal");
  assert.equal(demoCustomerBoard({ days: 7, channel: "Hepsiburada" }).totals.result, null);
  assert.notEqual(demoCustomerBoard({ days: 7, channel: "Trendyol" }).totals.result, 89900);
  const csv = customerCsv(b, "synthetic");
  assert.ok(csv.includes('"synthetic",1,"2026-11-05","2026-11-18"'));
  assert.match(csv, /15000,15000,,"missing_bank"/);
  assert.match(csv, /0,0,0,"amounts_equal"/);
});
