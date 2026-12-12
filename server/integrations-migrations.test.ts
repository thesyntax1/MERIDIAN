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
import { rollbackIntegrationSchema, rollbackIntegrationSchemaInTransaction } from "./integrations/migrations";
import { migrations, schemaVersion } from "./schema";

const versions = (awaitable: { rows: { version: number }[] }) => awaitable.rows.map(({ version }) => version);

test("v11 upgrades through v12/v13 and an empty guarded rollback/re-upgrade preserves the legacy ledger", { timeout: 35_000 }, async () => {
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
    assert.equal(schemaVersion, 13);
    assert.deepEqual(versions(await db.query<{ version: number }>("SELECT version FROM meridian.schema_versions ORDER BY version")),
      Array.from({ length: 13 }, (_, index) => index + 1));
    assert.deepEqual((await db.query("SELECT workspace_id, version, digest, row_count FROM meridian.ledger_imports WHERE workspace_id = $1", [workspaceId])).rows,
      [{ workspace_id: workspaceId, version: 1, digest: "a".repeat(64), row_count: 1 }]);
    assert.ok((await db.query("SELECT to_regclass('meridian.integration_connections') AS name")).rows[0].name);

    await rollbackIntegrationSchema(db);
    assert.deepEqual(versions(await db.query<{ version: number }>("SELECT version FROM meridian.schema_versions ORDER BY version")),
      Array.from({ length: 11 }, (_, index) => index + 1));
    assert.equal((await db.query("SELECT to_regclass('meridian.integration_connections') AS name")).rows[0].name, null);
    assert.equal((await db.query<{ count: number }>("SELECT count(*)::integer AS count FROM meridian.ledger_imports WHERE workspace_id = $1", [workspaceId])).rows[0].count, 1);
    await db.close(); db = undefined;

    db = await embeddedDatabase(dir);
    assert.equal((await db.query<{ version: number }>("SELECT max(version)::integer AS version FROM meridian.schema_versions")).rows[0].version, 13);
    assert.equal((await db.query<{ count: number }>("SELECT count(*)::integer AS count FROM meridian.ledger_imports WHERE workspace_id = $1", [workspaceId])).rows[0].count, 1);
  } finally {
    try { await db?.close(); } finally { try { await old?.close(); } finally { await rm(dir, { recursive: true, force: true }); } }
  }
});

