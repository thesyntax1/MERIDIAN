import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import type { Database } from "./database";
import { embeddedDatabase, postgresDatabase } from "./database";
import type { CommittedRecord, SyncPageCommit, SyncRunStart, SyncRunSummary } from "../lib/integrations/contracts";
import { integrationRecordKey, type IntegrationScope, type UniversalRecord } from "../lib/integrations/model";
import { PostgresIntegrationSyncStore } from "./integrations/store";
import { rollbackIntegrationPersistence, rollbackIntegrationPersistenceInTransaction } from "./integrations/migrations";
import { migrations, schemaVersion } from "./schema";

const versions = (awaitable: { rows: { version: number }[] }) => awaitable.rows.map(({ version }) => version);

test("v12 upgrades an existing v11 ledger and an empty guarded rollback/re-upgrade preserves it", { timeout: 35_000 }, async () => {
  const dir = await mkdtemp(join(tmpdir(), "meridian-integrations-upgrade-"));
  let old: PGlite | undefined;
  let db: Awaited<ReturnType<typeof embeddedDatabase>> | undefined;
  try {
    old = new PGlite(dir);
    await old.waitReady;
    for (const migration of migrations.filter(({ version }) => version <= 11)) await old.exec(migration.sql);
    await old.exec(`CREATE TABLE meridian.schema_versions (version integer PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now());
      INSERT INTO meridian.schema_versions(version) SELECT generate_series(1, 11);`);

    const workspaceId = randomUUID(), accountId = randomUUID();
    await old.query("INSERT INTO meridian.workspaces (id, name) VALUES ($1, 'Prior release workspace')", [workspaceId]);
    await old.query("INSERT INTO meridian.accounts (id, workspace_id, email, password_hash) VALUES ($1, $2, $3, 'test-hash')", [
      accountId, workspaceId, `v11-${workspaceId}@example.invalid`,
    ]);
    await old.query(`INSERT INTO meridian.ledger_imports
      (workspace_id, version, account_id, digest, row_count, duplicate_count, files)
      VALUES ($1, 1, $2, $3, 1, 0, $4::jsonb)`, [
      workspaceId, accountId, "a".repeat(64), JSON.stringify([{ kind: "sales", name: "v11-financial-data.csv" }]),
    ]);
    await old.close(); old = undefined;

    db = await embeddedDatabase(dir);
    assert.equal(schemaVersion, 12);
    assert.deepEqual(versions(await db.query<{ version: number }>("SELECT version FROM meridian.schema_versions ORDER BY version")),
      Array.from({ length: 12 }, (_, index) => index + 1));
    assert.deepEqual((await db.query("SELECT workspace_id, version, digest, row_count FROM meridian.ledger_imports WHERE workspace_id = $1", [workspaceId])).rows,
      [{ workspace_id: workspaceId, version: 1, digest: "a".repeat(64), row_count: 1 }]);
    assert.ok((await db.query("SELECT to_regclass('meridian.integration_connections') AS name")).rows[0].name);

    await rollbackIntegrationPersistence(db);
    assert.deepEqual(versions(await db.query<{ version: number }>("SELECT version FROM meridian.schema_versions ORDER BY version")),
      Array.from({ length: 11 }, (_, index) => index + 1));
    assert.equal((await db.query("SELECT to_regclass('meridian.integration_connections') AS name")).rows[0].name, null);
    assert.equal((await db.query<{ count: number }>("SELECT count(*)::integer AS count FROM meridian.ledger_imports WHERE workspace_id = $1", [workspaceId])).rows[0].count, 1);
    await db.close(); db = undefined;

    db = await embeddedDatabase(dir);
    assert.equal((await db.query<{ version: number }>("SELECT max(version)::integer AS version FROM meridian.schema_versions")).rows[0].version, 12);
    assert.equal((await db.query<{ count: number }>("SELECT count(*)::integer AS count FROM meridian.ledger_imports WHERE workspace_id = $1", [workspaceId])).rows[0].count, 1);
  } finally {
    try { await db?.close(); } finally { try { await old?.close(); } finally { await rm(dir, { recursive: true, force: true }); } }
  }
});

