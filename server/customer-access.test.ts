import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { PGlite } from "@electric-sql/pglite";
import { ledgerHeaders } from "../lib/ledger/input";
import { hash, loginAccount, readSession, registerAccount, type SessionIdentity } from "./auth";
import { inspectAccountAccess, runCustomerAccess, suspendAccountAccess } from "./customer-access";
import { issueCustomerInvite } from "./customer-invites";
import { customerIntake, readCustomerLedger } from "./customer-ledger";
import { embeddedDatabase, type Database, type Query } from "./database";
import { postgresTestDatabase } from "./postgres-test-database";
import { migrations } from "./schema";

const password = "disposable-pilot-access-testing-only";
const accountInput = () => ({ email: `${randomUUID()}@account-access.invalid`, name: "Synthetic suspension test", password });
type TestSignup = (db: Database, input: ReturnType<typeof accountInput>) => Promise<{ token: string; identity: SessionIdentity }>;

// The native suite shares a disposable database and its real global signup budget. Seed only the
// accounts for these tests; use the production password format and real login for every session.
async function createSyntheticVerifier() {
  const db = await embeddedDatabase();
  try {
    const { identity } = await registerAccount(db, accountInput());
    return (await db.query<{ password_hash: string }>("SELECT password_hash FROM meridian.accounts WHERE id = $1", [identity.accountId])).rows[0].password_hash;
  } finally { await db.close(); }
}
let syntheticVerifier: Promise<string> | undefined;
const seedNativeAccount: TestSignup = async (db, input) => {
  const workspaceId = randomUUID(), accountId = randomUUID(), verifier = await (syntheticVerifier ??= createSyntheticVerifier());
  await db.transaction(async (tx) => {
    await tx.query("INSERT INTO meridian.workspaces (id, name) VALUES ($1, $2)", [workspaceId, input.name]);
    await tx.query("INSERT INTO meridian.accounts (id, workspace_id, email, password_hash) VALUES ($1, $2, $3, $4)", [accountId, workspaceId, input.email, verifier]);
  });
  return loginAccount(db, input);
};

const target = ({ accountId, workspace }: SessionIdentity) => ({ accountId, workspaceId: workspace.id });
const through = "2024-11-18";
const board = (db: Database, identity: SessionIdentity) => readCustomerLedger(db, identity, new URLSearchParams("version=1"), through);

async function record(db: Database, identity: SessionIdentity) {
  const input = { consent: true, currency: "TRY", files: [{ kind: "transfer", name: "synthetic-bank.csv",
    csv: `${ledgerHeaders.transfer.join(",")}\nBANK-ACCESS,${through},Trendyol,TY-ACCESS,4.00\n` }] };
  const checked = await customerIntake(db, identity, { ...input, action: "preview" }, through);
  assert.equal(checked.action, "preview");
  const { digest, baseVersion } = checked.preview;
  await customerIntake(db, identity, { ...input, action: "commit", approve: true, digest, baseVersion }, through);
}

