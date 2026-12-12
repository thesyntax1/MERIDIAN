import type { Database, Query } from "../database";
import { integrationPersistenceRollbackSql } from "../schema-integrations";

const integrationMigrationVersion = 12;
const migrationLock = 741008193;

/**
 * Roll back the additive integration schema only while it contains no connection, run, checkpoint,
 * normalized record, or history data. The table locks prevent a concurrent writer from racing the
 * emptiness check. Operators must pause the application and take a database backup before calling.
 */
export async function rollbackIntegrationPersistenceInTransaction(tx: Query) {
  await tx.query("SELECT pg_advisory_xact_lock($1)", [migrationLock]);
  const { rows: versionRows } = await tx.query<{ version: number | null }>(
    "SELECT max(version)::integer AS version FROM meridian.schema_versions",
  );
  if (versionRows[0]?.version !== integrationMigrationVersion) {
    throw new Error("Integration migration rollback is only supported from schema version 12");
  }

  await tx.query(`LOCK TABLE
    meridian.integration_connections,
    meridian.integration_sync_runs,
    meridian.integration_checkpoints,
    meridian.integration_records,
    meridian.integration_record_history
    IN ACCESS EXCLUSIVE MODE`);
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

  await tx.exec(integrationPersistenceRollbackSql);
  const { rows: deleted } = await tx.query<{ version: number }>(
    "DELETE FROM meridian.schema_versions WHERE version = $1 RETURNING version",
    [integrationMigrationVersion],
  );
  if (deleted.length !== 1) throw new Error("Integration migration version changed during rollback");
}

export function rollbackIntegrationPersistence(db: Database) {
  return db.transaction((tx) => rollbackIntegrationPersistenceInTransaction(tx));
}
