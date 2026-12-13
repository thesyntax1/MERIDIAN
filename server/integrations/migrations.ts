import type { Database, Query } from "../database";
import { integrationCredentialsRollbackSql } from "../schema-integration-credentials";
import { integrationCredentialLifecycleRollbackSql } from "../schema-integration-lifecycle";
import { integrationHistoryProtectionRollbackSql } from "../schema-integration-history";
import { integrationRlsTables, integrationWorkspaceIsolationRollbackSql } from "../schema-integration-rls";
import { integrationPersistenceRollbackSql } from "../schema-integrations";

const integrationMigrationVersion = 12;
const integrationHistoryProtectionVersion = 13;
const integrationCredentialsVersion = 14;
const integrationCredentialLifecycleVersion = 15;
const integrationWorkspaceIsolationVersion = 16;
const migrationLock = 741008193;
const integrationTables = [
  "meridian.integration_connections",
  "meridian.integration_sync_runs",
  "meridian.integration_checkpoints",
  "meridian.integration_records",
  "meridian.integration_record_history",
] as const;
const integrationCredentialTable = "meridian.integration_credentials";
const integrationCredentialRefreshTable = "meridian.integration_credential_refresh_leases";

async function assertEmptyIntegrationTables(tx: Query, includeCredentials = false, includeCredentialLifecycle = false) {
  const tables = [
    ...integrationTables,
    ...(includeCredentials ? [integrationCredentialTable] : []),
    ...(includeCredentialLifecycle ? [integrationCredentialRefreshTable] : []),
  ];
  await tx.query(`LOCK TABLE ${tables.join(", ")} IN ACCESS EXCLUSIVE MODE`);
  const { rows } = await tx.query<{ populated: boolean }>(`SELECT
    EXISTS (SELECT 1 FROM meridian.integration_connections LIMIT 1)
    OR EXISTS (SELECT 1 FROM meridian.integration_sync_runs LIMIT 1)
    OR EXISTS (SELECT 1 FROM meridian.integration_checkpoints LIMIT 1)
    OR EXISTS (SELECT 1 FROM meridian.integration_records LIMIT 1)
    OR EXISTS (SELECT 1 FROM meridian.integration_record_history LIMIT 1)
    ${includeCredentials ? "OR EXISTS (SELECT 1 FROM meridian.integration_credentials LIMIT 1)" : ""}
    ${includeCredentialLifecycle ? "OR EXISTS (SELECT 1 FROM meridian.integration_credential_refresh_leases LIMIT 1)" : ""}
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

/** Roll back v15 fencing and refresh state only while every integration table is empty. */
export async function rollbackIntegrationCredentialLifecycleInTransaction(tx: Query) {
  await tx.query("SELECT pg_advisory_xact_lock($1)", [migrationLock]);
  if (await currentMigrationVersion(tx) !== integrationCredentialLifecycleVersion) {
    throw new Error("Integration credential lifecycle rollback is only supported from schema version 15");
  }

  await assertEmptyIntegrationTables(tx, true, true);
  await tx.exec(integrationCredentialLifecycleRollbackSql);
  await deleteMigrationVersion(tx, integrationCredentialLifecycleVersion);
}

/** The RLS rollback is empty-schema-only and requires a role that can see through forced RLS. */
export async function rollbackIntegrationWorkspaceIsolationInTransaction(tx: Query) {
  await tx.query("SELECT pg_advisory_xact_lock($1)", [migrationLock]);
  if (await currentMigrationVersion(tx) !== integrationWorkspaceIsolationVersion) {
    throw new Error("Integration workspace-isolation rollback is only supported from schema version 16");
  }

  // Lock all protected tables before disabling RLS within this transaction. The empty-table
  // check therefore observes every row; a failed check rolls back and restores all policies.
  await tx.query(`LOCK TABLE ${integrationRlsTables.map((table) => `meridian.${table}`).join(", ")} IN ACCESS EXCLUSIVE MODE`);
  await tx.exec(integrationRlsTables.map((table) => `ALTER TABLE meridian.${table} DISABLE ROW LEVEL SECURITY;`).join("\n"));
  await assertEmptyIntegrationTables(tx, true, true);
  await tx.exec(integrationWorkspaceIsolationRollbackSql);
  await deleteMigrationVersion(tx, integrationWorkspaceIsolationVersion);
}

/**
 * Roll back the v14 credential vault only when every integration table, including credentials, is empty.
 * Existing v12 connections were downgraded to reauth_required because their secrets were never vaulted.
 */
export async function rollbackIntegrationCredentialsInTransaction(tx: Query) {
  await tx.query("SELECT pg_advisory_xact_lock($1)", [migrationLock]);
  if (await currentMigrationVersion(tx) !== integrationCredentialsVersion) {
    throw new Error("Integration credential rollback is only supported from schema version 14");
  }

  await assertEmptyIntegrationTables(tx, true);
  await tx.exec(integrationCredentialsRollbackSql);
  await deleteMigrationVersion(tx, integrationCredentialsVersion);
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

/** Roll back v16 through v12 atomically; every step fails closed when integration data exists. */
export async function rollbackIntegrationSchemaInTransaction(tx: Query) {
  if (await currentMigrationVersion(tx) === integrationWorkspaceIsolationVersion) {
    await rollbackIntegrationWorkspaceIsolationInTransaction(tx);
  }
  await rollbackIntegrationCredentialLifecycleInTransaction(tx);
  await rollbackIntegrationCredentialsInTransaction(tx);
  await rollbackIntegrationHistoryProtectionInTransaction(tx);
  await rollbackIntegrationPersistenceInTransaction(tx);
}

export function rollbackIntegrationPersistence(db: Database) {
  return db.transaction((tx) => rollbackIntegrationPersistenceInTransaction(tx));
}

export function rollbackIntegrationHistoryProtection(db: Database) {
  return db.transaction((tx) => rollbackIntegrationHistoryProtectionInTransaction(tx));
}

export function rollbackIntegrationCredentials(db: Database) {
  return db.transaction((tx) => rollbackIntegrationCredentialsInTransaction(tx));
}

export function rollbackIntegrationCredentialLifecycle(db: Database) {
  return db.transaction((tx) => rollbackIntegrationCredentialLifecycleInTransaction(tx));
}

export function rollbackIntegrationWorkspaceIsolation(db: Database) {
  return db.transaction((tx) => rollbackIntegrationWorkspaceIsolationInTransaction(tx));
}

export function rollbackIntegrationSchema(db: Database) {
  return db.transaction((tx) => rollbackIntegrationSchemaInTransaction(tx));
}
