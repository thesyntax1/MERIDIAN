import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { priceRules, samplePriceInput } from "../lib/decision/price";
import { sampleFiles } from "../lib/ledger/sample";
import { trialCsv } from "../lib/trials/export";
import { trialLimits } from "../lib/trials/model";
import { readSession, registerAccount, type SessionIdentity } from "./auth";
import { embeddedDatabase, type Database } from "./database";
import { postgresTestDatabase } from "./postgres-test-database";
import { exportLedger } from "./ledger/reports";
import { commitLedger, ledgerHead, ledgerRows, previewLedger } from "./ledger/store";
import { migrations } from "./schema";
import { changeTrial, createTrial, readTrialBoard, readTrialDetail } from "./trials";

const secret = "trial-test-only-passphrase";
const today = "2026-11-18", cut = () => new URLSearchParams({ report: "profit", version: "1", channel: "Trendyol", from: "2026-11-06", to: "2026-11-18" });
const seed = (sku = "SKU-T01", start = "2026-11-12") => ({ action: "create", requestId: randomUUID(), title: `${sku} fiyat kararı`, hypothesis: "Fiyat ve iade kayıtlarını varsayımdan ayrı incele.", start,
  basis: { version: 1, channel: "Trendyol", sku, from: "2026-11-06", to: "2026-11-11" }, plan: { rules: priceRules, input: samplePriceInput, choice: "b" } });
const command = (trial: string, revision: number, action: string, note = "Kayıt kapsamını inceledim.") => ({ trial, revision, action, note, requestId: randomUUID() });
const measure = (id: string, revision: number, expectedVersion: number) => ({ ...command(id, revision, "measure"), expectedVersion, confirmCoverage: true });
const add = async (db: Database, a: SessionIdentity, files: typeof sampleFiles) => commitLedger(db, a, { files, ...(await previewLedger(db, a, { files })) });
const register = (db: Database) => registerAccount(db, { email: `trial-${randomUUID()}@example.test`, name: "Karar defteri kontrolü", password: secret });

