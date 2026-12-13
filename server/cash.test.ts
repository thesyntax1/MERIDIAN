import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { cashCsv } from "../lib/cash/export";
import { cashSampleDue, cashSampleFile, cashSampleSettings } from "../lib/cash/sample";
import { sampleFiles } from "../lib/ledger/sample";
import type { LedgerFile } from "../lib/ledger/model";
import { samplePlanFiles, sampleSettings, sampleStockCsv } from "../lib/replenishment/sample";
import { hash, loginAccount, readSession, registerAccount, type SessionIdentity } from "./auth";
import { changeCase, exportCaseJournal, readBriefing, readCase, readCases } from "./cases";
import { cashView, previewCash, readCashCalendar, saveCash, setCashFocus } from "./cash";
import { embeddedDatabase, type Database } from "./database";
import { postgresTestDatabase } from "./postgres-test-database";
import { opsRules } from "../lib/ops/model";
import { ledgerSignals } from "../lib/ops/findings";
import { planCsv } from "../lib/replenishment/export";
import { migrations } from "./schema";
import { commitLedger, previewLedger, validatedBook } from "./ledger/store";
import { previewStockPlan, readStockPlan, saveStockPlan } from "./stock-plans";
import { saveImport } from "./workspaces";

const password = "cash-test-only-passphrase-123";
const key = "cash_stress:cash:STRESS";
const cashFilter = () => new URLSearchParams({ domain: "cash" });
async function append(db: Database, identity: SessionIdentity, files: LedgerFile[]) {
  const preview = await previewLedger(db, identity, { files });
  return commitLedger(db, identity, { files, ...preview });
}