async function exercise(db: Database, signup: TestSignup = registerAccount) {
  const credentials = accountInput();
  const a = await signup(db, credentials);
  const second = await loginAccount(db, credentials);
  const b = await signup(db, accountInput());
  const scope = target(a.identity), crossed = { ...scope, workspaceId: b.identity.workspace.id };
  await record(db, a.identity);
  const evidence = await board(db, a.identity);
  assert.equal(evidence.totals.bank, 400);
  assert.deepEqual(await inspectAccountAccess(db, scope), { suspended: false, activeSessions: 2 });
  assert.equal(await inspectAccountAccess(db, crossed), null);
  assert.equal(await db.transaction((tx) => suspendAccountAccess(tx, crossed)), null);
  assert.deepEqual(await readSession(db, a.token), a.identity);

  await assert.rejects(db.transaction(async (tx) => {
    assert.deepEqual(await suspendAccountAccess(tx, scope), { status: "suspended", removedSessions: 2 });
    throw new Error("Cancel the synthetic transaction");
  }), /Cancel the synthetic transaction/);
  assert.deepEqual(await inspectAccountAccess(db, scope), { suspended: false, activeSessions: 2 });
  assert.deepEqual(await readSession(db, second.token), a.identity);

  // Stop a login immediately after it checked the old password/active flag, before its transaction.
  const entered = Promise.withResolvers<void>(), proceed = Promise.withResolvers<void>();
  const gated: Database = { ...db, async transaction(work) {
    entered.resolve(); await proceed.promise; return db.transaction(work);
  } };
  const racing = assert.rejects(loginAccount(gated, credentials), { status: 401 });
  try {
    await Promise.race([entered.promise, racing.then(() => assert.fail("Sign-in never reached its session transaction"))]);
    assert.deepEqual(await db.transaction((tx) => suspendAccountAccess(tx, scope)), { status: "suspended", removedSessions: 2 });
  } finally { proceed.resolve(); }
  await racing;

  assert.equal(await readSession(db, a.token), null);
  assert.equal(await readSession(db, second.token), null);
  assert.deepEqual(await inspectAccountAccess(db, scope), { suspended: true, activeSessions: 0 });
  await assert.rejects(loginAccount(db, credentials), { status: 401 });
  await assert.rejects(issueCustomerInvite(db, credentials), { status: 409 });
  assert.deepEqual(await readSession(db, b.token), b.identity);
  assert.deepEqual(await inspectAccountAccess(db, target(b.identity)), { suspended: false, activeSessions: 1 });
  const readTime = async () => (await db.query("SELECT access_suspended_at FROM meridian.accounts WHERE id = $1", [scope.accountId])).rows[0];
  const closedAt = await readTime();
  assert.ok(closedAt.access_suspended_at);
  // A defensive fixture for a stale grant on an already suspended row. Authorization must filter it
  // even if the row still exists, and a replay should remove it without changing the timestamp.
  await db.transaction(async (tx) => {
    await tx.query(`INSERT INTO meridian.sessions (digest, account_id, expires_at) VALUES
      ($1, $3, now() + interval '1 hour'), ($2, $3, now() - interval '1 hour')`, [hash(a.token), hash(second.token), scope.accountId]);
    assert.deepEqual(await inspectAccountAccess(tx, scope), { suspended: true, activeSessions: 1 });
    assert.equal(await readSession(tx, a.token), null);
    assert.deepEqual(await suspendAccountAccess(tx, scope), { status: "already_suspended", removedSessions: 2 });
  });
  assert.deepEqual(await db.transaction((tx) => suspendAccountAccess(tx, scope)), { status: "already_suspended", removedSessions: 0 });
  assert.deepEqual(await readTime(), closedAt);
  assert.deepEqual(await board(db, a.identity), evidence, "authorization changes do not rewrite financial evidence");
}

test("pilot account suspension is scoped, atomic, replay-safe, and blocks a password verified before revocation", { timeout: 40_000 }, async () => {
  const db = await embeddedDatabase();
  try { await exercise(db); } finally { await db.close(); }
});
const native = process.env.MERIDIAN_TEST_DATABASE_URL;
test("native PostgreSQL preserves the same suspension and session-creation boundary", { skip: !native, timeout: 40_000 }, async () => {
  const db = await postgresTestDatabase(native!);
  try { await exercise(db, seedNativeAccount); } finally { await db.close(); }
});

const backendPid = async (tx: Query) => (await tx.query<{ pid: number }>("SELECT pg_backend_pid() AS pid")).rows[0].pid;
async function checkSerialTransactions<A, B>(db: Database, first: (gate: Database) => Promise<A>, second: (gate: Database) => Promise<B>) {
  const holding = Promise.withResolvers<number>(), waiting = Promise.withResolvers<number>(), release = Promise.withResolvers<void>();
  const leader = first({ ...db, transaction: (work) => db.transaction(async (tx) => {
    const pid = await backendPid(tx), result = await work(tx);
    holding.resolve(pid); await release.promise;
    return result;
  }) });
  let waiter: Promise<B> | undefined;
  try {
    const holderPid = await Promise.race([holding.promise, leader.then(() => assert.fail("Expected an uncommitted leading operation"))]);
    waiter = second({ ...db, transaction: (work) => db.transaction(async (tx) => {
      waiting.resolve(await backendPid(tx)); return work(tx);
    }) });
    const completedEarly = waiter.then(() => assert.fail("The concurrent operation finished without waiting for the account lock"));
    const waiterPid = await Promise.race([waiting.promise, completedEarly]);
    const deadline = performance.now() + 4_000;
    while (true) {
      const { rows: [{ blocked }] } = await Promise.race([completedEarly, db.query<{ blocked: boolean }>(
        "SELECT $1::int = ANY(pg_blocking_pids($2::int)) AS blocked", [holderPid, waiterPid])]);
      if (blocked) break;
      assert.ok(performance.now() < deadline, "PostgreSQL did not observe the expected row-lock wait");
      await delay(20);
    }
  } finally {
    release.resolve();
    await Promise.allSettled([leader, waiter]);
  }
  return [await leader, await waiter!] as const;
}

