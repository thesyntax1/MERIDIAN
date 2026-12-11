import assert from "node:assert/strict";
import { test } from "node:test";
import { analysisMode } from "./analysis/query";
import { readCsv } from "./csv";
import { controlPath } from "./control/location";
import { closeMemo } from "./control/memo";
import { controlContext, controlHref, controlOptions, controlParams, type ControlPath, type ControlTool } from "./control/query";
import { controlReport, type ControlBoard } from "./control/report";
import { readControlSample } from "./control/sample";
import { controlSourceDay } from "./control/source";
import { openBook } from "./ledger/book";
import type { LedgerScope } from "./ledger/contracts";
import { ledgerHeaders, readLedgerPackage } from "./ledger/input";
import type { LedgerKind } from "./ledger/model";

const today = "2026-11-18", scope = { version: 2, from: "2026-11-12", to: today, channel: "all" } as const, demo = { demo: true } as const;
const sku = { sku: "SKU-C01", channel: "Trendyol" } as const;
const pins = (tool: ControlTool, path?: ControlPath) => controlParams(tool, { scope, ...path });
function board<T extends ControlTool>(tool: T, path?: ControlPath) {
  const r = readControlSample(tool, path ? pins(tool, path) : new URLSearchParams());
  assert.ok(r.format === "json" && r.view.kind === tool);
  return r.view as Extract<ControlBoard, { kind: T }>;
}
function records(csv: string) {
  const [fields, ...rows] = readCsv(csv, { maxRecords: 90_000 });
  return rows.map((r) => { assert.equal(r.length, fields.length); return Object.fromEntries(fields.map((k, i) => [k, r[i]])); });
}
function csv(tool: ControlTool, path?: ControlPath) {
  const p = pins(tool, path); p.set("format", "csv");
  const r = readControlSample(tool, p); assert.ok(r.format === "csv");
  return r;
}
const file = (kind: LedgerKind, rows: string[], name = `${kind}.csv`) => ({ kind, name, csv: `${ledgerHeaders[kind].join(",")}\n${rows.join("\n")}\n` });
const bookFrom = (...files: ReturnType<typeof file>[]) => openBook(readLedgerPackage(files).rows.map((r) => ({ ...r, version: 1 })));

test("control cuts reject ambiguous pins, unsupported tools' keys, mismatched identity and future dates", () => {
  const invalids = [["close", "version=2"], ["expenses", "format=csv"], ["pulse", "age=7"], ["bridge", "q=a"], ["expenses", "page=2"]] as const;
  for (const [tool, q] of invalids) assert.throws(() => controlOptions(tool, new URLSearchParams(q)), { status: 400 });
  for (const [tool, k, v] of [["pulse", "age", "3"], ["pulse", "through", "2026-11-17"], ["pulse", "through", "2027-02-17"], ["pulse", "proofPage", "2"],
    ["close", "batch", "K-1113"], ["close", "openPage", "0"], ["expenses", "state", "review"], ["expenses", "category", "unknown"], ["bridge", "q", "a\u200bb"],
    ["bridge", "page", "30001"], ["bridge", "from", "2026-08-20"], ["bridge", "from", "2026-11-31"], ["bridge", "from", "2026-11-19"], ["bridge", "through", today]] as const) {
    const p = pins(tool); p.set(k, v); assert.throws(() => controlOptions(tool, p), { status: 400 }, `${tool} ${k}=${v}`);
  }
  for (const key of ["from", "channel", "age", "q"]) {
    const q = pins("pulse", { age: 7, q: "a" }); q.append(key, "ignored"); assert.throws(() => controlOptions("pulse", q), { status: 400 });
  }
  assert.throws(() => board("bridge", { scope: { ...scope, channel: "Hepsiburada" }, sku }), { status: 400 });
  assert.throws(() => board("close", { batch: { id: "NONEXISTENT", channel: "Trendyol" } }), { status: 404 });
  assert.throws(() => board("bridge", { sku: { ...sku, sku: "SKU-C99" } }), { status: 404 });
  assert.throws(() => board("close", { scope: { ...scope, version: 3 } }), { status: 404 });
  assert.throws(() => board("expenses", { scope: { ...scope, to: "2026-11-19" } }), { status: 400 });
  assert.throws(() => board("pulse", { through: "2026-11-19" }), { status: 400 });
  const href = (boundary?: Parameters<typeof controlHref>[1]) => new URL(controlHref("pulse", boundary, { scope, sku, age: 7 }), "https://meridian.example").searchParams;
  assert.equal(analysisMode(href(), undefined, true), "invalid");
  assert.equal(analysisMode(href(demo), "private", true), "demo");
  assert.equal(analysisMode(href({ workspace: "a" }), "b", true), "mismatch");
});

