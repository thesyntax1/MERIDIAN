// Additive v16 tenant policies for the integration persistence and credential-vault tables.
export const integrationRlsTables = [
  "integration_connections",
  "integration_sync_runs",
  "integration_checkpoints",
  "integration_records",
  "integration_record_history",
  "integration_credentials",
  "integration_credential_refresh_leases",
] as const;

const workspacePolicy = (table: (typeof integrationRlsTables)[number]) => `
ALTER TABLE meridian.${table} ENABLE ROW LEVEL SECURITY;
ALTER TABLE meridian.${table} FORCE ROW LEVEL SECURITY;
CREATE POLICY meridian_workspace_isolation ON meridian.${table}
  USING (workspace_id = NULLIF(pg_catalog.current_setting('meridian.workspace_id', true), '')::uuid)
  WITH CHECK (workspace_id = NULLIF(pg_catalog.current_setting('meridian.workspace_id', true), '')::uuid);`;

/** Row visibility is bound to a transaction-local, server-session-derived workspace context. */
export const integrationWorkspaceIsolationMigration = integrationRlsTables.map(workspacePolicy).join("\n");

export const integrationWorkspaceIsolationRollbackSql = [...integrationRlsTables].reverse().map((table) => `
DROP POLICY meridian_workspace_isolation ON meridian.${table};
ALTER TABLE meridian.${table} NO FORCE ROW LEVEL SECURITY;
ALTER TABLE meridian.${table} DISABLE ROW LEVEL SECURITY;`).join("\n");