async function exercise(db: Database) {
  const email = `cash-${randomUUID()}@example.test`;
  const a = (await registerAccount(db, { email, password, name: "Nakit A" })).identity;
  const b = (await registerAccount(db, { email: `cash-${randomUUID()}@example.test`, password, name: "Nakit B" })).identity;
  const empty = await cashView(db, a, null, null);
  assert.deepEqual(empty, { ledgerVersion: 0, inventory: null, choices: [], focus: { id: null, revision: 0 }, history: [], selected: null });
  const starting = await previewCash(db, a, { version: 0, settings: { ...cashSampleSettings, opening: -1275 }, file: null });
  assert.equal(starting.report.calendar[0].stressBalance, -1275);
  assert.equal(starting.report.tracks.base.firstBelow, cashSampleSettings.asOf);
  assert.equal((await cashView(db, a, null, null)).history.length, 0);
  const stock = await saveImport(db, a, { kind: "inventory", name: "cash-stock.csv", csv: sampleStockCsv });
  const stockInput = { inventory: stock.id, files: samplePlanFiles, settings: sampleSettings };
  const planPreview = await previewStockPlan(db, a, stockInput);
  const plan = await saveStockPlan(db, a, { ...stockInput, digest: planPreview.digest });
  const purchase = { plan: plan.plan.receipt.id, due: cashSampleDue };
  const input = { version: 1, settings: cashSampleSettings, file: cashSampleFile, purchase };
  await append(db, a, sampleFiles);
  await assert.rejects(() => previewCash(db, b, { ...input, version: 0 }), { status: 404 });
  await assert.rejects(() => previewCash(db, a, { ...input, purchase: { ...purchase, due: cashSampleSettings.asOf } }), { status: 422 });
  assert.equal((await cashView(db, a, null, purchase.plan)).choices[0].cost, 810_000);
  const first = await previewCash(db, a, input);
  assert.equal(first.report.tracks.stress.gap, 60_000);
  assert.equal((await readCases(db, a, cashFilter())).items.count, 0);
  await assert.rejects(() => saveCash(db, a, { ...input, settings: { ...cashSampleSettings, floor: 0 }, digest: first.digest }), { status: 409 });
  const results = await Promise.all([saveCash(db, a, { ...input, digest: first.digest }), saveCash(db, a, { ...input, digest: first.digest })]);
  assert.equal(results[0].calendar.receipt.id, results[1].calendar.receipt.id);
  assert.equal(results.filter((r) => r.duplicate).length, 1);
  const saved = results[0].calendar, id = saved.receipt.id;
  const bytes = cashCsv(saved.report, "daily", saved);
  assert.match(bytes, /1400\.00,0,1/);
  assert.equal((await cashView(db, a, null, null)).focus.id, null);
  assert.equal((await readCases(db, a, cashFilter())).items.count, 0);
  await assert.rejects(() => readCashCalendar(db, b, id), { status: 404 });
  await assert.rejects(() => setCashFocus(db, b, { scenario: id, revision: 0 }), { status: 404 });
  const focused = await setCashFocus(db, a, { scenario: id, revision: 0 });
  assert.deepEqual(focused, { id, revision: 1 });
  assert.deepEqual(await setCashFocus(db, a, { scenario: id, revision: 0 }), focused);
  await assert.rejects(() => setCashFocus(db, a, { scenario: null, revision: 0 }), { status: 409 });
  const queue = await readCases(db, a, cashFilter());
  assert.equal(queue.items.count, 2);
  assert.equal(queue.sources.cash?.fresh, true);
  const followed = await readBriefing(db, a);
  assert.deepEqual(followed.sources.cash, queue.sources.cash);
  assert.equal(followed.activeByDomain.cash, 2);
  const detail = await readCase(db, a, key);
  assert.equal(detail.item.finding.metric?.value, 60_000);
  assert.deepEqual(detail.item.finding.source, { type: "cashCalendar", id, asOf: "2026-11-18", date: "2026-11-23" });
  const note = "Gecikme varsayımı ve sepet vadesi kontrol edilecek.";
  await changeCase(db, a, { key, requestId: randomUUID(), status: "investigating", note, revision: detail.item.revision, fingerprint: detail.item.fingerprint });
  const digest = first.digest;
  const reformat = { ...input, file: { name: "takvim-copy.csv", csv: cashSampleFile.csv.trimEnd().split("\n").map((line, index, all) => index === 0 ? line : all[all.length - index]).join("\r\n") + "\r\n" } };
  const reformatted = await previewCash(db, a, reformat);
  assert.notEqual(reformatted.digest, digest);
  assert.equal((await saveCash(db, a, { ...reformat, digest: reformatted.digest })).duplicate, true);
  assert.match(await exportCaseJournal(db, a, key), new RegExp(id));
  const alternative = { ...input, settings: { ...cashSampleSettings, delay: 0, rate: 100 } };
  const second = await previewCash(db, a, alternative);
  const alternate = await saveCash(db, a, { ...alternative, digest: second.digest });
  assert.equal((await cashView(db, a, null, null)).focus.id, id, "saved what-if must not replace monitoring");
  const switched = await setCashFocus(db, a, { scenario: alternate.calendar.receipt.id, revision: 1 });
  assert.equal(switched.revision, 2);
  assert.equal((await readCase(db, a, key)).item.status, "retired");
  assert.equal((await readCase(db, a, key)).events[0].note, note);
  assert.equal((await setCashFocus(db, a, { scenario: id, revision: 2 })).revision, 3);
  assert.equal((await readCase(db, a, key)).item.status, "investigating");

  const stale = { ...input, settings: { ...cashSampleSettings, opening: 999_999 } };
  const staleReport = await previewCash(db, a, stale);
  await append(db, a, [{ kind: "transfer", name: "later-bank.csv", csv: "event_id,date,channel,batch_id,amount\nC-OFFSET-02,2026-11-19,Trendyol,TY-1117-C,150.00\n" }]);
  const staleQueue = await readCases(db, a, cashFilter());
  assert.equal(staleQueue.sources.cash?.fresh, false);
  assert.equal(staleQueue.items.count, 0);
  const staleBrief = await readBriefing(db, a);
  assert.deepEqual(staleBrief.sources.cash, staleQueue.sources.cash);
  assert.ok(staleBrief.priorities.every((item) => item.domain !== "cash"));
  assert.equal(staleBrief.activeByDomain.cash, 0);
  assert.equal(staleBrief.decisions[0].key, key);
  await assert.rejects(() => saveCash(db, a, { ...stale, digest: staleReport.digest }), { status: 409 });
  await assert.rejects(() => previewCash(db, a, input), { status: 409 });
  assert.equal((await saveCash(db, a, { ...input, digest })).duplicate, true);
  const historical = { ...input, version: 2, purchase: null };
  const historicalPreview = await previewCash(db, a, historical);
  assert.equal(historicalPreview.report.ledger.futureBankRows, 1);
  const h = await saveCash(db, a, { ...historical, digest: historicalPreview.digest });
  await assert.rejects(() => setCashFocus(db, a, { scenario: h.calendar.receipt.id, revision: 3 }), { status: 409 });
  const current = { ...input, version: 2, settings: { ...input.settings, asOf: "2026-11-19" } };
  const pending = await previewCash(db, a, current);
  assert.equal(pending.report.rows.find((x) => x.line.id === "BANK-01")?.state, "fully_received");
  await saveImport(db, a, { kind: "inventory", name: "updated-stock.csv", csv: sampleStockCsv.replace("Termosu,5,", "Termosu,50,") });
  await assert.rejects(() => saveCash(db, a, { ...current, digest: pending.digest }), { status: 409 });
  assert.equal((await cashView(db, a, null, purchase.plan)).choices.length, 0);
  const pinned = await readCashCalendar(db, a, id);
  assert.equal(cashCsv(pinned.report, "daily", pinned), bytes);
  assert.equal((await readCases(db, b, cashFilter())).items.count, 0);
  return { email, id, bytes };
}

