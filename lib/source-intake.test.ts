import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { platformTargets } from "./platform-targets";
import { readSourcePackage, sourcePaymentPages, type SourceSheets } from "./source-intake/input";
import { SourceInputError, scopedOrderLineKey, sourceScopeKey, type SourceScope } from "./source-intake/model";
import { isSourceCurrency, parseSourceMoney } from "./source-intake/money";
import { checkSourcePackage } from "./source-intake/proof";

const load = (relative: string) => readFileSync(new URL(`../fixtures/finance/${relative}`, import.meta.url), "utf8");
const sample: SourceSheets = { sources: load("source-intake/sources.csv"), records: load("source-intake/records.csv"), controls: load("source-intake/controls.csv"), paymentOrders: load("source-intake/payment-orders.csv") };
const page = load("trendyol-pilot/payment-order.sample.json");
const pages = new Map([["payment-order.json", page]]);
const proof = (patch: Partial<SourceSheets> = {}) => checkSourcePackage(readSourcePackage({ ...sample, ...patch }, pages));
const rejects = (patch: Partial<SourceSheets>, code: string) => assert.throws(() => proof(patch), (error) => error instanceof SourceInputError && error.code === code);

test("the legacy nine-target source fixture fits one accounting boundary, without implying the extended catalog is covered", () => {
  const result = proof();
  assert.equal(result.status, "source_check_pass");
  assert.equal(result.authorizesIntake, false);
  const legacyFixtureTargets = new Set(["trendyol-tr", "trendyol-global", "hepsiburada", "amazon", "n11", "pazarama", "ikas", "shopify", "woocommerce"]);
  assert.deepEqual(new Set(result.sources.map((p) => p.target)), legacyFixtureTargets);
  assert.equal(platformTargets.length, 13);
  assert.equal(result.sources.length, 11);
  assert.deepEqual(result.records, { read: 17, distinct: 16, repeats: 1, orders: 12 });
  assert.deepEqual(result.controls, { declared: 15, matched: 15 });
  assert.deepEqual(result.totals, [
    { kind: "charge", currency: "TRY", minorDigits: 2, records: 1, totalMinor: "-101" },
    { kind: "order_line", currency: "EUR", minorDigits: 2, records: 1, totalMinor: "12990" },
    { kind: "order_line", currency: "JPY", minorDigits: 0, records: 1, totalMinor: "3400" },
    { kind: "order_line", currency: "KWD", minorDigits: 3, records: 1, totalMinor: "12345" },
    { kind: "order_line", currency: "TRY", minorDigits: 2, records: 8, totalMinor: "117060" },
    { kind: "order_line", currency: "USD", minorDigits: 2, records: 1, totalMinor: "7225" },
    { kind: "payment_order", currency: "TRY", minorDigits: 2, records: 1, totalMinor: "79635" },
    { kind: "refund", currency: "TRY", minorDigits: 2, records: 1, totalMinor: "2005" },
    { kind: "statement", currency: "TRY", minorDigits: 2, records: 1, totalMinor: "79635" },
  ]);
  assert.doesNotMatch(JSON.stringify(result), /9007199254740993|123456|SYNTH-WORKSPACE|SYNTH-ALPHA|CTRL-|payment-order\.json/);
});

test("key separation includes tenant, store, target, market, account, order and line; IDs are not numbers or URLs", () => {
  const s: SourceScope = { workspace: "tenant-1", store: "store-1", target: "amazon", market: "TR", account: "account-1" };
  for (const patch of [{ workspace: "tenant-2" }, { store: "store-2" }, { target: "shopify" }, { market: "DE" }, { account: "account-2" }] as const) {
    const other = { ...s, ...patch };
    assert.notEqual(sourceScopeKey(s), sourceScopeKey(other));
    assert.notEqual(scopedOrderLineKey(s, "9007199254740993", "1"), scopedOrderLineKey(other, "9007199254740993", "1"));
  }
  assert.notEqual(scopedOrderLineKey(s, "9007199254740993", "1"), scopedOrderLineKey(s, "9007199254740992", "1"));
  assert.notEqual(scopedOrderLineKey(s, "gid://shopify/Order/1", "a:b"), scopedOrderLineKey(s, "gid://shopify/Order/1:a", "b"));
  assert.equal(proof({ records: sample.records.replace("SHOP,order_line,,9007199254740993,1,", "SHOP,order_line,,gid://shopify/Order/993,gid://shopify/LineItem/1,") }).status, "source_check_pass");
});

