import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import type { LedgerFile } from "../lib/ledger/model";
import { sampleFiles } from "../lib/ledger/sample";
import { samplePlanFiles, sampleSettings, sampleStockCsv } from "../lib/replenishment/sample";
import { comparePlans } from "../lib/replenishment/compare";
import { planCsv } from "../lib/replenishment/export";
import { loginAccount, readSession, registerAccount, type SessionIdentity } from "./auth";
import { changeCase, exportCaseJournal, readBriefing, readCase, readCases } from "./cases";
import { embeddedDatabase, type Database } from "./database";
import { postgresTestDatabase } from "./postgres-test-database";
import { exportLedger } from "./ledger/reports";
import { migrations } from "./schema";
import { commitLedger, previewLedger } from "./ledger/store";
import { latestStockPlan, planningView, previewStockPlan, readStockPlan, saveStockPlan } from "./stock-plans";
import { saveImport } from "./workspaces";

const password = "test-only-operations-password";
const aGap = "statement_gap:ty:TY-1114-A";
const aBank = "bank_gap:ty:TY-1114-A";
const early = "early_stock:stock:SKU-101";
const request = (info: Awaited<ReturnType<typeof readCase>>, status: string, note: string) => ({
  key: info.item.finding.key, fingerprint: info.item.fingerprint, revision: info.item.revision, status, note, requestId: randomUUID(),
});
async function append(db: Database, identity: SessionIdentity, files: LedgerFile[]) {
  const preview = await previewLedger(db, identity, { files });
  return commitLedger(db, identity, { files, ...preview });
}