test("close preserves earlier settlement context, two differences, source chains and channel-qualified batch IDs", () => {
  const b = board("close");
  assert.deepEqual([b.profit.result, b.bankInPeriod, b.batchCount, b.stages.consistent, b.foundDays, b.unknownDays], [296100, 333000, 4, 1, 8, 13]);
  const bh = board("close", { batch: { id: "K-1113", channel: "Hepsiburada" } });
  assert.deepEqual([bh.selected?.expected, bh.selected?.posted, bh.selected?.bank, bh.selected?.status], [86000, 86000, 86000, "line_review"]);
  assert.deepEqual(bh.selectedLines.map((l) => l.delta).sort((a, b) => a! - b!), [-1000, 1000]);
  assert.deepEqual(bh.proof.items.filter((r) => r.role === "source").map((r) => r.row.event.id), ["H-C-14", "H-C-16-R"]);
  const tr = board("close", { batch: { id: "K-1113", channel: "Trendyol" } });
  assert.deepEqual([tr.selected?.platformDelta, tr.selected?.bankDelta], [-3000, 0]);
  assert.ok(tr.proof.items.every((r) => r.row.event.channel === "Trendyol"));
  const older = board("close", { batch: { id: "K-1109", channel: "Trendyol" } });
  assert.deepEqual(older.proof.items.map((r) => r.row.event.date), ["2026-11-09", "2026-11-09", "2026-11-12", "2026-11-09"]);
  const web = { id: "K-1116", channel: "Web mağazası" } as const;
  const one = board("close", { scope: { ...scope, version: 1 }, batch: web }), two = board("close", { batch: web });
  assert.deepEqual([one.selected?.bank, one.selected?.bankDelta, one.selected?.status], [null, null, "missing_bank"]);
  assert.deepEqual([two.selected?.bank, two.selected?.bankDelta, two.selected?.status], [0, -48000, "bank_gap"]);
  assert.equal(two.proof.items.find(({ row }) => row.event.id === "BK-W15-ZERO")?.row.version, 2);
  assert.deepEqual([one.profit.missingCostLines, b.profit.missingCostLines], [2, 0]);
});

test("open source rows have separate signs and a full CSV/memo independent of the current page", () => {
  const b = board("close", { openPage: 2, closeFilter: "review" });
  assert.deepEqual(b.allocation, { count: 16, credits: 610000, debits: 123400 });
  assert.equal(b.openItems.items.length, 6); assert.equal(b.items.count, 3);
  const r = csv("close", controlPath(b)); assert.deepEqual(r, csv("close", { ...controlPath(b), openPage: 1, page: 2 }));
  const out = records(r.csv), open = out.filter((r) => r.section === "open_allocation");
  assert.equal(open.length, 16); assert.ok(open.every((r) => r.file && r.record_no && r.record_version && r.assigned_try));
  assert.equal(out.filter((r) => r.section === "batches").length, 3);
  assert.ok(out.every((r) => r.path.includes("demo=1") && !r.path.includes("openPage=")));
  const memo = closeMemo(b, demo); assert.match(memo, /KONTROL-TRY-1/); assert.match(memo, /Dönemi kapatmaz/); assert.match(memo, /₺2\.961,00/); assert.match(memo, /₺3\.330,00/);
  const row = out.find((r) => r.section === "batches" && r.batch_id === "K-1116"); assert.equal(row?.bank_try, "0.00"); assert.equal(row?.bank_delta_try, "-480.00");
});

test("expense atlas nets credits separately, excludes cash-only from profit and provides the exact filtered posting provenance", () => {
  const all = board("expenses"), ads = board("expenses", { category: "advertising" }), cash = board("expenses", { link: "cash_only" });
  assert.deepEqual(all.profit, { count: 19, net: 581400, booked: 588900, credits: 7500, linked: 543900, unassigned: 37500 });
  assert.equal(all.cashOnly.net, 11500); assert.ok(cash.items.items.every((r) => r.impact === null));
  const credit = ads.items.items.find((r) => r.row.event.id === "AD-CREDIT")!;
  assert.deepEqual([credit.row.event.amount, credit.impact, credit.row.origin.row, credit.row.version], [-7500, 7500, 4, 2]);
  assert.equal(board("expenses", { link: "unassigned" }).items.count, 3);
  assert.equal(board("expenses", { q: "katlanir sehpa" }).items.count, 5);
  const allCsv = csv("expenses", { page: 2 }); assert.deepEqual(allCsv, csv("expenses"));
  assert.equal(records(allCsv.csv).filter((r) => r.section === "charges").length, 21);
  const rows = records(csv("expenses", { category: "advertising" }).csv).filter((r) => r.section === "charges");
  assert.deepEqual(rows.map((r) => [r.event_id, r.amount_try, r.impact_try]), [["AD-01", "300.00", "-300.00"], ["AD-CREDIT", "-75.00", "75.00"]]);
  const cogs = records(csv("expenses", { q: "COGS-T-C-12" }).csv).find((r) => r.section === "charges")!;
  assert.deepEqual([cogs.order_id, cogs.sale_id, cogs.sale_file, cogs.sale_record_no], ["K-SHARED", "T-C-12", "kontrol-satis.csv", "8"]);
});