test("money preserves high precision and rejects unsupported spelling rather than rounding", () => {
  assert.deepEqual(parseSourceMoney("TRY", "90071992547409.9300"), { currency: "TRY", original: "90071992547409.9300", canonical: "90071992547409.93", minor: 9007199254740993n });
  assert.equal(parseSourceMoney("EUR", "-0.00")?.minor, 0n);
  assert.equal(parseSourceMoney("JPY", "12.000")?.minor, 12n);
  assert.equal(parseSourceMoney("JPY", "12.01")?.minor, null);
  assert.equal(parseSourceMoney("KWD", "-1.001")?.minor, -1001n);
  assert.equal(parseSourceMoney("KWD", "1.0011")?.minor, null);
  assert.equal(parseSourceMoney("TRY", "150.250000000001")?.canonical, "150.250000000001");
  for (const input of ["", "03", "+2", "1,99", "1e3", "1.0000000000001", "NaN", "9\n"]) assert.equal(parseSourceMoney("TRY", input), null);
  assert.equal(isSourceCurrency("QQQ"), false);
  assert.equal(isSourceCurrency("constructor"), false);
  const large = proof({ records: sample.records.replace("USD,72.25", "USD,90071992547409.93"), controls: sample.controls.replace("USD,1,7225", "USD,1,9007199254740993") });
  assert.equal(large.totals?.find((g) => g.currency === "USD")?.totalMinor, "9007199254740993");
});

test("a changed replay, one minor-unit mismatch, or nonrepresentable source amount blocks all published totals", () => {
  const conflict = proof({ records: sample.records.replace("150.2500", "150.26") });
  assert.equal(conflict.totals, null);
  assert.equal(conflict.issues[0].code, "conflicting_fact");
  assert.equal(conflict.records.repeats, 0);
  const difference = proof({ controls: sample.controls.replace("2,20000,CTRL-1", "2,20001,CTRL-1") });
  assert.equal(difference.status, "blocked");
  assert.equal(difference.totals, null);
  assert.deepEqual(difference.issues, [{ code: "amount_mismatch", source: 1, kind: "order_line", currency: "TRY", location: { sheet: "controls", row: 2, field: "total_minor" } }]);
  const fine = proof({ records: sample.records.replace("JPY,3400", "JPY,3400.01") });
  assert.equal(fine.totals, null);
  assert.ok(fine.issues.some((r) => r.code === "sub_minor_precision"));
  assert.doesNotMatch(JSON.stringify(fine), /3400\.01/);
});

test("refund and charge links stay in their account and currency, and cannot find a sale in another store", () => {
  const otherStore = proof({ records: sample.records.replace("TY-A,refund,REFUND-SYNTH,9007199254740993", "TY-B,refund,REFUND-SYNTH,9007199254740992"), controls: sample.controls.replace("TY-A,refund,TRY,1,2005", "TY-B,refund,TRY,1,2005") });
  assert.equal(otherStore.totals, null);
  assert.deepEqual(otherStore.issues.map((i) => i.code), ["missing_scoped_order_line"]);
  const otherFx = proof({ records: sample.records.replace("2026-11-13,TRY,20.05", "2026-11-13,EUR,20.05"), controls: sample.controls.replace("refund,TRY,1,2005", "refund,EUR,1,2005") });
  assert.deepEqual(otherFx.issues.map((i) => i.code), ["order_line_currency_mismatch"]);
});