test("v13 preserves existing v12 history while adding scope binding and update/delete protection", { timeout: 35_000 }, async () => {
  const db = new PGlite();
  await db.waitReady;
  try {
    for (const migration of migrations.filter(({ version }) => version <= 12)) await db.exec(migration.sql);
    await db.exec(`CREATE TABLE meridian.schema_versions (version integer PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now());
      INSERT INTO meridian.schema_versions(version) SELECT generate_series(1, 12);`);

    const workspaceId = randomUUID(), scope = scopeForWorkspace(workspaceId), connectionId = randomUUID(), runId = randomUUID(), recordId = randomUUID();
    const runStartedAt = "2026-11-18T11:00:00.000Z", runFinishedAt = "2026-11-18T11:05:00.000Z";
    const fixture = committed(scope, "existing-v12-history");
    await db.query("INSERT INTO meridian.workspaces (id, name) VALUES ($1, 'Existing v12 history')", [workspaceId]);
    await db.query(`INSERT INTO meridian.integration_connections
      (id, workspace_id, store_id, sales_channel_id, target_id, provider_id, market, external_account_id,
       status, authentication_method, api_version, granted_scopes)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'authorized', 'api_key', 'v12-fixture', '[]'::jsonb)`,
    [connectionId, scope.workspaceId, scope.storeId, scope.salesChannelId, scope.targetId, scope.providerId, scope.market, scope.externalAccountId]);
    await db.query(`INSERT INTO meridian.integration_sync_runs
      (workspace_id, run_id, store_id, sales_channel_id, target_id, provider_id, market, external_account_id,
       resource, status, started_at, finished_at)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'orders', 'completed', $9, $10)`,
    [scope.workspaceId, runId, scope.storeId, scope.salesChannelId, scope.targetId, scope.providerId, scope.market, scope.externalAccountId, runStartedAt, runFinishedAt]);
    await db.query(`INSERT INTO meridian.integration_records
      (id, workspace_id, store_id, sales_channel_id, target_id, provider_id, market, external_account_id,
       resource, kind, external_id, idempotency_key, content_sha256, record, record_revision, first_run_id, last_run_id)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'orders', 'order', $9, $10, $11, $12::jsonb, 1, $13, $13)`,
    [recordId, scope.workspaceId, scope.storeId, scope.salesChannelId, scope.targetId, scope.providerId, scope.market,
      scope.externalAccountId, fixture.record.externalId, fixture.idempotencyKey, fixture.contentSha256, JSON.stringify(fixture.record), runId]);
    await db.query(`INSERT INTO meridian.integration_record_history
      (workspace_id, record_id, record_revision, run_id, store_id, sales_channel_id, target_id, provider_id, market,
       external_account_id, resource, change_kind, content_sha256, record, observed_at)
      VALUES ($1, $2, 1, $3, $4, $5, $6, $7, $8, $9, 'orders', 'inserted', $10, $11::jsonb, $12)`,
    [scope.workspaceId, recordId, runId, scope.storeId, scope.salesChannelId, scope.targetId, scope.providerId, scope.market,
      scope.externalAccountId, fixture.contentSha256, JSON.stringify(fixture.record), testInstant]);

    const before = (await db.query(`SELECT workspace_id::text, record_id::text, record_revision, run_id, store_id, sales_channel_id,
      target_id, provider_id, market, external_account_id, resource, change_kind, content_sha256, record::text AS record,
      observed_at::text, created_at::text FROM meridian.integration_record_history`)).rows;
    const historyMigration = migrations.find(({ version }) => version === 13);
    assert.ok(historyMigration);
    await db.transaction(async (tx) => {
      await tx.exec(historyMigration.sql);
      await tx.query("INSERT INTO meridian.schema_versions (version) VALUES (13)");
    });
    const after = (await db.query(`SELECT workspace_id::text, record_id::text, record_revision, run_id, store_id, sales_channel_id,
      target_id, provider_id, market, external_account_id, resource, change_kind, content_sha256, record::text AS record,
      observed_at::text, created_at::text FROM meridian.integration_record_history`)).rows;
    assert.deepEqual(after, before, "v13 must not rewrite existing history rows");
    assert.deepEqual(versions(await db.query<{ version: number }>("SELECT version FROM meridian.schema_versions ORDER BY version")),
      Array.from({ length: 13 }, (_, index) => index + 1));
    await assert.rejects(db.query("UPDATE meridian.integration_record_history SET content_sha256 = $1", ["f".repeat(64)]),
      (error) => hasDatabaseError(error, "55000"));
    await assert.rejects(db.query("DELETE FROM meridian.integration_record_history"),
      (error) => hasDatabaseError(error, "55000"));
    await assert.rejects(rollbackIntegrationSchema(db), /contains persistent data/);
    const retained = (await db.query(`SELECT workspace_id::text, record_id::text, record_revision, run_id, store_id, sales_channel_id,
      target_id, provider_id, market, external_account_id, resource, change_kind, content_sha256, record::text AS record,
      observed_at::text, created_at::text FROM meridian.integration_record_history`)).rows;
    assert.deepEqual(retained, after);
  } finally { await db.close(); }
});

type IsolatedNativeDatabase = { connectionString: string; drop(): Promise<void> };
async function createIsolatedNativeDatabase(parentConnectionString: string): Promise<IsolatedNativeDatabase> {
  const { Client } = await import("pg");
  const admin = new Client({ connectionString: parentConnectionString, connectionTimeoutMillis: 5_000, statement_timeout: 12_000 });
  await admin.connect();
  const databaseName = `meridian_integration_${randomUUID().replaceAll("-", "")}`;
  let created = false;
  try {
    await admin.query(`CREATE DATABASE "${databaseName}"`);
    created = true;
    const isolatedUrl = new URL(parentConnectionString);
    isolatedUrl.pathname = `/${databaseName}`;
    let dropped = false;
    return {
      connectionString: isolatedUrl.toString(),
      async drop() {
        if (dropped) return;
        try {
          await admin.query("SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1 AND pid <> pg_backend_pid()", [databaseName]);
          await admin.query(`DROP DATABASE IF EXISTS "${databaseName}"`);
          dropped = true;
        } finally { await admin.end(); }
      },
    };
  } catch (error) {
    try { if (created) await admin.query(`DROP DATABASE IF EXISTS "${databaseName}"`); }
    finally { await admin.end(); }
    throw error;
  }
}