async function exercise(db: Database) {
  const email = `ops-a-${randomUUID()}@example.test`;
  const a = (await registerAccount(db, { email, password, name: "Operasyon A" })).identity;
  const b = (await registerAccount(db, { email: `ops-b-${randomUUID()}@example.test`, password, name: "Operasyon B" })).identity;
  const empty = await readCases(db, a, new URLSearchParams());
  assert.equal(empty.items.count, 0);
  assert.equal(empty.sources.ledgerVersion, 0);
  const firstRead = await readBriefing(db, a);
  assert.deepEqual(firstRead.counts, { ...empty.counts, active: 0 });
  assert.deepEqual(firstRead.sources, empty.sources);
  assert.deepEqual(firstRead.priorities, []);
  assert.deepEqual(firstRead.decisions, []);
  assert.match(firstRead.asOf, /^\d{4}-\d{2}-\d{2}$/);
  assert.equal(new Date(firstRead.observedAt!).toISOString(), firstRead.observedAt);
  const inventory = await saveImport(db, a, { kind: "inventory", name: "stock-v1.csv", csv: sampleStockCsv });
  const input = { inventory: inventory.id, files: samplePlanFiles, settings: sampleSettings };
  await assert.rejects(() => previewStockPlan(db, b, input), { status: 404 });
  const first = await previewStockPlan(db, a, input);
  assert.equal(first.report.totals.spend, 810000);
  assert.equal((await planningView(db, a, null)).history.length, 0);
  assert.equal((await readCases(db, a, new URLSearchParams())).items.count, 0);
  await assert.rejects(() => saveStockPlan(db, a, { ...input, settings: { ...sampleSettings, budget: 1 }, digest: first.digest }), { status: 409 });
  const [p1, p2] = await Promise.all([saveStockPlan(db, a, { ...input, digest: first.digest }), saveStockPlan(db, a, { ...input, digest: first.digest })]);
  assert.equal(p1.plan.receipt.id, p2.plan.receipt.id);
  assert.notEqual(p1.duplicate, p2.duplicate);
  const planId = p1.plan.receipt.id;
  assert.equal((await planningView(db, a, planId)).selected?.report.totals.remaining, 90000);
  assert.equal((await planningView(db, b, null)).history.length, 0);
  await assert.rejects(() => readStockPlan(db, b, planId), { status: 404 });
  const export1 = planCsv(await readStockPlan(db, a, planId));
  assert.match(export1, /8100\.00/);
  assert.ok(export1.includes(planId));
  const equivalent = { ...input, files: samplePlanFiles.map(({ csv, ...file }) => ({ ...file, name: `reformat-${file.name}`, csv: csv.replaceAll("\n", "\r\n") })) };
  const equivalentPreview = await previewStockPlan(db, a, equivalent);
  assert.notEqual(equivalentPreview.digest, first.digest);
  assert.equal((await saveStockPlan(db, a, { ...equivalent, digest: equivalentPreview.digest })).duplicate, true);
  assert.equal(equivalentPreview.dataDigest, first.dataDigest);
  const pref = await previewStockPlan(db, a, { ...input, settings: { ...sampleSettings, budget: 450_000 } });
  const comparison = comparePlans(first, pref);
  assert.equal(comparison?.cashChange, -405000);
  assert.equal(comparison?.rows[0]?.aQty, 36); assert.equal(comparison?.rows[0]?.bQty, 18);
  assert.equal(comparison?.rows[0]?.openChange, 18); assert.equal(comparison?.rows[0]?.earlyChange, 0);
  const changedInput = await previewStockPlan(db, a, { ...input, files: samplePlanFiles.filter((f) => f.kind !== "incoming") });
  assert.equal(comparePlans(first, changedInput), null);
  assert.equal((await planningView(db, a, null)).history.length, 1);

  await append(db, a, sampleFiles);
  const combined = await readCases(db, a, new URLSearchParams());
  assert.equal(combined.items.count, 15);
  assert.equal(combined.counts.critical, 1);
  assert.equal((await readCases(db, a, new URLSearchParams({ domain: "finance" }))).items.count, 6);
  assert.equal((await readCases(db, b, new URLSearchParams())).items.count, 0);
  assert.equal(combined.items.items[0].finding.key, early);
  const before = await readBriefing(db, a);
  assert.deepEqual(before.sources, combined.sources);
  assert.equal(before.counts.active, 15);
  assert.equal(before.counts.critical, 1);
  assert.deepEqual(before.priorities.map((row) => row.key), combined.items.items.slice(0, 5).map((row) => row.finding.key));
  const gap = await readCase(db, a, aGap), bank = await readCase(db, a, aBank);
  assert.equal(gap.item.finding.metric?.value, -1690);
  assert.equal(bank.item.finding.metric?.value, -400);
  const start = request(gap, "investigating", "İade ve komisyon satırları kontrol ediliyor.");
  await assert.rejects(() => changeCase(db, b, start), { status: 404 });
  const results = await Promise.all([changeCase(db, a, start), changeCase(db, a, start)]);
  assert.equal(results.filter((r) => r.duplicate).length, 1);
  assert.equal((await readCase(db, a, aGap)).events.length, 1);
  await assert.rejects(() => changeCase(db, a, { ...start, note: "Başka açıklama." }), { status: 409 });
  await assert.rejects(() => changeCase(db, a, { ...start, requestId: randomUUID() }), { status: 409 });
  const open = await readCase(db, a, aGap);
  assert.equal(open.item.status, "investigating");
  const closed = await changeCase(db, a, request(open, "resolved", "İlk belge seti için satırlar teyit edildi."));
  assert.equal(closed.event.revision, 2);
  await assert.rejects(() => changeCase(db, a, request({ ...open, item: { ...open.item, revision: 2 } }, "waiting", "Geçersiz geçiş örneği.")), { status: 409 });
  await assert.rejects(() => readCase(db, b, aGap), { status: 404 });
  await assert.rejects(() => exportCaseJournal(db, b, aGap), { status: 404 });
  assert.match(await exportCaseJournal(db, a, aGap), /kaydedildi|teyit edildi/);
  await changeCase(db, a, request(bank, "waiting", "İkinci banka dekontu gelmedi."));
  await changeCase(db, a, request(await readCase(db, a, early), "investigating", "Tedarikçiden teslim tarihi istendi."));

  await append(db, a, [{ kind: "transfer", name: "bank-credit.csv", csv: "event_id,date,channel,batch_id,amount\nB-CREDIT,2026-11-18,Trendyol,TY-1114-A,4.00\n" }]);
  const unchanged = await readCase(db, a, aGap);
  assert.equal(unchanged.item.status, "resolved"); assert.equal(unchanged.item.evidenceChanged, false);
  assert.equal(unchanged.item.finding.source.type === "ledgerBatch" && unchanged.item.finding.source.version, 2);
  assert.equal((await readCase(db, a, aBank)).item.status, "retired");
  assert.equal((await readCases(db, a, new URLSearchParams({ filter: "resolved" }))).items.count, 1);
  const after = await readBriefing(db, a);
  assert.equal(after.counts.retired, 1);
  assert.equal(after.counts.resolved, 1);
  assert.equal(after.counts.active, 13);
  assert.equal(after.priorities[0].status, "investigating");
  assert.equal(after.priorities.some((item) => item.key === aGap || item.key === aBank), false);
  assert.deepEqual(after.decisions.map(({ key, status, revision }) => [key, status, revision]),
    [[early, "investigating", 1], [aBank, "waiting", 1], [aGap, "resolved", 2], [aGap, "investigating", 1]]);
  assert.deepEqual(Object.keys(after.decisions[0]).sort(), ["createdAt", "domain", "key", "revision", "status", "subject", "title"]);
  assert.doesNotMatch(JSON.stringify(after), /teslim tarihi istendi|example\.test/);
  await append(db, a, [{ kind: "statement", name: "late-fee.csv", csv: "event_id,date,channel,batch_id,source_kind,source_id,amount\nST-CREDIT,2026-11-18,Trendyol,TY-1114-A,,,0.01\n" }]);
  const changed = await readCase(db, a, aGap);
  assert.equal(changed.item.status, "open"); assert.equal(changed.item.evidenceChanged, true); assert.equal(changed.events.length, 2);
  assert.equal(changed.item.finding.metric?.value, -1689);
  assert.equal(changed.events[0].finding.source.type === "ledgerBatch" && changed.events[0].finding.source.version, 1);
  await assert.rejects(() => changeCase(db, a, request(unchanged, "open", "Eski dayanakla işlem.")), { status: 409 });

  const candidate = { ...input, settings: { ...sampleSettings, budget: 42_000 } };
  const stalePreview = await previewStockPlan(db, a, candidate);
  await saveImport(db, a, { kind: "inventory", name: "stock-v2.csv", csv: sampleStockCsv.replace("Termosu,5,", "Termosu,50,") });
  const staleQueue = await readCases(db, a, new URLSearchParams({ domain: "stock" }));
  assert.equal(staleQueue.items.count, 0);
  assert.equal(staleQueue.sources.stock?.fresh, false);
  assert.equal((await readCase(db, a, early)).item.status, "retired");
  const aging = await readBriefing(db, a);
  assert.deepEqual(aging.sources.stock, staleQueue.sources.stock);
  assert.equal(aging.sources.ledgerVersion, 3);
  assert.equal(aging.priorities.find((row) => row.key === aGap)?.evidenceChanged, true);
  assert.equal(aging.priorities.some((row) => row.domain === "stock"), false);
  assert.equal(aging.decisions[0].key, early, "a retired finding remains in decision history");
  const separated = await readBriefing(db, b);
  assert.deepEqual(separated.sources, firstRead.sources);
  assert.deepEqual(separated.counts, firstRead.counts);
  assert.deepEqual(separated.priorities, []);
  assert.deepEqual(separated.decisions, []);
  await assert.rejects(() => saveStockPlan(db, a, { ...candidate, digest: stalePreview.digest }), { status: 409 });
  assert.equal((await latestStockPlan(db, a))?.receipt.id, planId);
  assert.equal((await saveStockPlan(db, a, { ...input, digest: first.digest })).duplicate, true);
  assert.equal(planCsv(await readStockPlan(db, a, planId)), export1);
  return { email, planId };
}