test("every source bucket must have a single independent control; recorded zero is not absence", () => {
  const absent = proof({ records: sample.records.replace(/^WOO,order_line.*\n/m, ""), controls: sample.controls.replace("1,12345,CTRL-11", "1,0,CTRL-11") });
  assert.equal(absent.totals, null);
  assert.deepEqual(absent.issues.map((i) => i.code), ["empty_source", "missing_records"]);
  const zero = proof({ records: sample.records.replace("KWD,12.345", "KWD,0.000"), controls: sample.controls.replace("1,12345,CTRL-11", "1,0,CTRL-11") });
  assert.equal(zero.totals?.find((g) => g.currency === "KWD")?.totalMinor, "0");
  assert.equal(proof({ controls: sample.controls.replace(/^WOO,order_line.*\n/m, "") }).issues[0].code, "missing_control");
  assert.equal(proof({ controls: sample.controls + "TY-A,order_line,TRY,2,20000,CTRL-16\n" }).issues[0].code, "duplicate_control");
  assert.equal(proof({ controls: sample.controls.replace("2,20000,CTRL-1", "3,20000,CTRL-1") }).issues[0].code, "record_count_mismatch");
});

test("scopes refuse accidental account rebinding, mixed workspaces, and contradictory local/global markets", () => {
  rejects({ sources: sample.sources.replace("TR,654321", "TR,123456") }, "duplicate_source_binding");
  rejects({ sources: sample.sources.replace("WOO,SYNTH-WORKSPACE", "WOO,OTHER-WORKSPACE") }, "mixed_workspaces");
  rejects({ sources: sample.sources.replace("trendyol-global,DE", "trendyol-global,TR") }, "market_mismatch");
  rejects({ sources: sample.sources.replace("n11,TR", "n11,DE") }, "market_mismatch");
  rejects({ sources: sample.sources.replace("shopify,US", "web,US") }, "unknown_target");
  rejects({ records: sample.records.replace("KWD,12.345", "XXX,12.345") }, "unknown_currency");
  rejects({ records: sample.records.replace("KWD,12.345", "KWD,12345e-3") }, "invalid_amount");
  rejects({ records: sample.records.replace("REFUND-SYNTH,9007199254740993,1,", "REFUND-SYNTH,9007199254740993,,") }, "invalid_order_line_reference");
});

test("Trendyol TR payment-order adapter checks the selected seller and never synthesizes a statement or bank record", () => {
  assert.deepEqual(sourcePaymentPages(sample), ["payment-order.json"]);
  const raw = readSourcePackage(sample, pages);
  const payment = raw.facts.find((f) => f.kind === "payment_order");
  assert.equal(payment?.id, "9007199254740993");
  assert.equal(payment.money.minor, 79635n);
  assert.equal(raw.facts.filter((f) => f.kind === "statement").length, 1);
  rejects({ paymentOrders: sample.paymentOrders!.replace("TY-A,", "TY-DE,") }, "payment_order_scope");
  rejects({ paymentOrders: sample.paymentOrders!.replace("TY-A,", "TY-B,") }, "payment_order_invalid");
  rejects({ paymentOrders: sample.paymentOrders!.replace("payment-order.json", "other/payment-order.json") }, "invalid_page_file");
  assert.throws(() => readSourcePackage(sample), (e) => e instanceof SourceInputError && e.code === "missing_payment_page");
  assert.throws(() => readSourcePackage(sample, new Map([["payment-order.json", page.replace('"PAID"', '"SENT"')]])), (e) => e instanceof SourceInputError && e.code === "payment_order_invalid");
  rejects({ records: sample.records.replace("statement,STATEMENT-SYNTH", "bank,STATEMENT-SYNTH") }, "invalid_kind");
  rejects({ records: sample.records.replace("statement,STATEMENT-SYNTH", "payment_order,STATEMENT-SYNTH") }, "invalid_kind");
});