const nativeUrl = process.env.MERIDIAN_TEST_DATABASE_URL;
test("native PostgreSQL applies v12 and rolls back its empty down-migration atomically", { skip: !nativeUrl, timeout: 35_000 }, async () => {
  const db = await postgresDatabase(nativeUrl!);
  const rollbackProbe = new Error("rollback probe");
  try {
    assert.equal((await db.query<{ version: number }>("SELECT max(version)::integer AS version FROM meridian.schema_versions")).rows[0].version, 12);
    assert.ok((await db.query("SELECT to_regclass('meridian.integration_record_history') AS name")).rows[0].name);
    await assert.rejects(db.transaction(async (tx) => {
      await tx.query("DELETE FROM meridian.integration_record_history");
      await tx.query("DELETE FROM meridian.integration_records");
      await tx.query("DELETE FROM meridian.integration_checkpoints");
      await tx.query("DELETE FROM meridian.integration_sync_runs");
      await tx.query("DELETE FROM meridian.integration_connections");
      await rollbackIntegrationPersistenceInTransaction(tx);
      assert.equal((await tx.query<{ version: number }>("SELECT max(version)::integer AS version FROM meridian.schema_versions")).rows[0].version, 11);
      assert.equal((await tx.query("SELECT to_regclass('meridian.integration_connections') AS name")).rows[0].name, null);
      throw rollbackProbe;
    }), (error) => error === rollbackProbe);
    assert.equal((await db.query<{ version: number }>("SELECT max(version)::integer AS version FROM meridian.schema_versions")).rows[0].version, 12);
    assert.ok((await db.query("SELECT to_regclass('meridian.integration_connections') AS name")).rows[0].name);
  } finally { await db.close(); }
});

