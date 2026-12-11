import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { openBook } from "./ledger/book";
import type { LedgerScope } from "./ledger/contracts";
import { readLedgerPackage } from "./ledger/input";
import { ledgerHref, orderHref, orderMode } from "./ledger/order-links";
import { readExampleOrders } from "./ledger/order-sample";
import { orderBoard, orderReadOptions } from "./ledger/orders";
import type { StoredRow } from "./ledger/model";
import { calculateOrders, calculateProfit } from "./ledger/profit";
import { sampleFiles } from "./ledger/sample";

const scope: LedgerScope = { version: 1, channel: "all", from: "2026-11-06", to: "2026-11-18" };
const key = { id: "TY-61001", channel: "Trendyol" } as const;
const workspace = "08a20c34-7537-4e5f-838a-9f3bd632bf2d";
const query = (url: string) => new URL(url, "https://meridian.example").searchParams;
const sample = readLedgerPackage(sampleFiles).rows.map((row) => ({ ...row, version: 1 }));

test("₺1,000 less ₺680 of recorded charges gives exactly ₺320 with an additive source trail", () => {
  const rows = readLedgerPackage(([{ kind: "sale", name: "sales.csv" }, { kind: "charge", name: "charges.csv" }] as const)
    .map(({ kind, name }) => ({ kind, name, csv: readFileSync(new URL(`../fixtures/finance/order-profit/${name}`, import.meta.url), "utf8") })))
    .rows.map((row) => ({ ...row, version: 1 }));
  const book = openBook(rows);
  const order = { id: "CASE-320", channel: "Trendyol" } as const;
  const detail = orderBoard(book, scope, 1, scope, orderReadOptions(query(orderHref({ demo: true, scope, order }))));
  assert.ok("order" in detail);
  assert.equal(detail.order.gross, 100_000);
  assert.equal(detail.order.expenses, 68_000);
  assert.equal(detail.order.result, 32_000);
  assert.equal(detail.order.margin, 32);
  assert.equal(detail.records.count, 7);
  assert.equal(detail.records.items.reduce((s, r) => s + r.impact, 0), 32_000);
  assert.deepEqual(detail.records.items.find(({ row }) => row.event.id === "C5")?.row.origin, { file: "charges.csv", row: 6 });
  assert.equal(calculateOrders(book, scope, "all").periodResult, 22_000, "period subtracts unassigned expense only once");
  assert.equal(calculateProfit(book, scope, "all").totals.result, 22_000);
  assert.equal(calculateOrders(book, { ...scope, from: "2026-11-07" }, "all").periodResult, -10_000, "unassigned-only day is not empty");
});

test("grouped order results bridge existing period totals without changing period counts or rounding", () => {
  const book = openBook(sample);
  for (const [from, to] of [[scope.from, scope.to], ["2026-11-09", "2026-11-15"], ["2026-11-15", "2026-11-15"], ["2026-12-01", "2026-12-01"]]) {
    const range = { from, to };
    const period = calculateProfit(book, range, "all");
    const orders = calculateOrders(book, range, "all");
    assert.equal(orders.periodResult, period.totals.result);
    assert.equal(orders.items.reduce((sum, order) => sum + order.orders, 0), period.totals.orders);
    assert.equal(orders.items.reduce((sum, order) => sum + order.netSales, 0), period.totals.netSales);
    assert.equal(orders.unassignedExpenses, period.channels.reduce((sum, p) => sum + p.overhead, 0));
  }
  const full = readExampleOrders(new URLSearchParams());
  const filtered = readExampleOrders(new URLSearchParams({ q: "ty-61001" }));
  assert.ok("orders" in full && "orders" in filtered);
  assert.deepEqual(full.totals, { assigned: 93310, unassignedExpenses: 3410, periodResult: 89900 });
  assert.deepEqual(filtered.totals, full.totals);
  assert.deepEqual(filtered.orders.items.map((o) => o.id), [key.id]);
  assert.equal(full.orders.items.find(({ id }) => id === "TY-61005")?.margin, null);
  assert.equal(full.orders.items.find(({ id }) => id === "TY-61006")?.costedLines, 1, "recorded zero cost is evidence");
});