async function exercise(db: Database) {
  const { identity: a, token } = await register(db);
  const { identity: b } = await register(db);
  const input = seed();
  await assert.rejects(() => createTrial(db, a, input, today), { status: 404 });
  const v1 = await add(db, a, sampleFiles);
  assert.equal(v1.version, 1);
  const original = (await exportLedger(db, a, cut())).text;
  await assert.rejects(() => createTrial(db, a, input, "2026-11-10"), { status: 400 });
  await assert.rejects(() => createTrial(db, a, seed("SKU-MISSING"), today), { status: 404 });
  await assert.rejects(() => createTrial(db, a, { ...seed(), basis: { ...input.basis, channel: "Hepsiburada" } }, today), { status: 404 });
  await assert.rejects(() => createTrial(db, b, input, today), { status: 404 });

  const copies = await Promise.all([createTrial(db, a, input, today), createTrial(db, a, input, today)]);
  assert.equal(copies.filter((x) => x.replay).length, 1);
  const id = copies[0].id;
  assert.ok(copies.every((x) => x.id === id && x.revision === 1));
  assert.equal((await readTrialBoard(db, a, new URLSearchParams(), today)).counts.draft, 1);
  assert.equal((await readTrialBoard(db, b, new URLSearchParams(), today)).counts.all, 0);
  await assert.rejects(() => createTrial(db, a, { ...input, title: "Bu bir farklı karar" }, today), { status: 409 });
  await assert.rejects(() => readTrialDetail(db, b, id, today), { status: 404 });
  await assert.rejects(() => changeTrial(db, b, command(id, 1, "start"), today), { status: 404 });
  await assert.rejects(() => changeTrial(db, a, measure(id, 1, 1), today), { status: 409 });
  const draft = await readTrialDetail(db, a, id, today);
  assert.equal(draft.status, "draft");
  assert.deepEqual(draft.record.plan, input.plan);
  assert.deepEqual(draft.record.basis, input.basis);
  assert.equal(draft.record.baseline.result, 49825);
  assert.equal(draft.record.model.b?.quantities.base.earnings, 16800);
  assert.equal(Object.hasOwn(draft.record, "basisDigest"), false);

  const started = command(id, 1, "start", "Ürün kararını takip et.");
  assert.deepEqual(await changeTrial(db, a, started, today), { id, revision: 2, replay: false });
  assert.deepEqual(await changeTrial(db, a, started, today), { id, revision: 2, replay: true });
  await assert.rejects(() => changeTrial(db, a, { ...started, note: "Aynı anahtar, farklı komut." }, today), { status: 409 });
  await assert.rejects(() => changeTrial(db, a, command(id, 2, "start"), today), { status: 409 });
  const race = await Promise.allSettled([changeTrial(db, a, command(id, 2, "note", "İlk eşzamanlı not."), today),
    changeTrial(db, a, command(id, 2, "note", "İkinci eşzamanlı not."), today)]);
  assert.equal(race.filter((r) => r.status === "fulfilled").length, 1);
  assert.equal(race.find((r) => r.status === "rejected")?.reason.status, 409);
  const early = await readTrialDetail(db, a, id, "2026-11-17");
  assert.equal(early.status, "tracking");
  assert.deepEqual(early.review, { state: "window_open" });
  assert.equal(early.revision, 3);
  assert.equal(early.events.length, 3);
  assert.deepEqual(early.record, draft.record, "journal leaves the plan untouched");
  await assert.rejects(() => changeTrial(db, a, measure(id, 3, 1), "2026-11-17"), { status: 409 });
  const beforeBank = await readTrialDetail(db, a, id, today);
  assert.equal(beforeBank.review?.state, "ready");
  assert.equal((await readTrialBoard(db, a, new URLSearchParams("filter=due"), today)).entries.items[0].id, id);
  assert.equal(await ledgerHead(db, a), 1, "journal actions never append finance imports");

  const bank = await add(db, a, [{ kind: "transfer", name: "trial-bank.csv", csv: "event_id,date,channel,batch_id,amount\nTRIAL-BANK,2026-11-18,Trendyol,TY-1117-C,150.00\n" }]);
  assert.equal(bank.version, 2);
  await assert.rejects(() => changeTrial(db, a, measure(id, 3, 1), today), { status: 409 });
  await assert.rejects(() => changeTrial(db, a, { ...measure(id, 3, 2), confirmCoverage: false }, today), { status: 400 });
  const ready = await readTrialDetail(db, a, id, today);
  assert.ok(ready.review?.state === "ready");
  assert.equal(ready.review.preview.comparison, "observed");
  assert.equal(ready.review.preview.delta, -52390);
  assert.equal(ready.review.preview.version, 2);
  assert.ok(ready.events.every((e) => !e.measurement));
  const freeze = measure(id, 3, 2);
  assert.deepEqual(await changeTrial(db, a, freeze, today), { id, revision: 4, replay: false });
  const frozen = await readTrialDetail(db, a, id, today);
  assert.equal(frozen.status, "measured");
  assert.equal(frozen.review, null);
  assert.deepEqual(frozen.events[0].measurement, ready.review.preview);
  assert.deepEqual(frozen.record, draft.record);
  const csv = trialCsv(frozen, { workspace: a.workspace.id });
  assert.equal((await readTrialBoard(db, a, new URLSearchParams(), today)).calendar.length, 0);
  await assert.rejects(() => changeTrial(db, a, command(id, 4, "note"), today), { status: 409 });
  await assert.rejects(() => changeTrial(db, a, command(id, 4, "cancel"), today), { status: 409 });

  const late = await add(db, a, [{ kind: "charge", name: "trial-late.csv", csv: "event_id,date,channel,sale_id,category,amount,cash_source\nTRIAL-LATE,2026-11-06,Trendyol,S-01,operating,2.00,external\n" }]);
  assert.equal(late.version, 3);
  assert.deepEqual(await changeTrial(db, a, freeze, today), { id, revision: 4, replay: true }, "safe retry after ledger changes");
  assert.deepEqual(await readTrialDetail(db, a, id, today), frozen);
  assert.equal(trialCsv(await readTrialDetail(db, a, id, today), { workspace: a.workspace.id }), csv);
  const changed = await createTrial(db, a, seed(), today);
  await changeTrial(db, a, command(changed.id, 1, "start"), today);
  const change = await readTrialDetail(db, a, changed.id, today);
  assert.equal(change.record.baseline.result, 49825, "an older baseline can still be pinned");
  assert.ok(change.review?.state === "ready");
  assert.deepEqual([change.review.preview.comparison, change.review.preview.delta, change.review.preview.result?.result], ["basis_changed", null, -2565]);

  const partial = await createTrial(db, a, seed("SKU-T04"), today);
  await changeTrial(db, a, command(partial.id, 1, "start"), today);
  const notComparable = await readTrialDetail(db, a, partial.id, today);
  assert.ok(notComparable.review?.state === "ready");
  assert.deepEqual([notComparable.review.preview.comparison, notComparable.review.preview.delta], ["missing_cost", null]);
  await changeTrial(db, a, measure(partial.id, 2, 3), today);
  assert.deepEqual((await readTrialDetail(db, a, partial.id, today)).events[0].measurement, notComparable.review.preview);

  const scheduled = await createTrial(db, a, seed("SKU-T01", "2026-11-24"), today);
  await changeTrial(db, a, command(scheduled.id, 1, "start"), today);
  const notReady = await readTrialDetail(db, a, scheduled.id, "2026-12-01");
  assert.deepEqual(notReady.review, { state: "source_short", through: "2026-11-18", version: 3 });
  await assert.rejects(() => changeTrial(db, a, measure(scheduled.id, 2, 3), "2026-12-01"), { status: 409 });
  for (let n = 2; n < trialLimits.revisions - 1; n++) await changeTrial(db, a, command(scheduled.id, n, "note"), today);
  await assert.rejects(() => changeTrial(db, a, command(scheduled.id, 39, "note"), today), { status: 409 });
  assert.deepEqual(await changeTrial(db, a, command(scheduled.id, 39, "cancel"), today), { id: scheduled.id, revision: 40, replay: false });
  const cancelled = await readTrialDetail(db, a, scheduled.id, today);
  assert.equal(cancelled.status, "cancelled");
  assert.equal(cancelled.events.length, trialLimits.revisions);
  assert.equal(cancelled.events.at(-1)?.action, "create");
  assert.equal((await readTrialBoard(db, a, new URLSearchParams(), today)).calendar.some((e) => e.id === scheduled.id), false);
  assert.equal(await ledgerHead(db, a), 3);
  assert.equal((await ledgerRows(db, a, 3)).length, v1.receipt!.count + 2);
  assert.equal((await exportLedger(db, a, cut())).text, original);
  return { token, id, csv };
}