async function readLegacyLedgerSnapshot(db: Database, workspaceId: string) {
  const imports = await db.query(`SELECT workspace_id::text, version, account_id::text, digest, row_count, duplicate_count, files
    FROM meridian.ledger_imports WHERE workspace_id = $1 ORDER BY version`, [workspaceId]);
  const events = await db.query(`SELECT workspace_id::text, version, kind, channel, event_id, payload, file_name, record_no
    FROM meridian.ledger_events WHERE workspace_id = $1 ORDER BY kind, channel, event_id`, [workspaceId]);
  return { imports: imports.rows, events: events.rows };
}

async function readHistorySnapshot(db: Database, workspaceId: string) {
  return (await db.query(`SELECT workspace_id::text, record_id::text, record_revision, run_id, store_id, sales_channel_id,
    target_id, provider_id, market, external_account_id, resource, change_kind, content_sha256, record,
    observed_at, created_at FROM meridian.integration_record_history WHERE workspace_id = $1 ORDER BY record_id, record_revision`,
  [workspaceId])).rows;
}

async function seedNativeV12History(connectionString: string) {
  const { Client } = await import("pg");
  const client = new Client({ connectionString, connectionTimeoutMillis: 5_000, statement_timeout: 12_000 });
  const workspaceId = randomUUID(), scope = scopeForWorkspace(workspaceId), connectionId = randomUUID(), runId = randomUUID(), recordId = randomUUID();
  const fixture = committed(scope, "pre-v13-history");
  try {
    await client.connect();
    for (const migration of migrations.filter(({ version }) => version <= 12)) await client.query(migration.sql);
    await client.query(`CREATE TABLE meridian.schema_versions (version integer PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now());
      INSERT INTO meridian.schema_versions(version) SELECT generate_series(1, 12);`);
    await client.query("INSERT INTO meridian.workspaces (id, name) VALUES ($1, 'Native v12 history fixture')", [workspaceId]);
    await client.query(`INSERT INTO meridian.integration_connections
      (id, workspace_id, store_id, sales_channel_id, target_id, provider_id, market, external_account_id,
       status, authentication_method, api_version, granted_scopes)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'authorized', 'api_key', 'v12-native', '[]'::jsonb)`,
    [connectionId, scope.workspaceId, scope.storeId, scope.salesChannelId, scope.targetId, scope.providerId, scope.market, scope.externalAccountId]);
    await client.query(`INSERT INTO meridian.integration_sync_runs
      (workspace_id, run_id, store_id, sales_channel_id, target_id, provider_id, market, external_account_id,
       resource, status, started_at, finished_at)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'orders', 'completed', $9, $10)`,
    [scope.workspaceId, runId, scope.storeId, scope.salesChannelId, scope.targetId, scope.providerId, scope.market,
      scope.externalAccountId, "2026-11-18T11:00:00.000Z", "2026-11-18T11:05:00.000Z"]);
    await client.query(`INSERT INTO meridian.integration_records
      (id, workspace_id, store_id, sales_channel_id, target_id, provider_id, market, external_account_id,
       resource, kind, external_id, idempotency_key, content_sha256, record, record_revision, first_run_id, last_run_id)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'orders', 'order', $9, $10, $11, $12::jsonb, 1, $13, $13)`,
    [recordId, scope.workspaceId, scope.storeId, scope.salesChannelId, scope.targetId, scope.providerId, scope.market,
      scope.externalAccountId, fixture.record.externalId, fixture.idempotencyKey, fixture.contentSha256,
      JSON.stringify(fixture.record), runId]);
    await client.query(`INSERT INTO meridian.integration_record_history
      (workspace_id, record_id, record_revision, run_id, store_id, sales_channel_id, target_id, provider_id, market,
       external_account_id, resource, change_kind, content_sha256, record, observed_at)
      VALUES ($1, $2, 1, $3, $4, $5, $6, $7, $8, $9, 'orders', 'inserted', $10, $11::jsonb, $12)`,
    [scope.workspaceId, recordId, runId, scope.storeId, scope.salesChannelId, scope.targetId, scope.providerId,
      scope.market, scope.externalAccountId, fixture.contentSha256, JSON.stringify(fixture.record), testInstant]);
    const history = await client.query(`SELECT workspace_id::text, record_id::text, record_revision, run_id, store_id, sales_channel_id,
      target_id, provider_id, market, external_account_id, resource, change_kind, content_sha256, record,
      observed_at, created_at FROM meridian.integration_record_history WHERE workspace_id = $1 ORDER BY record_id, record_revision`,
    [workspaceId]);
    return { workspaceId, history: history.rows };
  } finally { await client.end(); }
}