const testInstant = "2026-11-18T12:00:00.000Z";
const scopeForWorkspace = (workspaceId: string): IntegrationScope => ({
  workspaceId, storeId: "store-test", salesChannelId: "test-channel", targetId: "trendyol-tr",
  providerId: "trendyol", market: "TR", externalAccountId: "seller-test",
});
async function createScope(db: Database, label: string) {
  const workspaceId = randomUUID();
  await db.query("INSERT INTO meridian.workspaces (id, name) VALUES ($1, $2)", [workspaceId, `Integration ${label} ${workspaceId.slice(0, 8)}`]);
  return scopeForWorkspace(workspaceId);
}
async function authorizeFixture(db: Database, scope: IntegrationScope) {
  const store = new PostgresIntegrationSyncStore(db);
  const connection = await store.registerPendingConnection({
    scope, authentication: "api_key", apiVersion: "test-v1", grantedScopes: ["orders:write", "orders:read", "orders:read"],
  });
  assert.equal(connection.status, "pending_authorization");
  assert.deepEqual(connection.grantedScopes, ["orders:read", "orders:write"]);
  const pendingRun: SyncRunStart = { runId: randomUUID(), scope, resource: "orders", startedAt: testInstant };
  await assert.rejects(store.startRun(pendingRun), /not authorized/);
  const repeated = await store.registerPendingConnection({
    scope, authentication: "api_key", apiVersion: "test-v1", grantedScopes: ["orders:read", "orders:write"],
  });
  assert.equal(repeated.id, connection.id, "re-registering identical metadata is idempotent");
  await db.query("UPDATE meridian.integration_connections SET status = 'authorized', updated_at = now() WHERE id = $1", [connection.id]);
  return { store, connection: await store.getConnection(scope) };
}
function orderRecord(scope: IntegrationScope, externalId: string, sourceVersion = "1"): UniversalRecord {
  const evidenceHash = sourceVersion === "1" ? "e".repeat(64) : "f".repeat(64);
  return {
    schemaVersion: 1, kind: "order", externalId, scope, orderReference: externalId,
    status: sourceVersion === "1" ? "PAID" : "REFUNDED", financialStatus: sourceVersion === "1" ? "PAID" : "REFUNDED",
    placedAt: testInstant, currency: "TRY", subtotal: null, discount: null, shipping: null, tax: null, total: null,
    evidence: {
      providerId: scope.providerId, entity: "orders", externalId, sourceVersion, schemaVersion: "orders-v1",
      observedAt: testInstant, effectiveAt: testInstant, contentSha256: evidenceHash, rawPayloadRef: null,
    },
    extensions: [],
    fieldGaps: ["subtotal", "discount", "shipping", "tax", "total"].map((field) => ({ field, reason: "not_reported" as const })),
  };
}
function committed(scope: IntegrationScope, externalId: string, sourceVersion = "1"): CommittedRecord {
  const record = orderRecord(scope, externalId, sourceVersion);
  return {
    idempotencyKey: integrationRecordKey(record), contentSha256: sourceVersion === "1" ? "c".repeat(64) : "d".repeat(64), record,
  };
}
function run(scope: IntegrationScope, runId: string, startedAt: string): SyncRunStart {
  return { runId, scope, resource: "orders", startedAt };
}
function page(runStart: SyncRunStart, expectedCursor: string | null, expectedRevision: number, nextCursor: string | null, records: readonly CommittedRecord[], nextWatermark: string | null = null): SyncPageCommit {
  return {
    runId: runStart.runId, scope: runStart.scope, resource: runStart.resource, expectedCursor, expectedRevision,
    nextCursor, nextWatermark, records,
  };
}
function runSummary(
  runStart: SyncRunStart,
  status: SyncRunSummary["status"],
  finishedAt: string,
  values: Partial<Pick<SyncRunSummary, "pagesRead" | "sourceRecords" | "normalizedRecords" | "inserted" | "unchanged" | "updated" | "warningCount">> = {},
  failureCode: string | null = status === "completed" ? null : "record_conflict",
): SyncRunSummary {
  return {
    runId: runStart.runId, scope: runStart.scope, resource: runStart.resource, status,
    startedAt: runStart.startedAt, finishedAt, pagesRead: 0, sourceRecords: 0, normalizedRecords: 0,
    inserted: 0, unchanged: 0, updated: 0, warningCount: 0, failureCode, ...values,
  };
}
async function cleanupScope(db: Database, scope: IntegrationScope) {
  const workspaceId = scope.workspaceId;
  await db.query("DELETE FROM meridian.integration_record_history WHERE workspace_id = $1", [workspaceId]);
  await db.query("DELETE FROM meridian.integration_records WHERE workspace_id = $1", [workspaceId]);
  await db.query("DELETE FROM meridian.integration_checkpoints WHERE workspace_id = $1", [workspaceId]);
  await db.query("DELETE FROM meridian.integration_sync_runs WHERE workspace_id = $1", [workspaceId]);
  await db.query("DELETE FROM meridian.integration_connections WHERE workspace_id = $1", [workspaceId]);
  await db.query("DELETE FROM meridian.workspaces WHERE id = $1", [workspaceId]);
}
async function exercisePostgresStore(db: Database) {
  const scopes: IntegrationScope[] = [];
  try {
    const scope = await createScope(db, "primary"); scopes.push(scope);
    const { store, connection } = await authorizeFixture(db, scope);
    assert.equal(connection?.status, "authorized");
    assert.equal(connection?.lastSuccessfulSyncAt, null);
    assert.equal(await store.getCheckpoint(scope, "orders"), null);

    const runOne = run(scope, randomUUID(), testInstant);
    await store.startRun(runOne);
    assert.deepEqual(await store.getCheckpoint(scope, "orders"), { cursor: null, watermark: null, revision: 0 });
    const retry = {
      runId: runOne.runId, scope, resource: "orders" as const, retryCount: 1, code: "rate_limited" as const,
      retryScheduledAt: "2026-11-18T12:00:01.000Z", retryDelayMs: 1_000,
    };
    await store.recordRetry(retry);
    await store.recordRetry(retry);
    const retryRow = (await db.query<{ retry_count: number; last_retry_code: string; retry_delay_ms: number; retry_scheduled_at: string }>(
      "SELECT retry_count, last_retry_code, retry_delay_ms, retry_scheduled_at FROM meridian.integration_sync_runs WHERE workspace_id = $1 AND run_id = $2",
      [scope.workspaceId, runOne.runId],
    )).rows[0];
    assert.deepEqual([retryRow.retry_count, retryRow.last_retry_code, retryRow.retry_delay_ms], [1, "rate_limited", 1_000]);
    assert.ok(retryRow.retry_scheduled_at);

    const first = committed(scope, "order-persisted");
    assert.deepEqual(await store.commitPage(page(runOne, null, 0, "page-2", [first], "watermark-1")), {
      inserted: 1, unchanged: 0, updated: 0, conflicts: 0,
    });
    assert.deepEqual(await store.getCheckpoint(scope, "orders"), { cursor: "page-2", watermark: "watermark-1", revision: 1 });
    assert.deepEqual(await store.commitPage(page(runOne, "page-2", 1, null, [first], "watermark-2")), {
      inserted: 0, unchanged: 1, updated: 0, conflicts: 0,
    });
    assert.deepEqual(await store.getCheckpoint(scope, "orders"), { cursor: null, watermark: "watermark-2", revision: 2 });
    await store.finishRun(runSummary(runOne, "completed", "2026-11-18T12:30:00.000Z", {
      pagesRead: 2, sourceRecords: 2, normalizedRecords: 2, inserted: 1, unchanged: 1,
    }));
    await store.finishRun(runSummary(runOne, "completed", "2026-11-18T12:30:00.000Z", {
      pagesRead: 2, sourceRecords: 2, normalizedRecords: 2, inserted: 1, unchanged: 1,
    }));
    const finishedRetry = (await db.query<{ retry_count: number; last_retry_code: string; retry_scheduled_at: string | null }>(
      "SELECT retry_count, last_retry_code, retry_scheduled_at FROM meridian.integration_sync_runs WHERE workspace_id = $1 AND run_id = $2",
      [scope.workspaceId, runOne.runId],
    )).rows[0];
    assert.deepEqual(finishedRetry, { retry_count: 1, last_retry_code: "rate_limited", retry_scheduled_at: null });
    await assert.rejects(store.startRun(runOne), /already been used/);

    const runTwo = run(scope, randomUUID(), "2026-11-18T13:00:00.000Z");
    await store.startRun(runTwo);
    await store.recordRetry({ ...retry, runId: runTwo.runId, retryCount: 1, retryScheduledAt: "2026-11-18T13:00:02.000Z" });
    assert.deepEqual(await store.commitPage(page(runTwo, null, 2, null, [committed(scope, "order-persisted", "2")], "watermark-3")), {
      inserted: 0, unchanged: 0, updated: 1, conflicts: 0,
    });
    await store.finishRun(runSummary(runTwo, "completed", "2026-11-18T13:10:00.000Z", {
      pagesRead: 1, sourceRecords: 1, normalizedRecords: 1, updated: 1,
    }));
    const current = (await db.query<{ record_revision: number; content_sha256: string; status: string }>(`SELECT record_revision, content_sha256,
      record->>'status' AS status FROM meridian.integration_records WHERE workspace_id = $1 AND external_id = 'order-persisted'`, [scope.workspaceId])).rows[0];
    assert.deepEqual(current, { record_revision: 2, content_sha256: "d".repeat(64), status: "REFUNDED" });
    assert.equal((await db.query<{ count: number }>("SELECT count(*)::integer AS count FROM meridian.integration_record_history WHERE workspace_id = $1", [scope.workspaceId])).rows[0].count, 2);
    assert.equal((await store.getConnection(scope))?.lastSuccessfulSyncAt, "2026-11-18T13:10:00.000Z");

    const runCasWin = run(scope, randomUUID(), "2026-11-18T14:00:00.000Z");
    const runCasLose = run(scope, randomUUID(), "2026-11-18T14:00:00.000Z");
    await store.startRun(runCasWin); await store.startRun(runCasLose);
    assert.deepEqual(await store.commitPage(page(runCasWin, null, 3, "cas-next", [committed(scope, "cas-winner")], "watermark-4")), {
      inserted: 1, unchanged: 0, updated: 0, conflicts: 0,
    });
    assert.deepEqual(await store.commitPage(page(runCasLose, null, 3, "should-not-advance", [committed(scope, "cas-loser")])), {
      inserted: 0, unchanged: 0, updated: 0, conflicts: 1,
    });
    assert.deepEqual(await store.getCheckpoint(scope, "orders"), { cursor: "cas-next", watermark: "watermark-4", revision: 4 });
    assert.equal((await db.query<{ count: number }>("SELECT count(*)::integer AS count FROM meridian.integration_records WHERE workspace_id = $1 AND external_id = 'cas-loser'", [scope.workspaceId])).rows[0].count, 0);
    await store.finishRun(runSummary(runCasWin, "completed", "2026-11-18T14:10:00.000Z", { inserted: 1, pagesRead: 1, sourceRecords: 1, normalizedRecords: 1 }));
    await store.finishRun(runSummary(runCasLose, "blocked", "2026-11-18T14:11:00.000Z", {}, "record_conflict"));

    await assert.rejects(rollbackIntegrationPersistence(db), /contains persistent data/);
    assert.equal((await db.query<{ version: number }>("SELECT max(version)::integer AS version FROM meridian.schema_versions")).rows[0].version, 12);

    const secondScope = await createScope(db, "tenant-b"); scopes.push(secondScope);
    assert.equal(await store.getConnection(secondScope), null);
    const { connection: secondConnection } = await authorizeFixture(db, secondScope);
    assert.notEqual(secondConnection?.id, connection?.id);
    const secondRun = run(secondScope, runOne.runId, "2026-11-18T15:00:00.000Z");
    await store.startRun(secondRun);
    assert.deepEqual(await store.getCheckpoint(secondScope, "orders"), { cursor: null, watermark: null, revision: 0 });
    const sameExternal = committed(secondScope, "order-persisted");
    assert.notEqual(sameExternal.idempotencyKey, first.idempotencyKey);
    assert.deepEqual(await store.commitPage(page(secondRun, null, 0, null, [sameExternal])), {
      inserted: 1, unchanged: 0, updated: 0, conflicts: 0,
    });
    assert.deepEqual(await store.getCheckpoint(scope, "orders"), { cursor: "cas-next", watermark: "watermark-4", revision: 4 });
    assert.deepEqual(await store.getCheckpoint(secondScope, "orders"), { cursor: null, watermark: null, revision: 1 });
    assert.equal((await db.query<{ count: number }>("SELECT count(*)::integer AS count FROM meridian.integration_records WHERE workspace_id = $1", [scope.workspaceId])).rows[0].count, 2);
    assert.equal((await db.query<{ count: number }>("SELECT count(*)::integer AS count FROM meridian.integration_records WHERE workspace_id = $1", [secondScope.workspaceId])).rows[0].count, 1);
    await store.finishRun(runSummary(secondRun, "completed", "2026-11-18T15:10:00.000Z", { inserted: 1, pagesRead: 1, sourceRecords: 1, normalizedRecords: 1 }));

    const concurrencyScope = await createScope(db, "concurrency"); scopes.push(concurrencyScope);
    const { store: concurrentStore } = await authorizeFixture(db, concurrencyScope);
    const concurrentRunA = run(concurrencyScope, randomUUID(), "2026-11-18T16:00:00.000Z");
    const concurrentRunB = run(concurrencyScope, randomUUID(), "2026-11-18T16:00:00.000Z");
    await concurrentStore.startRun(concurrentRunA); await concurrentStore.startRun(concurrentRunB);
    const outcomes = await Promise.all([
      concurrentStore.commitPage(page(concurrentRunA, null, 0, "race-a", [committed(concurrencyScope, "race-a")])),
      concurrentStore.commitPage(page(concurrentRunB, null, 0, "race-b", [committed(concurrencyScope, "race-b")])),
    ]);
    assert.equal(outcomes.filter(({ conflicts }) => conflicts === 0).length, 1);
    assert.equal(outcomes.filter(({ conflicts }) => conflicts === 1).length, 1);
    assert.equal((await concurrentStore.getCheckpoint(concurrencyScope, "orders"))?.revision, 1);
    assert.equal((await db.query<{ count: number }>("SELECT count(*)::integer AS count FROM meridian.integration_records WHERE workspace_id = $1", [concurrencyScope.workspaceId])).rows[0].count, 1);
    const winner = outcomes[0].conflicts === 0 ? concurrentRunA : concurrentRunB;
    const loser = winner.runId === concurrentRunA.runId ? concurrentRunB : concurrentRunA;
    await concurrentStore.finishRun(runSummary(winner, "completed", "2026-11-18T16:10:00.000Z", { inserted: 1, pagesRead: 1, sourceRecords: 1, normalizedRecords: 1 }));
    await concurrentStore.finishRun(runSummary(loser, "blocked", "2026-11-18T16:11:00.000Z", {}, "record_conflict"));

    const bulkScope = await createScope(db, "bulk-page"); scopes.push(bulkScope);
    const { store: bulkStore } = await authorizeFixture(db, bulkScope);
    const bulkRun = run(bulkScope, randomUUID(), "2026-11-18T16:30:00.000Z");
    await bulkStore.startRun(bulkRun);
    const bulkRecords = Array.from({ length: 251 }, (_, index) => committed(bulkScope, `bulk-${index}`));
    assert.deepEqual(await bulkStore.commitPage(page(bulkRun, null, 0, null, bulkRecords)), {
      inserted: 251, unchanged: 0, updated: 0, conflicts: 0,
    });
    assert.equal((await db.query<{ count: number }>("SELECT count(*)::integer AS count FROM meridian.integration_record_history WHERE workspace_id = $1", [bulkScope.workspaceId])).rows[0].count, 251);
    await bulkStore.finishRun(runSummary(bulkRun, "completed", "2026-11-18T16:31:00.000Z", {
      pagesRead: 1, sourceRecords: 251, normalizedRecords: 251, inserted: 251,
    }));

    const rollbackScope = await createScope(db, "atomic-rollback"); scopes.push(rollbackScope);
    const { store: rollbackStore } = await authorizeFixture(db, rollbackScope);
    const rollbackRun = run(rollbackScope, randomUUID(), "2026-11-18T17:00:00.000Z");
    await rollbackStore.startRun(rollbackRun);
    const suffix = randomUUID().replaceAll("-", "");
    const functionName = `meridian.integration_test_fail_${suffix}`;
    const triggerName = `integration_test_fail_${suffix}`;
    await db.exec(`CREATE FUNCTION ${functionName}() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN RAISE EXCEPTION 'synthetic integration history failure' USING ERRCODE = 'P0001'; END; $$;
      CREATE TRIGGER ${triggerName} BEFORE INSERT ON meridian.integration_record_history
      FOR EACH ROW EXECUTE FUNCTION ${functionName}();`);
    try {
      await assert.rejects(rollbackStore.commitPage(page(rollbackRun, null, 0, "must-rollback", [committed(rollbackScope, "rollback-row")])));
      assert.deepEqual(await rollbackStore.getCheckpoint(rollbackScope, "orders"), { cursor: null, watermark: null, revision: 0 });
      assert.equal((await db.query<{ count: number }>("SELECT count(*)::integer AS count FROM meridian.integration_records WHERE workspace_id = $1", [rollbackScope.workspaceId])).rows[0].count, 0);
      assert.equal((await db.query<{ count: number }>("SELECT count(*)::integer AS count FROM meridian.integration_record_history WHERE workspace_id = $1", [rollbackScope.workspaceId])).rows[0].count, 0);
    } finally {
      await db.exec(`DROP TRIGGER ${triggerName} ON meridian.integration_record_history; DROP FUNCTION ${functionName}();`);
    }
    await rollbackStore.finishRun(runSummary(rollbackRun, "failed", "2026-11-18T17:05:00.000Z", {}, "store_error"));

    const rls = await db.query<{ relrowsecurity: boolean }>(`SELECT relrowsecurity FROM pg_class
      WHERE oid = 'meridian.integration_records'::regclass`);
    assert.equal(rls.rows[0]?.relrowsecurity, false, "RLS is not enabled for this application-role migration");
  } finally {
    for (const scope of scopes.reverse()) await cleanupScope(db, scope);
  }
}

