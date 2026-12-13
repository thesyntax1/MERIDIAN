import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { cp, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { controlSamplePacks } from "../lib/control/sample";
import { readCsv } from "../lib/csv";
import { priceRules, samplePriceInput } from "../lib/decision/price";
import type { LedgerScope } from "../lib/ledger/contracts";
import { sampleFiles } from "../lib/ledger/sample";
import type { LedgerFile } from "../lib/ledger/model";
import { exampleReviewId, reviewParams, type DifferenceLocation, type ReviewTarget } from "../lib/reviews/location";
import { reviewLimits, type ReviewAction, type ReviewComparison } from "../lib/reviews/model";
import { readReviewSample } from "../lib/reviews/sample";
import { readSession, registerAccount, type SessionIdentity } from "./auth";
import { readReviews, writeReview } from "./close-reviews";
import { embeddedDatabase, type Database } from "./database";
import { postgresTestDatabase } from "./postgres-test-database";
import { exportLedger } from "./ledger/reports";
import { commitLedger, ledgerHead, previewLedger } from "./ledger/store";
import { migrations } from "./schema";
import { createTrial, readTrialDetail } from "./trials";

const today = "2026-11-18", tomorrow = "2026-11-19", scope: LedgerScope = { from: "2026-11-12", to: today, channel: "all", version: 1 };
const note = "Banka ve kayıtlı gider dayanağını ayrı okuyun.";
const account = (db: Database) => registerAccount(db, { name: "İnceleme kontrol alanı", email: `dossier-${randomUUID()}@example.test`, password: "disposable-dossier-test-password" });
const add = async (db: Database, a: SessionIdentity, files: readonly LedgerFile[]) => commitLedger(db, a, { files, ...(await previewLedger(db, a, { files })) });
const rows = (kind: LedgerFile["kind"], csv: string): LedgerFile[] => [{ kind, name: "review-backfill.csv", csv }];
const proposal = async (db: Database, a: SessionIdentity, s: LedgerScope = scope) => {
  const r = await readReviews(db, a, reviewParams({ scope: s }), today); assert.ok(r.kind === "proposal"); return r;
};
const list = async (db: Database, a: SessionIdentity, q = "", day = today) => {
  const r = await readReviews(db, a, new URLSearchParams(q), day); assert.ok(r.kind === "list"); return r;
};
const detail = async (db: Database, a: SessionIdentity, id: string, revision?: number, day = today) => {
  const r = await readReviews(db, a, reviewParams({ id, revision }), day); assert.ok(r.kind === "detail"); return r;
};
const csv = async (db: Database, a: SessionIdentity, id: string, revision: number, day = today) => {
  const q = reviewParams({ id, revision }); q.set("format", "csv");
  const r = await readReviews(db, a, q, day); assert.ok(r.kind === "csv"); return r;
};
async function compare(db: Database, a: SessionIdentity, id: string, revision: number, target: ReviewTarget, extra: Pick<DifferenceLocation,"change" | "q" | "page"> = {}) {
  const view = await readReviews(db, a, reviewParams({ id, revision, target, ...extra }), today); assert.ok(view.kind === "difference"); return view;
}
async function compareCsv(db: Database, a: SessionIdentity, id: string, revision: number, target: ReviewTarget) {
  const q = reviewParams({ id, revision, target }); q.set("format", "csv");
  const result = await readReviews(db, a, q, today); assert.ok(result.kind === "csv"); return result;
}
function create(fingerprint: string | null, s = scope) {
  assert.ok(fingerprint);
  return { action: "create", requestId: randomUUID(), scope: s, fingerprint, title: "  =HYPERLINK(\"example.test\")  ", note: `+Kaydı incele, rakamı doğrula.\n${note}`, due: today, confirm: true };
}
const change = (id: string, revision: number, action: ReviewAction, extra: Record<string, unknown> = {}) => ({ id, revision, action, requestId: randomUUID(), note, ...extra });
const verify = (c: ReviewComparison) => ({ expectedVersion: c.current.scope.version, fingerprint: c.fingerprint, confirm: true });

async function exercise(db: Database) {
  const { token, identity: a } = await account(db), { identity: b } = await account(db);
  assert.equal((await list(db, a)).total, 0);
  await assert.rejects(() => proposal(db, a), { status: 404 });
  assert.equal((await add(db, a, controlSamplePacks[0])).version, 1);
  const p = await proposal(db, a), demo = await readReviewSample(reviewParams({ scope }));
  assert.ok(demo.kind === "proposal" && demo.fingerprint === null);
  assert.deepEqual(p.basis, demo.basis, "canonical parser and jsonb order must agree with the sample");
  const seed = create(p.fingerprint);
  assert.equal((await proposal(db, a, { ...scope, from: "2026-11-01", to: "2026-11-02" })).fingerprint, null);
  await assert.rejects(() => writeReview(db, a, { ...seed, fingerprint: "a".repeat(64) }, today), { status: 409 });
  await assert.rejects(() => writeReview(db, a, { ...seed, due: "2026-11-17" }, today), { status: 400 });
  await add(db, b, controlSamplePacks[0]);
  await assert.rejects(() => writeReview(db, b, seed, today), { status: 409 }, "a different tenant with the same data cannot reuse consent");
  const copies = await Promise.all([writeReview(db, a, seed, today), writeReview(db, a, seed, today)]);
  const { id } = copies[0];
  assert.deepEqual(copies.map((r) => r.replay).sort(), [false, true]);
  assert.ok(copies.every((r) => r.id === id && r.revision === 1));
  assert.deepEqual(await writeReview(db, a, seed, tomorrow), { id, revision: 1, replay: true }, "resubmit after the follow-up day safely");
  assert.equal((await proposal(db, a)).existing, id);
  await assert.rejects(() => writeReview(db, a, { ...seed, requestId: randomUUID() }, today), { status: 409 });
  await assert.rejects(() => writeReview(db, a, { ...seed, title: "Farklı işlem kimliği değil" }, today), { status: 409 });
  await assert.rejects(() => detail(db, b, id), { status: 404 });
  await assert.rejects(() => csv(db, b, id, 1), { status: 404 });
  await assert.rejects(() => writeReview(db, b, change(id, 1, "note"), today), { status: 404 });
  await assert.rejects(() => writeReview(db, a, change(exampleReviewId, 2, "note"), today), { status: 404 });
  assert.equal((await list(db, b)).total, 0);
  const r1 = await detail(db, a, id, 1), out1 = await csv(db, a, id, 1);
  assert.ok(r1.pinned && r1.comparison === null && r1.events[0].actor === a.accountId);
  const [header, ...records] = readCsv(out1.csv);
  assert.ok(records.every((r) => r.length === header.length && r[1] === "private" && r[3].startsWith("'=HYPERLINK")));
  assert.equal(records.find((r) => r[9] === "journal")?.at(-1), `'${seed.note}`);
  assert.equal((await list(db, a, "state=due")).items.items[0].id, id);
  assert.equal((await detail(db, a, id)).comparison?.state, "same");

  const race = await Promise.allSettled([writeReview(db, a, change(id, 1, "note", { note: "Eşzamanlı ilk kontrol notu." }), today), writeReview(db, a, change(id, 1, "note", { note: "Eşzamanlı ikinci kontrol notu." }), today)]);
  assert.equal(race.filter((r) => r.status === "fulfilled").length, 1);
  assert.equal(race.find((r) => r.status === "rejected")?.reason.status, 409);
  await writeReview(db, a, change(id, 2, "reschedule", { due: "2026-11-25" }), today);
  assert.equal((await list(db, a, "state=soon")).items.items[0].state, "open");
  await writeReview(db, a, change(id, 3, "wait", { due: today }), today);
  assert.equal((await list(db, a, "state=due", tomorrow)).items.items[0].state, "waiting");
  await writeReview(db, a, change(id, 4, "resume", { due: tomorrow }), today);
  const rev5 = await detail(db, a, id); assert.ok(!rev5.pinned && rev5.entry.state === "open");
  await assert.rejects(() => writeReview(db, a, change(id, 5, "rebase", { due: tomorrow, ...verify(rev5.comparison) }), today), { status: 409 });
  assert.equal(await ledgerHead(db, a), 1);

  const after = rows("transfer", "event_id,date,channel,batch_id,amount\nBANK-FUTURE,2026-11-19,Trendyol,K-1113,10.00\n");
  assert.equal((await add(db, a, after)).version, 2);
  const irrelevant = await compare(db, a, id, 5, { version: 2 });
  assert.deepEqual([irrelevant.state, irrelevant.items.count, irrelevant.basis.digest, irrelevant.compared.digest], ["unrelated", 0, p.basis.digest, p.basis.digest]);
  assert.equal((await compare(db, a, id, 2, { revision: 5 })).state, "same");
  for (const call of [() => compare(db, b, id, 5, { version: 2 }), () => compareCsv(db, b, id, 5, { version: 2 }),
    () => compare(db, a, id, 5, { version: 3 }), () => compare(db, a, id, 1, { revision: 6 })]) await assert.rejects(call, { status: 404 });
  await assert.rejects(() => writeReview(db, a, change(id, 5, "finish", verify(rev5.comparison)), today), { status: 409 });
  const fresh = await detail(db, a, id); assert.ok(!fresh.pinned);
  assert.deepEqual([fresh.comparison.state, fresh.comparison.added, fresh.comparison.current.digest, fresh.basis.digest], ["unrelated", 0, p.basis.digest, p.basis.digest]);
  const freshFinish = change(id, 5, "finish", verify(fresh.comparison));
  await assert.rejects(() => writeReview(db, a, { ...freshFinish, fingerprint: "0".repeat(64) }, today), { status: 409 });
  assert.equal((await writeReview(db, a, freshFinish, today)).revision, 6);
  const finished = await detail(db, a, id, 6);
  assert.ok(finished.pinned && finished.entry.state === "reviewed" && finished.entry.due === null);
  assert.deepEqual([finished.events[0].version, finished.events[0].checkedVersion, finished.events[0].basis], [1, 2, null]);
  assert.equal((await list(db, a, "state=due", tomorrow)).items.count, 0);
  await assert.rejects(() => writeReview(db, a, change(id, 6, "note"), today), { status: 409 });
  const out6 = await csv(db, a, id, 6);

  assert.equal((await add(db, a, controlSamplePacks[1])).version, 3);
  await assert.rejects(() => writeReview(db, a, { ...seed, scope: { ...scope, channel: "Trendyol" }, requestId: randomUUID() }, today), { status: 409 });
  const changed = await detail(db, a, id); assert.ok(!changed.pinned);
  assert.deepEqual([changed.comparison.state, changed.comparison.added, changed.basis.scope.version, changed.basis.costsMissing, changed.comparison.current.costsMissing, changed.comparison.current.result], ["changed", 5, 1, 2, 0, 296100]);
  const rebase = change(id, 6, "rebase", { due: tomorrow, ...verify(changed.comparison) });
  assert.equal((await writeReview(db, a, rebase, today)).revision, 7);
  assert.deepEqual(await writeReview(db, a, rebase, tomorrow), { id, revision: 7, replay: true });
  const updated = await detail(db, a, id); assert.ok(!updated.pinned);
  assert.deepEqual([updated.entry.state, updated.entry.version, updated.entry.due, updated.comparison.state, updated.events.length], ["open", 3, tomorrow, "same", 7]);
  assert.deepEqual(updated.basis, changed.comparison.current);
  const difference = await compare(db, a, id, 6, { revision: 7 });
  const differenceExport = await compareCsv(db, a, id, 6, { revision: 7 });
  assert.deepEqual(difference.counts, { all: 5, imported: 5, context: 0 });
  assert.deepEqual(difference.compared, updated.basis);
  assert.deepEqual(difference.basis, r1.basis);
  assert.equal((await compare(db, a, id, 6, { version: 3 }, { change: "imported", q: "Web mağazası" })).items.items[0].row.event.id, "BK-W15-ZERO");
  await assert.rejects(() => compare(db, a, id, 7, { version: 2 }), { status: 400 });
  const frozenVersion = await compareCsv(db, a, id, 6, { version: 3 });

  // Force an import to acquire the shared workspace lock first, then race an old finish attempt behind it.
  const files = rows("charge", "event_id,date,channel,sale_id,category,amount,cash_source\nREVIEW-RACE,2026-11-18,Trendyol,,operating,2.00,external\n");
  const config = await previewLedger(db, a, { files });
  let locked!: () => void, release!: () => void;
  const acquired = new Promise<void>((ok) => { locked = ok; }), proceed = new Promise<void>((ok) => { release = ok; });
  const gated: Database = { ...db, transaction: (work) => db.transaction((tx) => work({ ...tx, async query<T extends Record<string, unknown>>(sql: string, args?: unknown[]) {
    const result = await tx.query<T>(sql, args);
    if (sql.endsWith("FOR UPDATE")) { locked(); await proceed; }
    return result;
  } })) };
  const importWork = commitLedger(gated, a, { files, ...config });
  try {
    await Promise.race([acquired, importWork]);
    const stale = assert.rejects(() => writeReview(db, a, change(id, 7, "finish", verify(updated.comparison)), today), { status: 409 });
    release();
    assert.equal((await importWork).version, 4);
    await stale;
  } finally { release(); await importWork.catch(() => undefined); }
  const changedAgain = await detail(db, a, id); assert.ok(!changedAgain.pinned && changedAgain.comparison.state === "changed");
  await assert.rejects(() => writeReview(db, a, change(id, 7, "finish", verify(changedAgain.comparison)), today), { status: 409 });
  assert.equal(changedAgain.entry.revision, 7);
  assert.equal(await ledgerHead(db, a), 4);
  assert.equal(await ledgerHead(db, b), 1);
  assert.deepEqual(await detail(db, a, id, 1, tomorrow), r1);
  assert.deepEqual(await csv(db, a, id, 1, tomorrow), out1);
  assert.deepEqual(await csv(db, a, id, 6, tomorrow), out6);
  assert.deepEqual(await compare(db, a, id, 6, { revision: 7 }), difference);
  assert.deepEqual(await compareCsv(db, a, id, 6, { revision: 7 }), differenceExport);
  assert.deepEqual(await compareCsv(db, a, id, 6, { version: 3 }), frozenVersion);
  assert.deepEqual(await compare(db, a, id, 5, { version: 2 }), irrelevant);
  assert.equal(await ledgerHead(db, a), 4);
  assert.equal((await detail(db, a, id)).entry.revision, 7);
  await assert.rejects(() => detail(db, a, id, 8), { status: 404 });
  assert.deepEqual(await writeReview(db, a, freshFinish, tomorrow), { id, revision: 6, replay: true });
  for (let revision = 7; revision < reviewLimits.revisions; revision++) assert.equal((await writeReview(db, a, change(id, revision, "note"), today)).revision, revision + 1);
  await assert.rejects(() => writeReview(db, a, change(id, reviewLimits.revisions, "note"), today), { status: 409 });
  assert.equal((await detail(db, a, id)).events.length, reviewLimits.revisions);
  return { token, id, out1 };
}

test("dossier journal persists through restart and serializes consent and ledger writes on PGlite", async () => {
  const dir = await mkdtemp(join(tmpdir(), "meridian-review-test-"));
  let db: Database | undefined;
  try {
    db = await embeddedDatabase(dir);
    const { token, id, out1 } = await exercise(db);
    await db.close(); db = undefined;
    db = await embeddedDatabase(dir);
    const a = await readSession(db, token); assert.ok(a);
    assert.deepEqual(await csv(db, a, id, 1, tomorrow), out1);
    assert.equal((await detail(db, a, id)).entry.revision, reviewLimits.revisions);
  } finally { try { await db?.close(); } finally { await rm(dir, { recursive: true, force: true }); } }
});
test("native PostgreSQL preserves the same dossier scope, isolation, replays and competing ledger locks", { skip: !process.env.MERIDIAN_TEST_DATABASE_URL }, async () => {
  const db = await postgresTestDatabase(process.env.MERIDIAN_TEST_DATABASE_URL!);
  try { await exercise(db); } finally { await db.close(); }
});

test("migration 7 on a populated offline copy preserves v6 sessions, decision journal and pinned ledger bytes", async () => {
  const dir = await mkdtemp(join(tmpdir(), "meridian-review-migration-"));
  const before = join(dir, "v6"), copy = join(dir, "v7");
  let db: Database | undefined;
  try {
    const old = new PGlite(before), legacy: Database = { query: (q, args) => old.query(q, args), exec: (q) => old.exec(q), close: () => old.close(), transaction: (work) => old.transaction((tx) => work(tx)) };
    const finance = new URLSearchParams({ report: "profit", version: "1", from: "2026-11-06", to: today, channel: "Trendyol" });
    let original!: string, journal!: Awaited<ReturnType<typeof readTrialDetail>>, token!: string;
    try {
      await old.waitReady;
      for (const m of migrations) if (m.version < 7) await old.exec(m.sql);
      await old.exec("CREATE TABLE meridian.schema_versions (version integer PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now()); INSERT INTO meridian.schema_versions (version) VALUES (1),(2),(3),(4),(5),(6)");
      const session = await account(legacy); token = session.token;
      await add(legacy, session.identity, sampleFiles);
      original = (await exportLedger(legacy, session.identity, finance)).text;
      const trial = await createTrial(legacy, session.identity, { action: "create", requestId: randomUUID(), title: "SKU-T01 karar notu", hypothesis: "Başlangıçtaki maliyeti ve kayıtlı dayanağı karşılaştır.", start: "2026-11-12",
        basis: { version: 1, channel: "Trendyol", sku: "SKU-T01", from: "2026-11-06", to: "2026-11-11" }, plan: { rules: priceRules, input: samplePriceInput, choice: "b" } }, today);
      journal = await readTrialDetail(legacy, session.identity, trial.id, today);
    } finally { await old.close(); }
    await cp(before, copy, { recursive: true });
    db = await embeddedDatabase(copy);
    const a = await readSession(db, token); assert.ok(a);
    assert.deepEqual(await readTrialDetail(db, a, journal.record.id, today), journal);
    assert.equal((await exportLedger(db, a, finance)).text, original);
    assert.equal((await list(db, a)).total, 0);
    assert.deepEqual((await db.query("SELECT version FROM meridian.schema_versions ORDER BY version")).rows, migrations.map(({ version }) => ({ version })));
    const p = await proposal(db, a);
    await writeReview(db, a, create(p.fingerprint), today);
    assert.equal((await list(db, a)).total, 1);
    assert.equal((await exportLedger(db, a, finance)).text, original);
    const rollback = new PGlite(before);
    try {
      assert.deepEqual((await rollback.query("SELECT max(version)::integer AS version FROM meridian.schema_versions")).rows, [{ version: 6 }]);
      assert.deepEqual((await rollback.query("SELECT to_regclass('meridian.close_reviews') AS dossiers")).rows, [{ dossiers: null }]);
    } finally { await rollback.close(); }
  } finally { try { await db?.close(); } finally { await rm(dir, { recursive: true, force: true }); } }
});