test("private decisions persist; revision races and missing evidence cannot rewrite history or ledger in PGlite", async () => {
  const dir = await mkdtemp(join(tmpdir(), "meridian-trial-db-"));
  let db: Database | undefined;
  try {
    db = await embeddedDatabase(dir);
    const { token, id, csv } = await exercise(db);
    await db.close(); db = undefined;
    db = await embeddedDatabase(dir);
    const a = (await readSession(db, token))!;
    const afterRestart = await readTrialDetail(db, a, id, "2026-11-20");
    assert.equal(afterRestart.events[0].measurement?.version, 2);
    assert.equal(trialCsv(afterRestart, { workspace: a.workspace.id }), csv);
  } finally { try { await db?.close(); } finally { await rm(dir, { recursive: true, force: true }); } }
});

test("migration 6 adds an empty journal to a version-5 workspace while preserving its session and pinned ledger bytes", async () => {
  const dir = await mkdtemp(join(tmpdir(), "meridian-trial-v5-"));
  let db: Database | undefined;
  try {
    const old = new PGlite(dir);
    const legacy: Database = { query: (q, args) => old.query(q, args), exec: (q) => old.exec(q), close: () => old.close(),
      transaction: (work) => old.transaction((tx) => work({ query: (q, args) => tx.query(q, args), exec: (q) => tx.exec(q) })) };
    let token!: string, original!: string;
    try {
      await old.waitReady;
      for (const m of migrations) if (m.version < 6) await old.exec(m.sql);
      await old.exec("CREATE TABLE meridian.schema_versions (version integer PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now()); INSERT INTO meridian.schema_versions (version) VALUES (1),(2),(3),(4),(5)");
      const session = await register(legacy); token = session.token;
      await add(legacy, session.identity, sampleFiles);
      original = (await exportLedger(legacy, session.identity, cut())).text;
    } finally { await old.close(); }
    db = await embeddedDatabase(dir);
    const a = await readSession(db, token);
    assert.ok(a);
    assert.equal((await readTrialBoard(db, a, new URLSearchParams(), today)).counts.all, 0);
    assert.equal((await exportLedger(db, a, cut())).text, original);
    const created = await createTrial(db, a, seed(), today);
    assert.equal((await readTrialDetail(db, a, created.id, today)).record.baseline.result, 49825);
    assert.deepEqual((await db.query("SELECT version FROM meridian.schema_versions ORDER BY version")).rows, migrations.map(({ version }) => ({ version })));
  } finally { try { await db?.close(); } finally { await rm(dir, { recursive: true, force: true }); } }
});

test("decision journal also serializes same-workspace changes through native PostgreSQL", { skip: !process.env.MERIDIAN_TEST_DATABASE_URL }, async () => {
  const db = await postgresTestDatabase(process.env.MERIDIAN_TEST_DATABASE_URL!);
  try { await exercise(db); } finally { await db.close(); }
});