const nativeUrl = process.env.MERIDIAN_TEST_DATABASE_URL;
test("native PostgreSQL applies fresh and v11-upgrade migrations and guards empty-only rollback", { skip: !nativeUrl, timeout: 120_000 }, async () => {
  const fresh = await createIsolatedNativeDatabase(nativeUrl!);
  let upgraded: IsolatedNativeDatabase | undefined;
  let v12HistoryNative: IsolatedNativeDatabase | undefined;
  let freshDb: Database | undefined;
  let upgradedDb: Database | undefined;
  let v12HistoryDb: Database | undefined;
  let populatedScope: IntegrationScope | undefined;
  try {
    freshDb = await postgresDatabase(fresh.connectionString);
    assert.deepEqual(versions(await freshDb.query<{ version: number }>("SELECT version FROM meridian.schema_versions ORDER BY version")),
      Array.from({ length: 13 }, (_, index) => index + 1));
    assert.ok((await freshDb.query("SELECT to_regclass('meridian.integration_record_history') AS name")).rows[0].name);
    assert.equal((await freshDb.query<{ count: number }>(`SELECT count(*)::integer AS count FROM pg_trigger
      WHERE tgrelid = 'meridian.integration_record_history'::regclass AND tgname = 'meridian_integration_record_history_no_mutation'
        AND NOT tgisinternal`)).rows[0].count, 1);
    const rollbackProbe = new Error("rollback probe");
    await assert.rejects(freshDb.transaction(async (tx) => {
      await rollbackIntegrationSchemaInTransaction(tx);
      assert.deepEqual(versions(await tx.query<{ version: number }>("SELECT version FROM meridian.schema_versions ORDER BY version")),
        Array.from({ length: 11 }, (_, index) => index + 1));
      throw rollbackProbe;
    }), (error) => error === rollbackProbe);
    assert.equal((await freshDb.query<{ version: number }>("SELECT max(version)::integer AS version FROM meridian.schema_versions")).rows[0].version, 13);

    await rollbackIntegrationSchema(freshDb);
    assert.deepEqual(versions(await freshDb.query<{ version: number }>("SELECT version FROM meridian.schema_versions ORDER BY version")),
      Array.from({ length: 11 }, (_, index) => index + 1));
    assert.equal((await freshDb.query("SELECT to_regclass('meridian.integration_connections') AS name")).rows[0].name, null);
    assert.ok((await freshDb.query("SELECT to_regclass('meridian.ledger_imports') AS name")).rows[0].name);
    await freshDb.close(); freshDb = undefined;

    freshDb = await postgresDatabase(fresh.connectionString);
    assert.equal((await freshDb.query<{ version: number }>("SELECT max(version)::integer AS version FROM meridian.schema_versions")).rows[0].version, 13);
    await freshDb.close(); freshDb = undefined;

    upgraded = await createIsolatedNativeDatabase(nativeUrl!);
    const { Client } = await import("pg");
    const raw = new Client({ connectionString: upgraded.connectionString, connectionTimeoutMillis: 5_000, statement_timeout: 12_000 });
    const workspaceId = randomUUID(), accountId = randomUUID();
    try {
      await raw.connect();
      for (const migration of migrations.filter(({ version }) => version <= 11)) await raw.query(migration.sql);
      await raw.query(`CREATE TABLE meridian.schema_versions (version integer PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now());
        INSERT INTO meridian.schema_versions(version) SELECT generate_series(1, 11);`);
      await raw.query("INSERT INTO meridian.workspaces (id, name) VALUES ($1, 'PostgreSQL v11 upgrade fixture')", [workspaceId]);
      await raw.query("INSERT INTO meridian.accounts (id, workspace_id, email, password_hash) VALUES ($1, $2, $3, 'test-hash')", [
        accountId, workspaceId, `pg-v11-${workspaceId}@example.invalid`,
      ]);
      await raw.query(`INSERT INTO meridian.ledger_imports
        (workspace_id, version, account_id, digest, row_count, duplicate_count, files)
        VALUES ($1, 1, $2, $3, 1, 0, $4::jsonb)`, [
        workspaceId, accountId, "b".repeat(64), JSON.stringify([{ kind: "sales", name: "pg-v11-ledger.csv" }]),
      ]);
      await raw.query(`INSERT INTO meridian.ledger_events
        (workspace_id, version, kind, channel, event_id, payload, file_name, record_no)
        VALUES ($1, 1, 'sale', 'Trendyol', 'pg-v11-sale-1', $2::jsonb, 'pg-v11-ledger.csv', 2)`, [
        workspaceId, JSON.stringify({ kind: "sale", channel: "Trendyol", id: "pg-v11-sale-1", orderId: "order-1", lineId: "line-1" }),
      ]);
    } finally { await raw.end(); }

    upgradedDb = await postgresDatabase(upgraded.connectionString);
    const ledgerBeforeRollback = await readLegacyLedgerSnapshot(upgradedDb, workspaceId);
    assert.deepEqual(versions(await upgradedDb.query<{ version: number }>("SELECT version FROM meridian.schema_versions ORDER BY version")),
      Array.from({ length: 13 }, (_, index) => index + 1));
    assert.deepEqual(ledgerBeforeRollback, {
      imports: [{ workspace_id: workspaceId, version: 1, account_id: accountId, digest: "b".repeat(64), row_count: 1,
        duplicate_count: 0, files: [{ kind: "sales", name: "pg-v11-ledger.csv" }] }],
      events: [{ workspace_id: workspaceId, version: 1, kind: "sale", channel: "Trendyol", event_id: "pg-v11-sale-1",
        payload: { kind: "sale", channel: "Trendyol", id: "pg-v11-sale-1", orderId: "order-1", lineId: "line-1" },
        file_name: "pg-v11-ledger.csv", record_no: 2 }],
    });

    await rollbackIntegrationSchema(upgradedDb);
    assert.deepEqual(versions(await upgradedDb.query<{ version: number }>("SELECT version FROM meridian.schema_versions ORDER BY version")),
      Array.from({ length: 11 }, (_, index) => index + 1));
    assert.deepEqual(await readLegacyLedgerSnapshot(upgradedDb, workspaceId), ledgerBeforeRollback);
    await upgradedDb.close(); upgradedDb = undefined;

    upgradedDb = await postgresDatabase(upgraded.connectionString);
    assert.equal((await upgradedDb.query<{ version: number }>("SELECT max(version)::integer AS version FROM meridian.schema_versions")).rows[0].version, 13);
    assert.deepEqual(await readLegacyLedgerSnapshot(upgradedDb, workspaceId), ledgerBeforeRollback);

    v12HistoryNative = await createIsolatedNativeDatabase(nativeUrl!);
    const v12History = await seedNativeV12History(v12HistoryNative.connectionString);
    v12HistoryDb = await postgresDatabase(v12HistoryNative.connectionString);
    assert.equal((await v12HistoryDb.query<{ version: number }>("SELECT max(version)::integer AS version FROM meridian.schema_versions")).rows[0].version, 13);
    assert.deepEqual(await readHistorySnapshot(v12HistoryDb, v12History.workspaceId), v12History.history,
      "the v12-to-v13 migration must leave pre-existing history unchanged");
    await assert.rejects(v12HistoryDb.query("UPDATE meridian.integration_record_history SET content_sha256 = $1", ["f".repeat(64)]),
      (error) => hasDatabaseError(error, "55000"));
    await assert.rejects(v12HistoryDb.query("DELETE FROM meridian.integration_record_history"),
      (error) => hasDatabaseError(error, "55000"));
    assert.deepEqual(await readHistorySnapshot(v12HistoryDb, v12History.workspaceId), v12History.history);

    populatedScope = await createScope(upgradedDb, "native-populated-rollback-guard");
    const { store } = await authorizeFixture(upgradedDb, populatedScope);
    const populatedRun = run(populatedScope, randomUUID(), "2026-11-18T20:00:00.000Z");
    await store.startRun(populatedRun);
    assert.deepEqual(await store.commitPage(page(populatedRun, null, 0, null, [committed(populatedScope, "native-rollback-guard")])),
      { inserted: 1, unchanged: 0, updated: 0, conflicts: 0 });
    await assert.rejects(rollbackIntegrationSchema(upgradedDb), /contains persistent data/);
    assert.equal((await upgradedDb.query<{ version: number }>("SELECT max(version)::integer AS version FROM meridian.schema_versions")).rows[0].version, 13);
    assert.equal((await upgradedDb.query<{ count: number }>("SELECT count(*)::integer AS count FROM meridian.integration_record_history WHERE workspace_id = $1", [populatedScope.workspaceId])).rows[0].count, 1);
    assert.deepEqual(await readLegacyLedgerSnapshot(upgradedDb, workspaceId), ledgerBeforeRollback);
  } finally {
    try {
      if (populatedScope && upgradedDb) await cleanupScope(upgradedDb, populatedScope);
    } finally {
      try { await upgradedDb?.close(); } finally {
        try { await v12HistoryDb?.close(); } finally {
          try { await freshDb?.close(); } finally {
            try { await upgraded?.drop(); } finally {
              try { await v12HistoryNative?.drop(); } finally { await fresh.drop(); }
            }
          }
        }
      }
    }
  }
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
function hasDatabaseError(error: unknown, code: string, constraint?: string) {
  if (!error || typeof error !== "object" || !("code" in error) || (error as { code?: unknown }).code !== code) return false;
  return constraint === undefined || ("constraint" in error && (error as { constraint?: unknown }).constraint === constraint);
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
  // Test-only owner cleanup runs inside an isolated database; ordinary DML remains trigger-protected.
  await db.transaction(async (tx) => {
    await tx.query("DROP TRIGGER meridian_integration_record_history_no_mutation ON meridian.integration_record_history");
    await tx.query("DELETE FROM meridian.integration_record_history WHERE workspace_id = $1", [workspaceId]);
    await tx.query("DELETE FROM meridian.integration_records WHERE workspace_id = $1", [workspaceId]);
    await tx.query("DELETE FROM meridian.integration_checkpoints WHERE workspace_id = $1", [workspaceId]);
    await tx.query("DELETE FROM meridian.integration_sync_runs WHERE workspace_id = $1", [workspaceId]);
    await tx.query("DELETE FROM meridian.integration_connections WHERE workspace_id = $1", [workspaceId]);
    await tx.query("DELETE FROM meridian.workspaces WHERE id = $1", [workspaceId]);
    await tx.query(`CREATE TRIGGER meridian_integration_record_history_no_mutation
      BEFORE UPDATE OR DELETE ON meridian.integration_record_history
      FOR EACH ROW EXECUTE FUNCTION meridian.reject_integration_history_mutation()`);
  });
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
    const mismatchedScopes: IntegrationScope[] = [
      { ...scope, storeId: "store-other" },
      { ...scope, salesChannelId: "channel-other" },
      { ...scope, targetId: "target-other" },
      { ...scope, providerId: "provider-other" },
      { ...scope, market: "EU" },
      { ...scope, externalAccountId: "seller-other" },
    ];
    for (const mismatchedScope of mismatchedScopes) {
      assert.equal(await store.getConnection(mismatchedScope), null);
      assert.equal(await store.getCheckpoint(mismatchedScope, "orders"), null);
      const mismatchedRun = { ...runOne, scope: mismatchedScope };
      await assert.rejects(store.startRun({ ...mismatchedRun, runId: randomUUID() }), /not authorized/);
      await assert.rejects(store.recordRetry({ ...retry, scope: mismatchedScope }), /not active in this scope/);
      await assert.rejects(store.commitPage(page(mismatchedRun, null, 0, null, [])), /not active in this scope/);
      await assert.rejects(store.finishRun(runSummary(mismatchedRun, "failed", "2026-11-18T12:05:00.000Z")), /not active in this scope/);
    }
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
    const historyVersions = await db.query<{ record_revision: number; change_kind: string; content_sha256: string }>(`SELECT record_revision, change_kind, content_sha256
      FROM meridian.integration_record_history WHERE workspace_id = $1 ORDER BY record_revision`, [scope.workspaceId]);
    assert.deepEqual(historyVersions.rows, [
      { record_revision: 1, change_kind: "inserted", content_sha256: "c".repeat(64) },
      { record_revision: 2, change_kind: "updated", content_sha256: "d".repeat(64) },
    ]);
    assert.equal(historyVersions.rows.length, 2);
    const historyRow = (await db.query<{ record_id: string; record_revision: number }>(`SELECT record_id, record_revision
      FROM meridian.integration_record_history WHERE workspace_id = $1 ORDER BY record_revision LIMIT 1`, [scope.workspaceId])).rows[0];
    assert.ok(historyRow);
    await assert.rejects(db.query(`UPDATE meridian.integration_record_history SET content_sha256 = $3
      WHERE workspace_id = $1 AND record_id = $2 AND record_revision = 1`, [scope.workspaceId, historyRow.record_id, "f".repeat(64)]),
    (error) => hasDatabaseError(error, "55000"));
    await assert.rejects(db.query(`DELETE FROM meridian.integration_record_history
      WHERE workspace_id = $1 AND record_id = $2 AND record_revision = 1`, [scope.workspaceId, historyRow.record_id]),
    (error) => hasDatabaseError(error, "55000"));
    assert.equal((await db.query<{ count: number }>("SELECT count(*)::integer AS count FROM meridian.integration_record_history WHERE workspace_id = $1", [scope.workspaceId])).rows[0].count, 2);

    await assert.rejects(db.query(`INSERT INTO meridian.integration_records
      (id, workspace_id, store_id, sales_channel_id, target_id, provider_id, market, external_account_id, resource, kind,
       external_id, idempotency_key, content_sha256, record, record_revision, first_run_id, last_run_id)
      SELECT $1, workspace_id, store_id, sales_channel_id, target_id, provider_id, market, external_account_id, resource, kind,
        external_id, idempotency_key, content_sha256, record, record_revision, first_run_id, last_run_id
      FROM meridian.integration_records WHERE workspace_id = $2 AND external_id = $3`,
    [randomUUID(), scope.workspaceId, "order-persisted"]), (error) => hasDatabaseError(error, "23505"));

    const sameWorkspaceOtherScope = mismatchedScopes[0];
    const { store: otherScopeStore } = await authorizeFixture(db, sameWorkspaceOtherScope);
    const otherScopeRun = run(sameWorkspaceOtherScope, randomUUID(), "2026-11-18T13:20:00.000Z");
    await otherScopeStore.startRun(otherScopeRun);
    await assert.rejects(otherScopeStore.commitPage(page(otherScopeRun, null, 0, null, [committed(scope, "order-persisted")])),
      /Invalid normalized integration record/);
    assert.deepEqual(await otherScopeStore.getCheckpoint(sameWorkspaceOtherScope, "orders"), { cursor: null, watermark: null, revision: 0 });

    const wrongRunRecord = committed(sameWorkspaceOtherScope, "record-with-foreign-run");
    await assert.rejects(db.query(`INSERT INTO meridian.integration_records
      (id, workspace_id, store_id, sales_channel_id, target_id, provider_id, market, external_account_id, resource, kind,
       external_id, idempotency_key, content_sha256, record, record_revision, first_run_id, last_run_id)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'orders', $9, $10, $11, $12, $13::jsonb, 1, $14, $14)`, [
      randomUUID(), sameWorkspaceOtherScope.workspaceId, sameWorkspaceOtherScope.storeId, sameWorkspaceOtherScope.salesChannelId,
      sameWorkspaceOtherScope.targetId, sameWorkspaceOtherScope.providerId, sameWorkspaceOtherScope.market,
      sameWorkspaceOtherScope.externalAccountId, wrongRunRecord.record.kind, wrongRunRecord.record.externalId,
      wrongRunRecord.idempotencyKey, wrongRunRecord.contentSha256, JSON.stringify(wrongRunRecord.record), runOne.runId,
    ]), (error) => hasDatabaseError(error, "23503"));

    const sourceRecord = (await db.query<{ id: string; content_sha256: string; record: UniversalRecord }>(`SELECT id, content_sha256, record
      FROM meridian.integration_records WHERE workspace_id = $1 AND store_id = $2 AND external_id = 'order-persisted'`,
    [scope.workspaceId, scope.storeId])).rows[0];
    assert.ok(sourceRecord);
    await assert.rejects(db.query(`INSERT INTO meridian.integration_record_history
      (workspace_id, record_id, record_revision, run_id, store_id, sales_channel_id, target_id, provider_id, market,
       external_account_id, resource, change_kind, content_sha256, record, observed_at)
      VALUES ($1, $2, 99, $3, $4, $5, $6, $7, $8, $9, 'orders', 'updated', $10, $11::jsonb, $12)`, [
      sameWorkspaceOtherScope.workspaceId, sourceRecord.id, otherScopeRun.runId, sameWorkspaceOtherScope.storeId,
      sameWorkspaceOtherScope.salesChannelId, sameWorkspaceOtherScope.targetId, sameWorkspaceOtherScope.providerId,
      sameWorkspaceOtherScope.market, sameWorkspaceOtherScope.externalAccountId, sourceRecord.content_sha256,
      JSON.stringify(sourceRecord.record), testInstant,
    ]), (error) => hasDatabaseError(error, "23503", "meridian_integration_history_record_scope_fk"));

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

    await assert.rejects(rollbackIntegrationSchema(db), /contains persistent data/);
    assert.equal((await db.query<{ version: number }>("SELECT max(version)::integer AS version FROM meridian.schema_versions")).rows[0].version, 13);

    const secondScope = await createScope(db, "tenant-b"); scopes.push(secondScope);
    assert.equal(await store.getConnection(secondScope), null);
    assert.equal(await store.getCheckpoint(secondScope, "orders"), null);
    const unopenedBRun = run(secondScope, randomUUID(), "2026-11-18T14:50:00.000Z");
    await assert.rejects(store.startRun(unopenedBRun), /not authorized/);
    await assert.rejects(store.recordRetry({ ...retry, scope: secondScope }), /not active in this scope/);
    await assert.rejects(store.commitPage(page(unopenedBRun, null, 0, null, [])), /not active in this scope/);
    await assert.rejects(store.finishRun(runSummary(unopenedBRun, "failed", "2026-11-18T14:55:00.000Z")), /not active in this scope/);
    const { connection: secondConnection } = await authorizeFixture(db, secondScope);
    assert.notEqual(secondConnection?.id, connection?.id);
    const secondRun = run(secondScope, runOne.runId, "2026-11-18T15:00:00.000Z");
    await store.startRun(secondRun);
    assert.deepEqual(await store.getCheckpoint(secondScope, "orders"), { cursor: null, watermark: null, revision: 0 });
    await assert.rejects(store.commitPage(page(secondRun, null, 0, null, [first])), /Invalid normalized integration record/);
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

    const integrationTables = ["integration_connections", "integration_sync_runs", "integration_checkpoints", "integration_records", "integration_record_history"].sort();
    const rls = await db.query<{ relname: string; relrowsecurity: boolean }>(`SELECT c.relname, c.relrowsecurity
      FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'meridian' AND c.relname = ANY($1::text[]) ORDER BY c.relname`, [integrationTables]);
    assert.deepEqual(rls.rows, integrationTables.map((relname) => ({ relname, relrowsecurity: false })),
      "integration tables do not enable RLS in this migration");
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
    const retryRun = run(scope, randomUUID(), "2026-11-18T18:15:00.000Z");
    await store.startRun(retryRun);
    await store.recordRetry({
      runId: retryRun.runId, scope, resource: "orders", retryCount: 1, code: "temporary_failure",
      retryScheduledAt: "2026-11-18T18:16:00.000Z", retryDelayMs: 2_000,
    });
    await db.close(); db = undefined;

    db = await embeddedDatabase(dir);
    const restartedStore = new PostgresIntegrationSyncStore(db);
    assert.deepEqual(await restartedStore.getCheckpoint(scope, "orders"), { cursor: null, watermark: "restart-watermark", revision: 1 });
    assert.equal((await restartedStore.getConnection(scope))?.lastSuccessfulSyncAt, "2026-11-18T18:10:00.000Z");
    const persistedRetry = (await db.query<{ status: string; retry_count: number; last_retry_code: string;
      retry_scheduled_at: Date | string; retry_delay_ms: number; last_retry_at: Date | string }>(`SELECT status, retry_count, last_retry_code,
      retry_scheduled_at, retry_delay_ms, last_retry_at FROM meridian.integration_sync_runs
      WHERE workspace_id = $1 AND run_id = $2 AND store_id = $3 AND sales_channel_id = $4 AND target_id = $5
        AND provider_id = $6 AND market = $7 AND external_account_id = $8 AND resource = $9`,
    [scope.workspaceId, retryRun.runId, scope.storeId, scope.salesChannelId, scope.targetId, scope.providerId, scope.market, scope.externalAccountId, "orders"])).rows[0];
    assert.deepEqual([persistedRetry.status, persistedRetry.retry_count, persistedRetry.last_retry_code, persistedRetry.retry_delay_ms],
      ["running", 1, "temporary_failure", 2_000]);
    assert.equal(new Date(persistedRetry.retry_scheduled_at).toISOString(), "2026-11-18T18:16:00.000Z");
    assert.ok(persistedRetry.last_retry_at);
    assert.equal((await db.query<{ count: number }>("SELECT count(*)::integer AS count FROM meridian.integration_record_history WHERE workspace_id = $1", [scope.workspaceId])).rows[0].count, 1);
    await cleanupScope(db, scope); scope = undefined;
  } finally {
    try { if (scope && db) await cleanupScope(db, scope); } finally { try { await db?.close(); } finally { await rm(dir, { recursive: true, force: true }); } }
  }
});
test("native PostgreSQL enforces integration CAS, atomic rollback, idempotency and scoped isolation", { skip: !nativeUrl, timeout: 90_000 }, async () => {
  const isolated = await createIsolatedNativeDatabase(nativeUrl!);
  let db: Database | undefined;
  try {
    db = await postgresDatabase(isolated.connectionString);
    await exercisePostgresStore(db);
  } finally {
    try { await db?.close(); } finally { await isolated.drop(); }
  }
});
