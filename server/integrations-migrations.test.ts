import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { embeddedDatabase, postgresDatabase } from "./database";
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