test("bridge closes in exact cents and keeps SKU, refund and observed zero semantics distinct", () => {
  const b = board("bridge", { sku });
  assert.deepEqual([b.before.amount, b.after.amount, b.before.units, b.after.units, b.before.days, b.after.days, b.delta], [700000, 894000, 40, 37, 6, 6, 194000]);
  assert.deepEqual(b.effects.map((r) => r.amount), [-108649, 220649, 54000, 58000, -30000]); assert.equal(b.effects.reduce((n, r) => n + r.amount, 0), b.delta);
  assert.equal(b.driver?.key, "mix"); assert.deepEqual([b.matched, b.entered, b.exited], [4, 3, 1]);
  assert.deepEqual([b.selected?.before.unit, b.selected?.after.unit, b.selected?.mixUnits, b.selected?.priceEffect, b.proof.count], [40000, 43000, 200000, 45000, 4]);
  const otherChannel = b.items.items.find((r) => r.focus.sku === sku.sku && r.focus.channel === "Hepsiburada"); assert.equal(otherChannel?.delta, -14000);
  const zero = b.items.items.find((r) => r.focus.sku === "SKU-C00"); assert.equal(zero?.after.unit, 0); assert.equal(zero?.state, "entered");
  const no = board("bridge", { scope: { ...scope, from: today, channel: "Web mağazası" } });
  assert.equal(no.issue, "no_sales"); assert.equal(no.delta, null); assert.equal(no.before.amount, null); assert.ok(no.items.items.every((r) => r.delta === null));
  const out = records(csv("bridge", { sku }).csv); assert.ok(out.filter((r) => r.section === "evidence").every((r) => r.kind === "sale" && r.record_channel === "Trendyol" && r.gross_try && r.discount_try));
});

test("bridge safely refuses extreme counterfactuals, yet exports true amounts and escapes source text", () => {
  const book = bookFrom(file("sale", [`S0,2026-11-17,Trendyol,O0,L1,SKU1,=Metin,1,999999999.99,0`, `S1,${today},Trendyol,O1,L1,SKU1,=Metin,999999,1.00,0`]));
  const s = { ...scope, version: 1, from: today }, opts = controlOptions("bridge", pins("bridge", { scope: s, sku: { ...sku, sku: "SKU1" } }));
  const ctx = controlContext(opts, 1, today, today), r = controlReport(book, ctx, opts, demo);
  assert.ok(r.format === "json" && r.view.kind === "bridge"); assert.equal(r.view.issue, "range"); assert.equal(r.view.delta, -99999999899); assert.equal(r.view.selected?.priceEffect, null);
  const exp = controlReport(book, ctx, { ...opts, format: "csv" }, demo); assert.ok(exp.format === "csv");
  const rows = records(exp.csv); assert.ok(rows.some((r) => r.label === "'=Metin")); assert.equal(rows.find((r) => r.section === "scope")?.delta_try, "-999999998.99");
});

