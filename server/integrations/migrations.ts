import type { Database, Query } from "../database";
import { integrationHistoryProtectionRollbackSql } from "../schema-integration-history";
import { integrationPersistenceRollbackSql } from "../schema-integrations";

const integrationMigrationVersion = 12;
const integrationHistoryProtectionVersion = 13;
const migrationLock = 741008193;
const integrationTables = `
  meridian.integration_connections,
  meridian.integration_sync_runs,
  meridian.integration_checkpoints,
  meridian.integration_records,
  meridian.integration_record_history`;

async function assertEmptyIntegrationTables(tx: Query) {
  await tx.query(`LOCK TABLE ${integrationTables} IN ACCESS EXCLUSIVE MODE`);
  const { rows } = await tx.query<{ populated: boolean }>(`SELECT
    EXISTS (SELECT 1 FROM meridian.integration_connections LIMIT 1)
    OR EXISTS (SELECT 1 FROM meridian.integration_sync_runs LIMIT 1)
    OR EXISTS (SELECT 1 FROM meridian.integration_checkpoints LIMIT 1)
    OR EXISTS (SELECT 1 FROM meridian.integration_records LIMIT 1)
    OR EXISTS (SELECT 1 FROM meridian.integration_record_history LIMIT 1)
    AS populated`);
  if (rows[0]?.populated !== false) {
    throw new Error("Integration migration contains persistent data; export it and use a forward fix instead of destructive rollback");
  }
}

async function currentMigrationVersion(tx: Query) {
  const { rows } = await tx.query<{ version: number | null }>(
    "SELECT max(version)::integer AS version FROM meridian.schema_versions",
  );
  return rows[0]?.version ?? null;
}

async function deleteMigrationVersion(tx: Query, version: number) {
  const { rows } = await tx.query<{ version: number }>(
    "DELETE FROM meridian.schema_versions WHERE version = $1 RETURNING version",
    [version],
  );
  if (rows.length !== 1) throw new Error("Integration migration version changed during rollback");
}

/**
 * Roll back the additive integration schema only while it contains no connection, run, checkpoint,
 * normalized record, or history data. The table locks prevent a concurrent writer from racing the
 * emptiness check. Operators must pause the application and take a database backup before calling.
 */
export async function rollbackIntegrationPersistenceInTransaction(tx: Query) {
  await tx.query("SELECT pg_advisory_xact_lock($1)", [migrationLock]);
  if (await currentMigrationVersion(tx) !== integrationMigrationVersion) {
    throw new Error("Integration migration rollback is only supported from schema version 12");
  }

  await assertEmptyIntegrationTables(tx);
  await tx.exec(integrationPersistenceRollbackSql);
  await deleteMigrationVersion(tx, integrationMigrationVersion);
}

/**
 * Remove the v13 history guard only as part of an empty-schema rollback. The migration adds
 * constraints and a row-mutation trigger without rewriting or deleting pre-existing history.
 */
export async function rollbackIntegrationHistoryProtectionInTransaction(tx: Query) {
  await tx.query("SELECT pg_advisory_xact_lock($1)", [migrationLock]);
  if (await currentMigrationVersion(tx) !== integrationHistoryProtectionVersion) {
    throw new Error("Integration history protection rollback is only supported from schema version 13");
  }

  await assertEmptyIntegrationTables(tx);
  await tx.exec(integrationHistoryProtectionRollbackSql);
  await deleteMigrationVersion(tx, integrationHistoryProtectionVersion);
}

/** Roll back v13 and v12 atomically, with both guards requiring all integration tables to be empty. */
export async function rollbackIntegrationSchemaInTransaction(tx: Query) {
  await rollbackIntegrationHistoryProtectionInTransaction(tx);
  await rollbackIntegrationPersistenceInTransaction(tx);
}

export function rollbackIntegrationPersistence(db: Database) {
  return db.transaction((tx) => rollbackIntegrationPersistenceInTransaction(tx));
}

export function rollbackIntegrationHistoryProtection(db: Database) {
  return db.transaction((tx) => rollbackIntegrationHistoryProtectionInTransaction(tx));
}

export function rollbackIntegrationSchema(db: Database) {
  return db.transaction((tx) => rollbackIntegrationSchemaInTransaction(tx));
}