test("durable plan revisions and evidence cases survive restart and enforce workflow/tenant boundaries", async () => {
  const dir = await mkdtemp(join(tmpdir(), "meridian-ops-"));
  let db: Database | undefined;
  try {
    db = await embeddedDatabase(dir);
    const { email, planId } = await exercise(db);
    await db.close(); db = undefined;
    db = await embeddedDatabase(dir);
    const { identity } = await loginAccount(db, { email, password });
    assert.equal((await readStockPlan(db, identity, planId)).report.totals.spend, 810000);
    assert.equal((await readCase(db, identity, aGap)).item.evidenceChanged, true);
    assert.equal((await readCase(db, identity, early)).events[0].note, "Tedarikçiden teslim tarihi istendi.");
  } finally { try { await db?.close(); } finally { await rm(dir, { force: true, recursive: true }); } }
});

test("native PostgreSQL enforces plan idempotence and case transitions with new source versions", { skip: !process.env.MERIDIAN_TEST_DATABASE_URL }, async () => {
  const db = await postgresTestDatabase(process.env.MERIDIAN_TEST_DATABASE_URL!);
  try { await exercise(db); } finally { await db.close(); }
});


test("schema v3 upgrades a populated v2 ledger with byte-identical historical exports", async () => {
  const dir = await mkdtemp(join(tmpdir(), "meridian-ops-v2-"));
  let db: Database | undefined;
  try {
    const old = new PGlite(dir);
    const legacy: Database = {
      query: (sql, params) => old.query(sql, params), exec: (sql) => old.exec(sql), close: () => old.close(),
      transaction: (work) => old.transaction((tx) => work({ query: (sql, params) => tx.query(sql, params), exec: (sql) => tx.exec(sql) })),
    };
    const scope = new URLSearchParams({ report: "evidence", version: "1", from: "2026-11-06", to: "2026-11-18", channel: "Trendyol", batch: "TY-1114-A", batchChannel: "Trendyol" });
    let token: string, before: string;
    try {
      await old.waitReady;
      for (const { version, sql } of migrations) if (version < 3) await old.exec(sql);
      await old.exec("CREATE TABLE meridian.schema_versions (version integer PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now()); INSERT INTO meridian.schema_versions (version) VALUES (1), (2)");
      const account = await registerAccount(legacy, { email: "old-v2@example.test", password, name: "Önceki pilot" });
      token = account.token;
      await append(legacy, account.identity, sampleFiles);
      before = (await exportLedger(legacy, account.identity, scope)).text;
    } finally { await old.close(); }
    db = await embeddedDatabase(dir);
    const session = (await readSession(db, token!))!;
    assert.ok(session);
    assert.equal((await exportLedger(db, session, scope)).text, before!);
    assert.equal((await readCases(db, session, new URLSearchParams())).items.count, 6);
    assert.equal((await readCase(db, session, aGap)).item.finding.metric?.value, -1690);
    assert.deepEqual((await db.query("SELECT version FROM meridian.schema_versions ORDER BY version")).rows, migrations.map(({ version }) => ({ version })));
  } finally { try { await db?.close(); } finally { await rm(dir, { force: true, recursive: true }); } }
});