test("pulse distinguishes young, missing, late and zero COGS while comparing aligned maturity windows", () => {
  const r = board("pulse", { sku });
  assert.deepEqual([r.selected?.before.unitCost, r.selected?.after.unitCost, r.selected?.delta, r.proof.count], [20000, 22500, 2500, 8]);
  assert.deepEqual(r.after.states, { ready: 6, late: 1, missing: 0, pending: 1 }); assert.equal(r.after.unitCost, null);
  const b = r.items.items.find((s) => s.focus.sku === "SKU-C05")!;
  assert.equal(b.after.observed, 16000); assert.equal(b.after.unitCost, null); assert.equal(b.after.states.pending, 1);
  const late = { ...sku, channel: "Hepsiburada" } as const;
  const v1 = board("pulse", { scope: { ...scope, version: 1 }, sku: late }), v2 = board("pulse", { sku: late });
  assert.equal(v1.selected?.after.states.missing, 1); assert.equal(v2.selected?.after.states.late, 1);
  assert.equal(v2.selected?.after.unitCost, null); assert.equal(v2.proof.items.find((r) => r.row.event.id === "COGS-H-C-14")?.state, "outside");
  const noAdvance = board("pulse", { scope: { ...scope, to: "2026-11-16" }, sku: late }), later = board("pulse", { scope: { ...scope, to: "2026-11-16" }, sku: late, through: today });
  assert.equal(noAdvance.selected?.after.states.missing, 1); assert.equal(later.selected?.after.states.late, 1);
  assert.deepEqual(later.scope, noAdvance.scope);
  const zero = r.items.items.find((s) => s.focus.sku === "SKU-C00")!; assert.equal(zero.after.unitCost, 0); assert.equal(zero.state, "unpaired");
  assert.equal(board("pulse", { age: 0 }).items.items.find((s) => s.focus.sku === "SKU-C05")?.state, "review");
  const out = records(csv("pulse", { sku: late }).csv); assert.ok(out.some((r) => r.deadline === "2026-11-16" && r.state === "outside" && r.amount_try === "400.00" && r.record_version === "2"));
});

test("source defaults ignore future uploads and comparison windows never reset on later COGS", () => {
  const book = bookFrom(file("sale", [`S0,2026-11-10,Trendyol,O0,L1,SKU1,Örnek,1,10.00,0`, "S1,2026-11-19,Trendyol,O1,L1,SKU1,Örnek,1,20.00,0"]),
    file("charge", [`C0,${today},Trendyol,S0,cogs,3.00,external`]), file("transfer", ["FUTURE,2026-11-19,Trendyol,B0,1.00"]));
  assert.equal(controlSourceDay(book, "close", today), today); assert.equal(controlSourceDay(book, "expenses", today), today);
  assert.equal(controlSourceDay(book, "bridge", today), "2026-11-10"); assert.equal(controlSourceDay(book, "pulse", today), "2026-11-10");
  assert.equal(controlSourceDay(book, "close", today, "Hepsiburada"), null);
  const edge: LedgerScope = { version: 2, channel: "all", from: "2000-01-01", to: "2000-01-02" };
  assert.equal(board("bridge", { scope: edge }).issue, "boundary");
});

test("bridge rounds a half kuruş once and attributes any rounding remainder to price", () => {
  const b = bookFrom(file("sale", ["S0,2026-11-17,Trendyol,O0,L1,SKU1,Örnek,2,0.01,0", `S1,${today},Trendyol,O1,L1,SKU1,Örnek,1,0.02,0`]));
  const opts = controlOptions("bridge", pins("bridge", { scope: { ...scope, version: 1, from: today }, sku: { ...sku, sku: "SKU1" } }));
  const r = controlReport(b, controlContext(opts, 1, today, today), opts, demo);
  assert.ok(r.format === "json" && r.view.kind === "bridge");
  assert.deepEqual(r.view.effects.map((e) => e.amount), [0, 0, 1, 0, 0]);
  assert.equal(r.view.selected?.priceEffect, 1);
});

test("unpinned pulse observes later bookings without moving the sale range; pinned cutoff stays fixed", () => {
  const b = bookFrom(file("sale", ["S0,2026-11-10,Trendyol,O0,L1,SKU1,Örnek,2,20.00,0"]),
    file("charge", ["C0,2026-11-12,Trendyol,S0,cogs,6.00,external", "C1,2026-11-13,Trendyol,S0,cogs,-6.00,external"]));
  const date = controlSourceDay(b, "pulse", today), live = controlOptions("pulse", new URLSearchParams());
  const ctx = controlContext(live, 1, date, today);
  assert.deepEqual([ctx.scope.to, ctx.through], ["2026-11-10", today]);
  const a = controlReport(b, ctx, live, demo);
  const pinned = controlOptions("pulse", controlParams("pulse", { scope: ctx.scope }));
  const early = controlReport(b, controlContext(pinned, 1, date, today), pinned, demo);
  assert.ok(a.format === "json" && a.view.kind === "pulse" && early.format === "json" && early.view.kind === "pulse");
  assert.deepEqual([a.view.after.unitCost, a.view.after.states.ready, a.view.after.outside], [300, 1, 1]);
  assert.deepEqual([early.view.after.unitCost, early.view.after.states.pending, early.view.after.outside], [null, 1, 0]);
});