test("prior sale anchors, refunds and reverse moves stay in their own posting periods", () => {
  const full = readExampleOrders(query(orderHref({ demo: true, scope, order: key })));
  assert.ok("order" in full);
  assert.equal(full.order.result, 59885);
  assert.equal(full.records.items.reduce((sum, { impact }) => sum + impact, 0), full.order.result);
  assert.deepEqual(full.batches.items.map(({ id }) => id), ["TY-1116-B", "TY-1114-A"]);
  const after = readExampleOrders(query(orderHref({ demo: true, scope: { ...scope, from: "2026-11-15", to: "2026-11-15" }, order: key })));
  assert.ok("order" in after);
  assert.equal(after.order.orders, 0);
  assert.equal(after.order.soldUnits, 0);
  const reversal = after.records.items.find(({ row }) => row.event.id === "R-03");
  assert.equal(reversal?.impact, 3010);
  assert.equal(reversal?.sale.event.date, "2026-11-06");
  assert.ok(!after.records.items.some(({ row }) => row.event.date < "2026-11-15"));
});

test("order groups are channel-specific and do not link unproven or pre-source statements", () => {
  const orig = sample.find(({ event }) => event.id === "S-01")!;
  assert.ok(orig.event.kind === "sale");
  const injected: StoredRow[] = [
    { ...orig, event: { ...orig.event, channel: "Hepsiburada", gross: 7_700, discount: 0, date: "2026-11-16" } },
    { ...orig, event: { kind: "statement", id: "BEFORE", batchId: "OTHER-BATCH", channel: "Hepsiburada", sourceKind: "sale", sourceId: "S-01", amount: 7700, date: "2026-11-15" } },
    { ...orig, event: { kind: "statement", id: "UNLINKED", batchId: "UNLINKED", channel: "Hepsiburada", amount: 7700, date: "2026-11-16" } },
  ];
  const book = openBook([...sample, ...injected]);
  const data = orderBoard(book, scope, 1, scope, orderReadOptions(query(orderHref({ demo: true, scope, order: { ...key, channel: "Hepsiburada" } }))));
  assert.ok("order" in data);
  assert.equal(data.order.result, 7700);
  assert.equal(data.order.missingCostLines, 1);
  assert.equal(data.order.margin, null);
  assert.deepEqual(data.batches.items, []);
  assert.equal(calculateOrders(book, scope, "all").items.filter((row) => row.id === key.id).length, 2);
});

test("order deep links require scope, workspace or demo; invalid input and foreign scopes are rejected", () => {
  const bound = query(orderHref({ workspace, scope, order: key, page: 3, recordPage: 2 }));
  assert.equal(orderMode(bound, workspace, true), "private");
  assert.equal(orderMode(bound, undefined, false), "loading");
  assert.equal(orderMode(bound, "elsewhere", true), "mismatch");
  assert.equal(orderMode(query(orderHref({ demo: true, scope, order: key })), workspace, true), "demo");
  assert.equal(orderMode(query(orderHref({ scope, order: key })), workspace, true), "invalid");
  assert.equal(orderMode(query(orderHref({ scope })), undefined, true), "invalid", "an unbound pinned list does not switch to demo");
  const payout = query(ledgerHref(scope, { workspace }, { id: "TY-1114-A", channel: "Trendyol" }));
  assert.equal(payout.get("channel"), "all");
  assert.equal(payout.get("batchChannel"), "Trendyol");
  assert.equal(payout.get("workspace"), workspace);
  assert.equal(payout.get("version"), "1");
  bound.set("demo", "1");
  assert.equal(orderMode(bound, workspace, true), "invalid");
  for (const invalid of ["order=OOPS", "orderChannel=Trendyol", "page=0", "recordPage=30001", "channel=other", "from=2026-02-30", "q=%00", "version=1&version=2"])
    assert.throws(() => orderReadOptions(new URLSearchParams(invalid)), { status: 400 });
  assert.throws(() => readExampleOrders(query(orderHref({ demo: true, scope: { ...scope, version: 2 }, order: key }))), { status: 404 });
  assert.throws(() => readExampleOrders(query(orderHref({ demo: true, scope, order: { ...key, id: "NOT-FOUND" } }))), { status: 404 });
});