test("PostgreSQL store persists scoped metadata, runs, retry state, checkpoints and versioned records in PGlite", { timeout: 60_000 }, async () => {
  const db = await embeddedDatabase();
  try { await exercisePostgresStore(db); } finally { await db.close(); }
});
test("file-backed store checkpoint and record history survive a database restart", { timeout: 35_000 }, async () => {
  const dir = await mkdtemp(join(tmpdir(), "meridian-integration-restart-"));
  let db: Awaited<ReturnType<typeof embeddedDatabase>> | undefined;
  let scope: IntegrationScope | undefined;
  try {
    db = await embeddedDatabase(dir);
    scope = await createScope(db, "restart");
    const { store } = await authorizeFixture(db, scope);
    const runStart = run(scope, randomUUID(), "2026-11-18T18:00:00.000Z");
    await store.startRun(runStart);
    await store.commitPage(page(runStart, null, 0, null, [committed(scope, "restart-order")], "restart-watermark"));
    await store.finishRun(runSummary(runStart, "completed", "2026-11-18T18:10:00.000Z", {
      pagesRead: 1, sourceRecords: 1, normalizedRecords: 1, inserted: 1,
    }));
    await db.close(); db = undefined;

    db = await embeddedDatabase(dir);
    const restartedStore = new PostgresIntegrationSyncStore(db);
    assert.deepEqual(await restartedStore.getCheckpoint(scope, "orders"), { cursor: null, watermark: "restart-watermark", revision: 1 });
    assert.equal((await restartedStore.getConnection(scope))?.lastSuccessfulSyncAt, "2026-11-18T18:10:00.000Z");
    assert.equal((await db.query<{ count: number }>("SELECT count(*)::integer AS count FROM meridian.integration_record_history WHERE workspace_id = $1", [scope.workspaceId])).rows[0].count, 1);
    await cleanupScope(db, scope); scope = undefined;
  } finally {
    try { if (scope && db) await cleanupScope(db, scope); } finally { try { await db?.close(); } finally { await rm(dir, { recursive: true, force: true }); } }
  }
});
test("native PostgreSQL enforces integration CAS, atomic rollback, idempotency and tenant isolation", { skip: !nativeUrl, timeout: 60_000 }, async () => {
  const db = await postgresDatabase(nativeUrl!);
  try { await exercisePostgresStore(db); } finally { await db.close(); }
});
