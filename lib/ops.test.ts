import assert from "node:assert/strict";
import { test } from "node:test";
import { openBook } from "./ledger/book";
import { readLedgerPackage } from "./ledger/input";
import { sampleFiles } from "./ledger/sample";
import type { StoredRow } from "./ledger/model";
import { ledgerSignals, stockSignals } from "./ops/findings";
import { caseKeyPattern, type CaseEvent } from "./ops/model";
import { liveCase, queue } from "./ops/queue";
import { parsePlanFiles } from "./replenishment/input";
import { buildStockPlan } from "./replenishment/plan";
import { sampleStock, sampleStockDate, sampleSettings, samplePlanFiles } from "./replenishment/sample";

const rows = readLedgerPackage(sampleFiles).rows.map((row) => ({ ...row, version: 1 }));
const sample = openBook(rows);
const ref = "statement_gap:ty:TY-1114-A";

test("finance findings keep signed phases independent and never value missing bank data as loss", () => {
  const items = ledgerSignals(sample, 1).map(({ finding }) => finding);
  assert(items.every((x) => caseKeyPattern.test(x.key)));
  assert.equal(items.find((x) => x.key === ref)?.metric?.value, -1690);
  assert.equal(items.find((x) => x.key === "bank_gap:ty:TY-1114-A")?.metric?.value, -400);
  const missing = items.find((x) => x.key === "bank_evidence:ty:TY-1117-C");
  assert(missing && missing.metric === null);
  assert.equal(items.some((x) => x.key.includes("TY-1118-Z")), false);
});

test("ledger anchors change with head but matching case proof is stable across unrelated ingestion", () => {
  const extra: StoredRow = { version: 2, origin: { file: "bank.csv", row: 2 }, event: { kind: "transfer", id: "EXT-01", date: "2026-11-19", channel: "Trendyol", batchId: "TY-1117-C", amount: 15000 } };
  const old = ledgerSignals(sample, 1).find((x) => x.finding.key === ref)!;
  const next = ledgerSignals(openBook([...rows, extra]), 2).find((x) => x.finding.key === ref)!;
  assert.deepEqual(old.material, next.material);
  assert.notDeepEqual(old.finding.source, next.finding.source);
  const adjust: StoredRow = { version: 2, origin: extra.origin, event: { kind: "statement", id: "ST-EXT", date: "2026-11-18", channel: "Trendyol", batchId: "TY-1114-A", amount: 1 } };
  const corrected = ledgerSignals(openBook([...rows, adjust]), 2).find((x) => x.finding.key === ref)!;
  assert.notDeepEqual(old.material, corrected.material);
});

test("case queue reopens only changed evidence, preserves historical state, and excludes retired records from active", () => {
  const finance = ledgerSignals(sample, 1).find((x) => x.finding.key === ref)!.finding;
  const event: CaseEvent = { finding: finance, fingerprint: "basis-a", revision: 4, status: "resolved", from: "waiting", actor: "test@example.test", note: "Kaydedildi", createdAt: "2026-11-18T10:00:00Z" };
  assert.equal(liveCase({ finding: finance, fingerprint: "basis-a" }, event).status, "resolved");
  assert.equal(liveCase({ finding: finance, fingerprint: "basis-b" }, event).status, "open");
  assert.equal(liveCase({ finding: finance, fingerprint: "basis-b" }, event).revision, 4);
  assert.equal(event.status, "resolved");
  const sources = { ledgerVersion: 2, ledgerCut: null, stock: null, hasStockSnapshot: false };
  const active = queue([], [event], sources, { filter: "active", domain: "all", page: 1 });
  assert.equal(active.items.count, 0); assert.equal(active.counts.retired, 1);
  assert.equal(queue([], [event], sources, { filter: "retired", domain: "finance", page: 1 }).items.items[0].finding.source.type, "ledgerBatch");
});

test("stock signal distinguishes early stock gaps, budget gaps, censored data and overdue inbound", () => {
  const p = buildStockPlan(sampleStock, sampleStockDate, parsePlanFiles(samplePlanFiles, new Set(sampleStock.map((s) => s.sku)), sampleStockDate).inputs, sampleSettings);
  const a = stockSignals(p, "plan");
  assert.equal(a.length, 9);
  assert.equal(a.find((x) => x.finding.key === "early_stock:stock:SKU-101")?.finding.metric?.value, 9);
  assert.equal(a.find((x) => x.finding.key === "basket_gap:stock:SKU-101")?.finding.metric?.value, 22);
  assert.equal(a.find((x) => x.finding.key === "late_incoming:stock:SKU-201")?.finding.metric?.value, 20);
  assert.equal(a.find((x) => x.finding.key === "stock_coverage:stock:SKU-301")?.finding.metric?.value, 1);
});

test("decision journal preserves locked source version and neutralizes formula-like notes", async () => {
  const { caseJournal } = await import("./ops/export");
  const { readCsv } = await import("./csv");
  const finding = ledgerSignals(sample, 1).find((x) => x.finding.key === ref)!.finding;
  const base: CaseEvent = { finding, fingerprint: "proof", revision: 1, status: "investigating", from: "open", actor: "test@example.test", note: '=SUM(1,2) "test"', createdAt: "2026-11-18T10:00:00Z" };
  const [head, first, second] = readCsv(caseJournal([{ ...base, from: "investigating", status: "resolved", revision: 2 }, base]));
  assert.equal(first[head.indexOf("revision")], "1");
  assert.equal(second[head.indexOf("revision")], "2");
  assert.equal(first[head.indexOf("note")], `'${base.note}`);
  assert.equal(first[head.indexOf("source_channel")], "Trendyol");
  assert.equal(first[head.indexOf("ledger_version")], "1");
  assert.equal(first[head.indexOf("metric_value")], "-16.90");
});