test("native PostgreSQL serializes overlapping sign-in and suspension in either commit order", { skip: !native, timeout: 35_000 }, async () => {
  const db = await postgresTestDatabase(native!);
  try {
    const earlyLogin = accountInput(), active = await seedNativeAccount(db, earlyLogin);
    const [newLogin, closesAfterLogin] = await checkSerialTransactions(db, (gate) => loginAccount(gate, earlyLogin),
      (gate) => gate.transaction((tx) => suspendAccountAccess(tx, target(active.identity))));
    assert.deepEqual(closesAfterLogin, { status: "suspended", removedSessions: 2 });
    assert.equal(await readSession(db, newLogin.token), null);
    assert.equal(await readSession(db, active.token), null);

    const lateLogin = accountInput(), ending = await seedNativeAccount(db, lateLogin);
    const scope = target(ending.identity);
    const [closesBeforeLogin] = await checkSerialTransactions(db, (gate) => gate.transaction((tx) => suspendAccountAccess(tx, scope)),
      (gate) => assert.rejects(loginAccount(gate, lateLogin), { status: 401 }));
    assert.deepEqual(closesBeforeLogin, { status: "suspended", removedSessions: 1 });
    assert.equal(await readSession(db, ending.token), null);
    assert.deepEqual(await inspectAccountAccess(db, scope), { suspended: true, activeSessions: 0 });
  } finally { await db.close(); }
});

test("v10 accounts, sessions and ledger survive v11; a subsequent suspension survives reopening", { timeout: 40_000 }, async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "meridian-access-v10-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  let db: Database | undefined;
  try {
    const old = new PGlite(dir); await old.waitReady;
    db = { query: (sql, args) => old.query(sql, args), exec: (sql) => old.exec(sql), close: () => old.close(),
      transaction: (work) => old.transaction((tx) => work({ query: (sql, args) => tx.query(sql, args), exec: (sql) => tx.exec(sql) })) };
    for (const m of migrations.filter(({ version }) => version <= 10)) await db.exec(m.sql);
    await db.exec("CREATE TABLE meridian.schema_versions (version integer PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now()); INSERT INTO meridian.schema_versions(version) SELECT generate_series(1,10);");
    const input = accountInput(), original = await registerAccount(db, input);
    await record(db, original.identity);
    const evidence = await board(db, original.identity), scope = target(original.identity);
    await db.close(); db = await embeddedDatabase(dir);
    assert.deepEqual((await db.query("SELECT version FROM meridian.schema_versions ORDER BY version")).rows, migrations.map(({ version }) => ({ version })));
    assert.deepEqual(await readSession(db, original.token), original.identity);
    assert.deepEqual(await inspectAccountAccess(db, scope), { suspended: false, activeSessions: 1 });
    assert.deepEqual(await board(db, original.identity), evidence);
    await db.transaction((tx) => suspendAccountAccess(tx, scope));
    await db.close(); db = await embeddedDatabase(dir);
    await assert.rejects(loginAccount(db, input), { status: 401 });
    assert.deepEqual(await inspectAccountAccess(db, scope), { suspended: true, activeSessions: 0 });
    assert.deepEqual(await board(db, original.identity), evidence);
  } finally { await db?.close(); }
});

test("invalid selection, unsafe settings and a missing scope confirmation block before connecting and stay redacted", async () => {
  const env = { NODE_ENV: "production", MERIDIAN_ALLOW_SIGNUP: "0", MERIDIAN_CUSTOMER_UPLOADS: "0",
    MERIDIAN_ORIGIN: "https://pilot-access.invalid", DATABASE_URL: "postgresql://pilot:synthetic-access-secret@unreached.invalid/meridian?sslmode=verify-full",
    MERIDIAN_ACCESS_WORKSPACE_ID: randomUUID(), MERIDIAN_ACCESS_ACCOUNT_ID: randomUUID() };
  const attempts = [
    [await runCustomerAccess({ ...env, MERIDIAN_ACCESS_WORKSPACE_ID: "*" }, { action: "inspect" }), "invalid_account_scope"],
    [await runCustomerAccess({ ...env, MERIDIAN_PREVIEW_SITE: "1" }, { action: "inspect" }), "unsafe_pilot_configuration"],
    [await runCustomerAccess({ ...env, NODE_TLS_REJECT_UNAUTHORIZED: "0" }, { action: "inspect" }), "unsafe_pilot_configuration"],
    [await runCustomerAccess(env, { action: "suspend", confirmation: "0".repeat(64) }), "confirmation_mismatch"],
  ] as const;
  for (const [result, code] of attempts) {
    assert.equal(result.status, "blocked"); assert.equal(result.code, code);
    assert.equal(result.authorizesIntake, false);
    const text = JSON.stringify(result);
    assert.doesNotMatch(text, /invalid\.invalid|unreached\.invalid|synthetic-access-secret|pilot-access\.invalid/);
    assert.ok(!text.includes(env.MERIDIAN_ACCESS_ACCOUNT_ID) && !text.includes(env.MERIDIAN_ACCESS_WORKSPACE_ID));
  }
});