test("cash scenarios, explicit focus, frozen basis and stale-source guards survive PGlite restart", async () => {
  const dir = await mkdtemp(join(tmpdir(), "meridian-cash-"));
  let db: Database | undefined;
  try {
    db = await embeddedDatabase(dir);
    const { email, id, bytes } = await exercise(db);
    await db.close(); db = await embeddedDatabase(dir);
    const { identity } = await loginAccount(db, { email, password });
    const view = await cashView(db, identity, id, null);
    assert.equal(view.focus.id, id);
    assert.equal(view.selected && cashCsv(view.selected.report, "daily", view.selected), bytes);
    assert.equal((await readCase(db, identity, key)).item.status, "retired");
  } finally { try { await db?.close(); } finally { await rm(dir, { recursive: true, force: true }); } }
});

test("cash calendar idempotence, monitoring CAS and tenant constraints also work on native PostgreSQL", { skip: !process.env.MERIDIAN_TEST_DATABASE_URL }, async () => {
  const db = await postgresTestDatabase(process.env.MERIDIAN_TEST_DATABASE_URL!);
  try { await exercise(db); } finally { await db.close(); }
});


test("schema v4 upgrades a populated v3 file without replacing plans or decisions", async () => {
  const dir = await mkdtemp(join(tmpdir(), "meridian-v3-to-v4-"));
  let db: Database | undefined;
  const gap = "statement_gap:ty:TY-1114-A";
  try {
    const old = new PGlite(dir);
    const legacy: Database = {
      query: (sql, args) => old.query(sql, args), exec: (sql) => old.exec(sql), close: () => old.close(),
      transaction: (fn) => old.transaction((tx) => fn({ query: (sql, args) => tx.query(sql, args), exec: (sql) => tx.exec(sql) })),
    };
    let token: string, planId: string, pinned: string;
    try {
      await old.waitReady;
      for (const { version, sql } of migrations) if (version <= 3) await old.exec(sql);
      await old.exec("CREATE TABLE meridian.schema_versions (version integer PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now()); INSERT INTO meridian.schema_versions (version) VALUES (1), (2), (3)");
      const account = await registerAccount(legacy, { email: "upgrade-v3@example.test", password, name: "V3 pilot" });
      token = account.token;
      const identity = account.identity;
      const inventory = await saveImport(legacy, identity, { kind: "inventory", name: "v3-stock.csv", csv: sampleStockCsv });
      const body = { inventory: inventory.id, files: samplePlanFiles, settings: sampleSettings };
      const preview = await previewStockPlan(legacy, identity, body);
      const { plan } = await saveStockPlan(legacy, identity, { ...body, digest: preview.digest });
      planId = plan.receipt.id; pinned = planCsv(plan);
      await append(legacy, identity, sampleFiles);
      const signal = ledgerSignals(await validatedBook(legacy, identity, 1), 1).find(({ finding }) => finding.key === gap)!;
      const fingerprint = hash(JSON.stringify([opsRules, gap, signal.material]));
      await legacy.query(`INSERT INTO meridian.case_events (workspace_id, case_key, revision, request_id, account_id, command_digest, fingerprint, from_status, status, note, finding)
        VALUES ($1,$2,1,$3,$4,$5,$6,'open','investigating','V3 tarihli inceleme notu.',$7::jsonb)`, [identity.workspace.id, gap, randomUUID(), identity.accountId, hash("v3-operation"), fingerprint, JSON.stringify(signal.finding)]);
    } finally { await old.close(); }
    db = await embeddedDatabase(dir);
    const identity = (await readSession(db, token!))!;
    assert.ok(identity);
    const detail = await readCase(db, identity, gap);
    assert.equal(detail.item.status, "investigating");
    assert.equal(detail.events[0].note, "V3 tarihli inceleme notu.");
    assert.equal(planCsv(await readStockPlan(db, identity, planId!)), pinned!);
    assert.equal((await cashView(db, identity, null, planId!)).choices[0].cost, 810_000);
    assert.deepEqual((await db.query("SELECT version FROM meridian.schema_versions ORDER BY version")).rows, migrations.map(({ version }) => ({ version })));
  } finally { try { await db?.close(); } finally { await rm(dir, { recursive: true, force: true }); } }
});
