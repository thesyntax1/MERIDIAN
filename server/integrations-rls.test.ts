import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import type { Database } from "./database";
import type { SessionIdentity } from "./auth";
import type { IntegrationScope } from "../lib/integrations/model";
import { CredentialVaultError } from "./integrations/credential-keyring";
import { PostgresIntegrationCredentialVault, WorkspaceIntegrationCredentialService } from "./integrations/credentials";
import { integrationRlsTables } from "./schema-integration-rls";
import { applyPostgresMigrations, assertApprovedPrivilegedRoleMemberships, embeddedDatabase, getDatabase, postgresMigrationDatabase } from "./database";
import { PostgresIntegrationSyncStore } from "./integrations/store";
import { integrationDatabaseForSession } from "./integrations/workspace-database";

const adminUrl = process.env.MERIDIAN_TEST_ADMIN_DATABASE_URL;
const runtimeUrl = process.env.MERIDIAN_TEST_RUNTIME_DATABASE_URL;
const migrationUrl = process.env.MERIDIAN_MIGRATION_DATABASE_URL;

test("schema v16 enables and forces a workspace policy on every integration table", async () => {
  const db = await embeddedDatabase();
  try {
    const { rows } = await db.query<{ relname: string; relrowsecurity: boolean; relforcerowsecurity: boolean; policies: number }>(`
      SELECT c.relname, c.relrowsecurity, c.relforcerowsecurity, count(p.policyname)::integer AS policies
      FROM pg_class c
      JOIN pg_namespace n ON n.oid = c.relnamespace
      LEFT JOIN pg_policies p ON p.schemaname = n.nspname AND p.tablename = c.relname
      WHERE n.nspname = 'meridian' AND c.relname = ANY($1::text[])
      GROUP BY c.relname, c.relrowsecurity, c.relforcerowsecurity
      ORDER BY c.relname`, [integrationRlsTables]);
    assert.deepEqual(rows.map(({ relname }) => relname), [...integrationRlsTables].sort());
    for (const row of rows) {
      assert.equal(row.relrowsecurity, true, `${row.relname} must enable RLS`);
      assert.equal(row.relforcerowsecurity, true, `${row.relname} must force RLS for table owners`);
      assert.equal(row.policies, 1, `${row.relname} must have exactly one workspace policy`);
    }
  } finally { await db.close(); }
});

type IsolatedDatabase = { name: string; connectionString: string; drop(): Promise<void> };
async function createIsolatedNativeDatabase(parentConnectionString: string): Promise<IsolatedDatabase> {
  const { Client } = await import("pg");
  const admin = new Client({ connectionString: parentConnectionString, connectionTimeoutMillis: 5_000, statement_timeout: 12_000 });
  await admin.connect();
  const name = `meridian_rls_${randomUUID().replaceAll("-", "")}`;
  let created = false;
  try {
    await admin.query(`CREATE DATABASE "${name}"`);
    created = true;
    await admin.query(`GRANT CONNECT ON DATABASE "${name}" TO meridian_migrator, meridian_runtime`);
    await admin.query(`GRANT CREATE ON DATABASE "${name}" TO meridian_schema_owner`);
  } catch (error) {
    if (created) await admin.query(`DROP DATABASE IF EXISTS "${name}"`).catch(() => undefined);
    throw error;
  } finally { await admin.end(); }
  const url = new URL(parentConnectionString);
  url.pathname = `/${name}`;
  return {
    name,
    connectionString: url.toString(),
    async drop() {
      const dropper = new Client({ connectionString: parentConnectionString, connectionTimeoutMillis: 5_000, statement_timeout: 12_000 });
      await dropper.connect();
      try {
        await dropper.query(`DROP DATABASE IF EXISTS "${name}"`);
      } finally { await dropper.end(); }
    },
  };
}

function databaseUrlFor(url: string, databaseName: string) {
  const result = new URL(url);
  result.pathname = `/${databaseName}`;
  return result.toString();
}

async function assertUnapprovedRoleMembershipsAreRejected(
  client: Parameters<typeof assertApprovedPrivilegedRoleMemberships>[0],
  ownerRoleName: string,
  migrationRoleName: string,
  reason: string,
) {
  await assert.rejects(assertApprovedPrivilegedRoleMemberships(client, ownerRoleName, migrationRoleName),
    /Privileged database role membership policy is not approved/, reason);
}

async function verifyPrivilegedRoleMembershipPolicy(client: Parameters<typeof assertApprovedPrivilegedRoleMemberships>[0]) {
  const roleSuffix = randomUUID().replaceAll("-", "");
  const probeOwnerRole = `meridian_rls_probe_owner_${roleSuffix}`;
  const probeMigratorRole = `meridian_rls_probe_migrator_${roleSuffix}`;
  const probeLoginRole = `meridian_rls_probe_login_${roleSuffix}`;
  const probeBridgeRole = `meridian_rls_probe_bridge_${roleSuffix}`;
  try {
    await client.query(`CREATE ROLE "${probeOwnerRole}" NOLOGIN NOINHERIT NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOREPLICATION`);
    await client.query(`CREATE ROLE "${probeMigratorRole}" LOGIN NOINHERIT NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOREPLICATION`);
    await client.query(`CREATE ROLE "${probeLoginRole}" LOGIN NOINHERIT NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOREPLICATION`);
    await client.query(`CREATE ROLE "${probeBridgeRole}" NOLOGIN NOINHERIT NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOREPLICATION`);
    await client.query(`GRANT "${probeOwnerRole}" TO "${probeMigratorRole}" WITH INHERIT FALSE, SET TRUE`);
    await assertApprovedPrivilegedRoleMemberships(client, probeOwnerRole, probeMigratorRole);

    await client.query(`GRANT "${probeOwnerRole}" TO "${probeLoginRole}" WITH INHERIT FALSE, SET TRUE`);
    await assertUnapprovedRoleMembershipsAreRejected(client, probeOwnerRole, probeMigratorRole,
      "a separate login is granted direct membership in the schema-owner role");
    await client.query(`REVOKE "${probeOwnerRole}" FROM "${probeLoginRole}"`);

    await client.query(`GRANT "${probeMigratorRole}" TO "${probeLoginRole}" WITH INHERIT FALSE, SET TRUE`);
    await assertUnapprovedRoleMembershipsAreRejected(client, probeOwnerRole, probeMigratorRole,
      "a separate login is granted direct membership in the migrator role");
    await client.query(`REVOKE "${probeMigratorRole}" FROM "${probeLoginRole}"`);

    await client.query(`GRANT "${probeOwnerRole}" TO "${probeBridgeRole}" WITH INHERIT FALSE, SET TRUE`);
    await client.query(`GRANT "${probeMigratorRole}" TO "${probeBridgeRole}" WITH INHERIT FALSE, SET TRUE`);
    await client.query(`GRANT "${probeBridgeRole}" TO "${probeLoginRole}" WITH INHERIT FALSE, SET TRUE`);
    const bridgeSetAccess = (await client.query<{ can_set_owner: boolean; can_set_migrator: boolean }>(`
      SELECT pg_catalog.pg_has_role($1::name, $2::name, 'SET') AS can_set_owner,
        pg_catalog.pg_has_role($1::name, $3::name, 'SET') AS can_set_migrator`,
    [probeLoginRole, probeOwnerRole, probeMigratorRole])).rows[0];
    assert.deepEqual(bridgeSetAccess, { can_set_owner: true, can_set_migrator: true },
      "the test login must really reach both protected roles through the bridge");
    await assertUnapprovedRoleMembershipsAreRejected(client, probeOwnerRole, probeMigratorRole,
      "a login reaches both privileged roles through an intermediate NOLOGIN role");
    await client.query(`REVOKE "${probeBridgeRole}" FROM "${probeLoginRole}"`);
    await client.query(`REVOKE "${probeOwnerRole}" FROM "${probeBridgeRole}"`);
    await client.query(`REVOKE "${probeMigratorRole}" FROM "${probeBridgeRole}"`);

    for (const { label, options } of [
      { label: "ADMIN OPTION", options: "ADMIN OPTION, INHERIT FALSE, SET TRUE" },
      { label: "INHERIT OPTION", options: "INHERIT TRUE, SET TRUE" },
      { label: "missing SET OPTION", options: "INHERIT FALSE, SET FALSE" },
    ]) {
      await client.query(`REVOKE "${probeOwnerRole}" FROM "${probeMigratorRole}"`);
      try {
        await client.query(`GRANT "${probeOwnerRole}" TO "${probeMigratorRole}" WITH ${options}`);
        await assertUnapprovedRoleMembershipsAreRejected(client, probeOwnerRole, probeMigratorRole,
          `the expected migrator-to-owner membership has an unsafe ${label}`);
      } finally {
        await client.query(`REVOKE "${probeOwnerRole}" FROM "${probeMigratorRole}"`).catch(() => undefined);
        await client.query(`GRANT "${probeOwnerRole}" TO "${probeMigratorRole}" WITH INHERIT FALSE, SET TRUE`).catch(() => undefined);
      }
    }
    await assertApprovedPrivilegedRoleMemberships(client, probeOwnerRole, probeMigratorRole);
  } finally {
    await client.query(`REVOKE "${probeOwnerRole}" FROM "${probeLoginRole}"`).catch(() => undefined);
    await client.query(`REVOKE "${probeMigratorRole}" FROM "${probeLoginRole}"`).catch(() => undefined);
    await client.query(`REVOKE "${probeBridgeRole}" FROM "${probeLoginRole}"`).catch(() => undefined);
    await client.query(`REVOKE "${probeOwnerRole}" FROM "${probeBridgeRole}"`).catch(() => undefined);
    await client.query(`REVOKE "${probeMigratorRole}" FROM "${probeBridgeRole}"`).catch(() => undefined);
    await client.query(`REVOKE "${probeOwnerRole}" FROM "${probeMigratorRole}"`).catch(() => undefined);
    await client.query(`DROP ROLE IF EXISTS "${probeLoginRole}"`).catch(() => undefined);
    await client.query(`DROP ROLE IF EXISTS "${probeBridgeRole}"`).catch(() => undefined);
    await client.query(`DROP ROLE IF EXISTS "${probeMigratorRole}"`).catch(() => undefined);
    await client.query(`DROP ROLE IF EXISTS "${probeOwnerRole}"`).catch(() => undefined);
  }
}

test("privileged role membership policy rejects direct, indirect and over-granted memberships (PGlite)", async () => {
  const db = await embeddedDatabase();
  try { await verifyPrivilegedRoleMembershipPolicy(db); }
  finally { await db.close(); }
});

function scopeFor(workspaceId: string, suffix: string): IntegrationScope {
  return {
    workspaceId,
    storeId: `store-${suffix}`,
    salesChannelId: "test-channel",
    targetId: "test-target",
    providerId: "test-provider",
    market: "EU",
    externalAccountId: `account-${suffix}`,
  };
}
function identityFor(scope: IntegrationScope, label: string): SessionIdentity {
  return { accountId: randomUUID(), workspace: { id: scope.workspaceId, name: label, email: `${label}@example.invalid` } };
}

async function seedWorkspace(client: InstanceType<typeof import("pg").Client>, scope: IntegrationScope) {
  const connectionId = randomUUID(), runId = randomUUID(), recordId = randomUUID(), attemptId = randomUUID();
  const now = "2026-11-18T10:00:00.000Z";
  await client.query("BEGIN");
  try {
    await client.query("INSERT INTO meridian.workspaces (id, name) VALUES ($1, $2)", [scope.workspaceId, `RLS ${scope.storeId}`]);
    await client.query(`INSERT INTO meridian.integration_connections
      (id, workspace_id, store_id, sales_channel_id, target_id, provider_id, market, external_account_id,
       status, authentication_method, api_version, granted_scopes, credential_generation)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'pending_authorization', 'oauth2', 'test-v1', '[]'::jsonb, 1)`,
    [connectionId, scope.workspaceId, scope.storeId, scope.salesChannelId, scope.targetId, scope.providerId, scope.market, scope.externalAccountId]);
    await client.query(`INSERT INTO meridian.integration_credentials
      (workspace_id, store_id, sales_channel_id, target_id, provider_id, market, external_account_id,
       revision, key_id, nonce, ciphertext, auth_tag)
      VALUES ($1, $2, $3, $4, $5, $6, $7, 1, 'test-key-v1', $8, $9, $10)`,
    [scope.workspaceId, scope.storeId, scope.salesChannelId, scope.targetId, scope.providerId, scope.market, scope.externalAccountId,
      Buffer.alloc(12, 0x11), Buffer.from([0x22]), Buffer.alloc(16, 0x33)]);
    await client.query(`UPDATE meridian.integration_connections SET status = 'authorized', credential_revision = 1
      WHERE id = $1`, [connectionId]);
    await client.query(`INSERT INTO meridian.integration_sync_runs
      (workspace_id, run_id, store_id, sales_channel_id, target_id, provider_id, market, external_account_id,
       resource, status, started_at, finished_at, credential_generation)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'orders', 'completed', $9, $9, 1)`,
    [scope.workspaceId, runId, scope.storeId, scope.salesChannelId, scope.targetId, scope.providerId, scope.market, scope.externalAccountId, now]);
    await client.query(`INSERT INTO meridian.integration_checkpoints
      (workspace_id, store_id, sales_channel_id, target_id, provider_id, market, external_account_id, resource, cursor, watermark)
      VALUES ($1, $2, $3, $4, $5, $6, $7, 'orders', 'cursor-1', 'watermark-1')`,
    [scope.workspaceId, scope.storeId, scope.salesChannelId, scope.targetId, scope.providerId, scope.market, scope.externalAccountId]);
    await client.query(`INSERT INTO meridian.integration_records
      (id, workspace_id, store_id, sales_channel_id, target_id, provider_id, market, external_account_id,
       resource, kind, external_id, idempotency_key, content_sha256, record, record_revision, first_run_id, last_run_id)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'orders', 'order', $9, $10, $11, $12::jsonb, 1, $13, $13)`,
    [recordId, scope.workspaceId, scope.storeId, scope.salesChannelId, scope.targetId, scope.providerId, scope.market,
      scope.externalAccountId, `order-${scope.storeId}`, `key-${scope.storeId}`, "a".repeat(64), JSON.stringify({ kind: "order" }), runId]);
    await client.query(`INSERT INTO meridian.integration_record_history
      (workspace_id, record_id, record_revision, run_id, store_id, sales_channel_id, target_id, provider_id, market,
       external_account_id, resource, change_kind, content_sha256, record, observed_at)
      VALUES ($1, $2, 1, $3, $4, $5, $6, $7, $8, $9, 'orders', 'inserted', $10, $11::jsonb, $12)`,
    [scope.workspaceId, recordId, runId, scope.storeId, scope.salesChannelId, scope.targetId, scope.providerId, scope.market,
      scope.externalAccountId, "a".repeat(64), JSON.stringify({ kind: "order" }), now]);
    await client.query(`INSERT INTO meridian.integration_credential_refresh_leases
      (workspace_id, store_id, sales_channel_id, target_id, provider_id, market, external_account_id,
       attempt_id, credential_generation, state, provider_token_rotation, provider_idempotency, uncertain_outcome)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 1, 'safe_failure', 'unknown', 'unsupported', 'reauthorize')`,
    [scope.workspaceId, scope.storeId, scope.salesChannelId, scope.targetId, scope.providerId, scope.market, scope.externalAccountId, attemptId]);
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  }
}

test("native PostgreSQL 17 applies migrations, rejects unsafe role memberships, and enforces runtime grants, RLS and pooled context reset", {
  skip: !(adminUrl && runtimeUrl && migrationUrl), timeout: 120_000,
}, async () => {
  const isolated = await createIsolatedNativeDatabase(adminUrl!);
  const { Client } = await import("pg");
  let admin: InstanceType<typeof Client> | undefined;
  let runtime: Database | undefined;
  let migrationDb: Database | undefined;
  const previousDatabaseUrl = process.env.DATABASE_URL;
  try {
    const isolatedRuntimeUrl = databaseUrlFor(runtimeUrl!, isolated.name);
    const isolatedMigrationUrl = databaseUrlFor(migrationUrl!, isolated.name);
    process.env.DATABASE_URL = isolatedRuntimeUrl;
    await assert.rejects(getDatabase(), /runtime database readiness check failed/,
      "the application getDatabase path must refuse an unmigrated database rather than run DDL");

    admin = new Client({ connectionString: isolated.connectionString, connectionTimeoutMillis: 5_000, statement_timeout: 12_000 });
    await admin.connect();
    assert.equal((await admin.query<{ absent: boolean }>("SELECT pg_catalog.to_regnamespace('meridian') IS NULL AS absent")).rows[0].absent, true,
      "opening the runtime pool must not create the application schema");
    await admin.query(`GRANT CREATE ON DATABASE "${isolated.name}" TO meridian_migrator`);
    await assert.rejects(postgresMigrationDatabase(isolatedMigrationUrl), /migration database role is not authorized/,
      "the migration login must fail closed if it receives direct database CREATE");
    await admin.query(`REVOKE CREATE ON DATABASE "${isolated.name}" FROM meridian_migrator`);

    migrationDb = await postgresMigrationDatabase(isolatedMigrationUrl);
    assert.equal((await admin.query<{ absent: boolean }>("SELECT pg_catalog.to_regnamespace('meridian') IS NULL AS absent")).rows[0].absent, true,
      "opening the explicit migration connection must not apply migrations implicitly");
    const migrationPosture = (await migrationDb.query<{
      session_user: string; current_user: string; migrator_login: boolean; migrator_superuser: boolean;
      migrator_bypassrls: boolean; migrator_createdb: boolean; migrator_createrole: boolean;
      migrator_replication: boolean; migrator_inherit: boolean; owner_login: boolean; owner_superuser: boolean;
      owner_bypassrls: boolean; owner_createdb: boolean; owner_createrole: boolean; owner_replication: boolean;
      owner_inherit: boolean; owner_membership: boolean; owner_settable: boolean; no_unexpected_memberships: boolean;
      owner_no_memberships: boolean; expected_migration_owner_membership: boolean;
      no_unexpected_schema_owner_memberships: boolean; no_migrator_memberships: boolean;
      owner_can_create_schema: boolean; migration_database_create: boolean;
      migration_no_schema_create: boolean; migration_database_owner: boolean; owner_database_owner: boolean;
    }>(`SELECT session_user::text AS session_user, current_user::text AS current_user,
        migrator.rolcanlogin AS migrator_login, migrator.rolsuper AS migrator_superuser,
        migrator.rolbypassrls AS migrator_bypassrls, migrator.rolcreatedb AS migrator_createdb,
        migrator.rolcreaterole AS migrator_createrole, migrator.rolreplication AS migrator_replication,
        migrator.rolinherit AS migrator_inherit, owner.rolcanlogin AS owner_login, owner.rolsuper AS owner_superuser,
        owner.rolbypassrls AS owner_bypassrls, owner.rolcreatedb AS owner_createdb,
        owner.rolcreaterole AS owner_createrole, owner.rolreplication AS owner_replication, owner.rolinherit AS owner_inherit,
        pg_has_role(migrator.oid, owner.oid, 'MEMBER') AS owner_membership,
        pg_has_role(migrator.oid, owner.oid, 'SET') AS owner_settable,
        NOT EXISTS (SELECT 1 FROM pg_auth_members membership WHERE membership.member = migrator.oid AND membership.roleid <> owner.oid)
          AS no_unexpected_memberships,
        NOT EXISTS (SELECT 1 FROM pg_auth_members membership WHERE membership.member = owner.oid) AS owner_no_memberships,
        EXISTS (SELECT 1 FROM pg_auth_members membership
          WHERE membership.roleid = owner.oid AND membership.member = migrator.oid
            AND NOT membership.admin_option AND NOT membership.inherit_option AND membership.set_option)
          AS expected_migration_owner_membership,
        NOT EXISTS (SELECT 1 FROM pg_auth_members membership
          WHERE membership.roleid = owner.oid AND membership.member <> migrator.oid)
          AS no_unexpected_schema_owner_memberships,
        NOT EXISTS (SELECT 1 FROM pg_auth_members membership WHERE membership.roleid = migrator.oid)
          AS no_migrator_memberships,
        has_database_privilege(owner.oid, current_database(), 'CREATE') AS owner_can_create_schema,
        has_database_privilege(migrator.oid, current_database(), 'CREATE') AS migration_database_create,
        NOT EXISTS (SELECT 1 FROM pg_namespace other_schema WHERE other_schema.nspname !~ '^pg_'
          AND other_schema.nspname <> 'information_schema' AND has_schema_privilege(migrator.oid, other_schema.oid, 'CREATE'))
          AS migration_no_schema_create,
        database.datdba = migrator.oid AS migration_database_owner,
        database.datdba = owner.oid AS owner_database_owner
      FROM pg_roles migrator JOIN pg_roles owner ON owner.rolname = 'meridian_schema_owner'
      JOIN pg_database database ON database.datname = current_database()
      WHERE migrator.rolname = session_user AND migrator.rolname = 'meridian_migrator'`)).rows[0];
    assert.deepEqual(migrationPosture, {
      session_user: "meridian_migrator", current_user: "meridian_schema_owner",
      migrator_login: true, migrator_superuser: false, migrator_bypassrls: false, migrator_createdb: false,
      migrator_createrole: false, migrator_replication: false, migrator_inherit: false,
      owner_login: false, owner_superuser: false, owner_bypassrls: false, owner_createdb: false,
      owner_createrole: false, owner_replication: false, owner_inherit: false,
      owner_membership: true, owner_settable: true, no_unexpected_memberships: true, owner_no_memberships: true,
      expected_migration_owner_membership: true, no_unexpected_schema_owner_memberships: true, no_migrator_memberships: true,
      owner_can_create_schema: true, migration_database_create: false, migration_no_schema_create: true,
      migration_database_owner: false, owner_database_owner: false,
    });
    await applyPostgresMigrations(migrationDb);
    await migrationDb.query("CREATE FUNCTION meridian.role_test_default_privilege_probe() RETURNS integer LANGUAGE sql AS 'SELECT 1'");
    const defaultFunctionAcl = (await admin.query<{ runtime_execute: boolean; public_execute: boolean }>(`SELECT
      pg_catalog.has_function_privilege('meridian_runtime', function_object.oid, 'EXECUTE') AS runtime_execute,
      EXISTS (SELECT 1 FROM pg_catalog.aclexplode(COALESCE(function_object.proacl,
        pg_catalog.acldefault('f', function_object.proowner))) acl
        WHERE acl.grantee = 0 AND acl.privilege_type = 'EXECUTE') AS public_execute
      FROM pg_catalog.pg_proc function_object JOIN pg_catalog.pg_namespace app_namespace
        ON app_namespace.oid = function_object.pronamespace
      WHERE app_namespace.nspname = 'meridian' AND function_object.proname = 'role_test_default_privilege_probe'`)).rows[0];
    assert.deepEqual(defaultFunctionAcl, { runtime_execute: false, public_execute: false },
      "new functions created under the schema owner must not inherit PUBLIC or runtime EXECUTE");
    await migrationDb.query("DROP FUNCTION meridian.role_test_default_privilege_probe()");
    await migrationDb.close(); migrationDb = undefined;

    await verifyPrivilegedRoleMembershipPolicy(admin);

    await admin.query("GRANT TRUNCATE ON TABLE meridian.integration_connections TO meridian_runtime");
    await assert.rejects(getDatabase({ max: 1 }), /runtime database readiness check failed/,
      "the application pool must fail closed on unexpected runtime table privileges");
    await admin.query("REVOKE TRUNCATE ON TABLE meridian.integration_connections FROM meridian_runtime");
    await admin.query("GRANT EXECUTE ON FUNCTION meridian.reject_integration_history_mutation() TO meridian_runtime");
    await assert.rejects(getDatabase({ max: 1 }), /runtime database readiness check failed/,
      "the application pool must fail closed if the runtime can execute a schema function");
    await admin.query("REVOKE EXECUTE ON FUNCTION meridian.reject_integration_history_mutation() FROM meridian_runtime");

    const membershipSuffix = randomUUID().replaceAll("-", "");
    const directRuntimeMember = `runtime_probe_direct_${membershipSuffix}`;
    const indirectRuntimeMember = `runtime_probe_indirect_${membershipSuffix}`;
    const runtimeMemberBridge = `runtime_probe_bridge_${membershipSuffix}`;
    await admin.query(`CREATE ROLE "${directRuntimeMember}" LOGIN NOINHERIT NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOREPLICATION`);
    await admin.query(`CREATE ROLE "${indirectRuntimeMember}" LOGIN NOINHERIT NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOREPLICATION`);
    await admin.query(`CREATE ROLE "${runtimeMemberBridge}" NOLOGIN NOINHERIT NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOREPLICATION`);
    try {
      await admin.query(`GRANT meridian_runtime TO "${directRuntimeMember}" WITH INHERIT FALSE, SET TRUE`);
      await assert.rejects(getDatabase({ max: 1 }), /runtime database readiness check failed/,
        "runtime readiness must reject an additional login that can SET ROLE to meridian_runtime");
      await admin.query(`REVOKE meridian_runtime FROM "${directRuntimeMember}"`);

      await admin.query(`GRANT meridian_runtime TO "${runtimeMemberBridge}" WITH INHERIT FALSE, SET TRUE`);
      await admin.query(`GRANT "${runtimeMemberBridge}" TO "${indirectRuntimeMember}" WITH INHERIT FALSE, SET TRUE`);
      await assert.rejects(getDatabase({ max: 1 }), /runtime database readiness check failed/,
        "runtime readiness must reject an indirect membership path into meridian_runtime");
    } finally {
      await admin.query(`REVOKE meridian_runtime FROM "${directRuntimeMember}"`).catch(() => undefined);
      await admin.query(`REVOKE meridian_runtime FROM "${runtimeMemberBridge}"`).catch(() => undefined);
      await admin.query(`REVOKE "${runtimeMemberBridge}" FROM "${indirectRuntimeMember}"`).catch(() => undefined);
      await admin.query(`DROP ROLE IF EXISTS "${directRuntimeMember}"`).catch(() => undefined);
      await admin.query(`DROP ROLE IF EXISTS "${indirectRuntimeMember}"`).catch(() => undefined);
      await admin.query(`DROP ROLE IF EXISTS "${runtimeMemberBridge}"`).catch(() => undefined);
    }

    runtime = await getDatabase({ max: 1 });
    const pgVersion = (await runtime.query<{ version: number }>("SELECT current_setting('server_version_num')::integer AS version")).rows[0].version;
    assert.ok(pgVersion >= 170000 && pgVersion < 180000, `RLS verification requires PostgreSQL 17, received ${pgVersion}`);

    const role = (await runtime.query<{
      session_user: string; current_user: string; runtime_login: boolean; runtime_superuser: boolean; runtime_bypassrls: boolean;
      runtime_createdb: boolean; runtime_createrole: boolean; runtime_replication: boolean; runtime_inherit: boolean;
      owner_login: boolean; owner_superuser: boolean; owner_bypassrls: boolean; owner_createdb: boolean;
      owner_createrole: boolean; owner_replication: boolean; owner_inherit: boolean;
      migrator_login: boolean; migrator_superuser: boolean; migrator_bypassrls: boolean; migrator_createdb: boolean;
      migrator_createrole: boolean; migrator_replication: boolean; migrator_inherit: boolean;
      schema_owner_matches: boolean; owner_relations_match: boolean; owner_functions_match: boolean; owner_types_match: boolean;
      schema_usage: boolean; schema_create: boolean; no_schema_create: boolean; database_create: boolean; database_owner: boolean;
      owner_membership: boolean; migrator_membership: boolean; no_memberships: boolean; no_runtime_memberships: boolean;
      owner_no_memberships: boolean; migrator_no_unexpected_memberships: boolean;
      expected_migration_owner_membership: boolean; no_unexpected_schema_owner_memberships: boolean; no_migrator_memberships: boolean;
      owns_relation: boolean; owns_function: boolean; owns_type: boolean;
    }>(`SELECT session_user::text AS session_user, current_user::text AS current_user,
        runtime.rolcanlogin AS runtime_login, runtime.rolsuper AS runtime_superuser, runtime.rolbypassrls AS runtime_bypassrls,
        runtime.rolcreatedb AS runtime_createdb, runtime.rolcreaterole AS runtime_createrole,
        runtime.rolreplication AS runtime_replication, runtime.rolinherit AS runtime_inherit,
        owner.rolcanlogin AS owner_login, owner.rolsuper AS owner_superuser, owner.rolbypassrls AS owner_bypassrls,
        owner.rolcreatedb AS owner_createdb, owner.rolcreaterole AS owner_createrole,
        owner.rolreplication AS owner_replication, owner.rolinherit AS owner_inherit,
        migrator.rolcanlogin AS migrator_login, migrator.rolsuper AS migrator_superuser, migrator.rolbypassrls AS migrator_bypassrls,
        migrator.rolcreatedb AS migrator_createdb, migrator.rolcreaterole AS migrator_createrole,
        migrator.rolreplication AS migrator_replication, migrator.rolinherit AS migrator_inherit,
        namespace.nspowner = owner.oid AS schema_owner_matches,
        NOT EXISTS (SELECT 1 FROM pg_class relation JOIN pg_namespace relation_schema ON relation_schema.oid = relation.relnamespace
          WHERE relation_schema.nspname = 'meridian' AND relation.relowner <> owner.oid) AS owner_relations_match,
        NOT EXISTS (SELECT 1 FROM pg_proc function JOIN pg_namespace function_schema ON function_schema.oid = function.pronamespace
          WHERE function_schema.nspname = 'meridian' AND function.proowner <> owner.oid) AS owner_functions_match,
        NOT EXISTS (SELECT 1 FROM pg_type type JOIN pg_namespace type_schema ON type_schema.oid = type.typnamespace
          WHERE type_schema.nspname = 'meridian' AND type.typowner <> owner.oid) AS owner_types_match,
        has_schema_privilege(runtime.oid, namespace.oid, 'USAGE') AS schema_usage,
        has_schema_privilege(runtime.oid, namespace.oid, 'CREATE') AS schema_create,
        NOT EXISTS (SELECT 1 FROM pg_namespace other_schema WHERE other_schema.nspname !~ '^pg_'
          AND other_schema.nspname <> 'information_schema' AND has_schema_privilege(runtime.oid, other_schema.oid, 'CREATE')) AS no_schema_create,
        has_database_privilege(runtime.oid, current_database(), 'CREATE') AS database_create,
        database.datdba = runtime.oid AS database_owner,
        pg_has_role(runtime.oid, owner.oid, 'MEMBER') AS owner_membership,
        pg_has_role(runtime.oid, migrator.oid, 'MEMBER') AS migrator_membership,
        NOT EXISTS (SELECT 1 FROM pg_auth_members membership WHERE membership.member = runtime.oid) AS no_memberships,
        NOT EXISTS (SELECT 1 FROM pg_auth_members membership WHERE membership.roleid = runtime.oid) AS no_runtime_memberships,
        NOT EXISTS (SELECT 1 FROM pg_auth_members membership WHERE membership.member = owner.oid) AS owner_no_memberships,
        NOT EXISTS (SELECT 1 FROM pg_auth_members membership WHERE membership.member = migrator.oid AND membership.roleid <> owner.oid)
          AS migrator_no_unexpected_memberships,
        EXISTS (SELECT 1 FROM pg_auth_members membership
          WHERE membership.roleid = owner.oid AND membership.member = migrator.oid
            AND NOT membership.admin_option AND NOT membership.inherit_option AND membership.set_option)
          AS expected_migration_owner_membership,
        NOT EXISTS (SELECT 1 FROM pg_auth_members membership
          WHERE membership.roleid = owner.oid AND membership.member <> migrator.oid)
          AS no_unexpected_schema_owner_memberships,
        NOT EXISTS (SELECT 1 FROM pg_auth_members membership WHERE membership.roleid = migrator.oid)
          AS no_migrator_memberships,
        EXISTS (SELECT 1 FROM pg_class relation WHERE relation.relnamespace = namespace.oid AND relation.relowner = runtime.oid) AS owns_relation,
        EXISTS (SELECT 1 FROM pg_proc function WHERE function.pronamespace = namespace.oid AND function.proowner = runtime.oid) AS owns_function,
        EXISTS (SELECT 1 FROM pg_type type WHERE type.typnamespace = namespace.oid AND type.typowner = runtime.oid) AS owns_type
      FROM pg_roles runtime JOIN pg_roles owner ON owner.rolname = 'meridian_schema_owner'
      JOIN pg_roles migrator ON migrator.rolname = 'meridian_migrator'
      JOIN pg_namespace namespace ON namespace.nspname = 'meridian'
      JOIN pg_database database ON database.datname = current_database()
      WHERE runtime.rolname = current_user AND current_user = 'meridian_runtime'`)).rows[0];
    assert.deepEqual(role, {
      session_user: "meridian_runtime", current_user: "meridian_runtime",
      runtime_login: true, runtime_superuser: false, runtime_bypassrls: false, runtime_createdb: false,
      runtime_createrole: false, runtime_replication: false, runtime_inherit: false,
      owner_login: false, owner_superuser: false, owner_bypassrls: false, owner_createdb: false,
      owner_createrole: false, owner_replication: false, owner_inherit: false,
      migrator_login: true, migrator_superuser: false, migrator_bypassrls: false, migrator_createdb: false,
      migrator_createrole: false, migrator_replication: false, migrator_inherit: false,
      schema_owner_matches: true, owner_relations_match: true, owner_functions_match: true, owner_types_match: true,
      schema_usage: true, schema_create: false, no_schema_create: true, database_create: false, database_owner: false,
      owner_membership: false, migrator_membership: false, no_memberships: true, no_runtime_memberships: true,
      owner_no_memberships: true, migrator_no_unexpected_memberships: true,
      expected_migration_owner_membership: true, no_unexpected_schema_owner_memberships: true, no_migrator_memberships: true,
      owns_relation: false, owns_function: false, owns_type: false,
    });

    await assert.rejects(runtime.query("SET ROLE meridian_schema_owner"), (error: unknown) =>
      !!error && typeof error === "object" && "code" in error && (error as { code?: string }).code === "42501");
    await assert.rejects(runtime.query("SET ROLE meridian_migrator"), (error: unknown) =>
      !!error && typeof error === "object" && "code" in error && (error as { code?: string }).code === "42501");
    await assert.rejects(runtime.exec("CREATE TABLE meridian.runtime_role_ddl_probe (id integer)"), (error: unknown) =>
      !!error && typeof error === "object" && "code" in error && (error as { code?: string }).code === "42501");
    await assert.rejects(runtime.exec("ALTER TABLE meridian.integration_connections ADD COLUMN runtime_role_ddl_probe integer"),
      (error: unknown) => !!error && typeof error === "object" && "code" in error && (error as { code?: string }).code === "42501");
    await assert.rejects(runtime.exec("TRUNCATE TABLE meridian.integration_connections"),
      (error: unknown) => !!error && typeof error === "object" && "code" in error && (error as { code?: string }).code === "42501");

    const tablePrivileges = (await runtime.query<{ name: string; can_select: boolean; can_insert: boolean; can_update: boolean; can_delete: boolean;
      can_truncate: boolean; can_reference: boolean; can_trigger: boolean }>(`SELECT relation.relname AS name,
        has_table_privilege(current_user, relation.oid, 'SELECT') AS can_select,
        has_table_privilege(current_user, relation.oid, 'INSERT') AS can_insert,
        has_table_privilege(current_user, relation.oid, 'UPDATE') AS can_update,
        has_table_privilege(current_user, relation.oid, 'DELETE') AS can_delete,
        has_table_privilege(current_user, relation.oid, 'TRUNCATE') AS can_truncate,
        has_table_privilege(current_user, relation.oid, 'REFERENCES') AS can_reference,
        has_table_privilege(current_user, relation.oid, 'TRIGGER') AS can_trigger
      FROM pg_class relation JOIN pg_namespace namespace ON namespace.oid = relation.relnamespace
      WHERE namespace.nspname = 'meridian' AND relation.relkind IN ('r', 'p') ORDER BY relation.relname`)).rows;
    assert.ok(tablePrivileges.length > integrationRlsTables.length);
    for (const privilege of tablePrivileges) {
      if (privilege.name === "schema_versions") {
        assert.deepEqual([privilege.can_select, privilege.can_insert, privilege.can_update, privilege.can_delete], [true, false, false, false]);
      } else {
        assert.deepEqual([privilege.can_select, privilege.can_insert, privilege.can_update, privilege.can_delete], [true, true, true, true], privilege.name);
      }
      assert.deepEqual([privilege.can_truncate, privilege.can_reference, privilege.can_trigger], [false, false, false], privilege.name);
    }
    const functionPrivileges = (await runtime.query<{ name: string; can_execute: boolean }>(`SELECT procedure.proname AS name,
      has_function_privilege(current_user, procedure.oid, 'EXECUTE') AS can_execute
      FROM pg_proc procedure JOIN pg_namespace namespace ON namespace.oid = procedure.pronamespace
      WHERE namespace.nspname = 'meridian' ORDER BY procedure.proname`)).rows;
    assert.ok(functionPrivileges.length > 0, "the fixture includes the protected integration-history trigger function");
    for (const privilege of functionPrivileges) assert.equal(privilege.can_execute, false, privilege.name);

    const sequencePrivileges = (await runtime.query<{ can_usage: boolean; can_select: boolean; can_update: boolean }>(`SELECT
      has_sequence_privilege(current_user, relation.oid, 'USAGE') AS can_usage,
      has_sequence_privilege(current_user, relation.oid, 'SELECT') AS can_select,
      has_sequence_privilege(current_user, relation.oid, 'UPDATE') AS can_update
      FROM pg_class relation JOIN pg_namespace namespace ON namespace.oid = relation.relnamespace
      WHERE namespace.nspname = 'meridian' AND relation.relkind = 'S'`)).rows;
    assert.ok(sequencePrivileges.length > 0, "the fixture includes generated identity sequences");
    for (const privilege of sequencePrivileges) assert.deepEqual(privilege, { can_usage: true, can_select: true, can_update: false });

    const scopeA = scopeFor(randomUUID(), "a"), scopeB = scopeFor(randomUUID(), "b"), scopeC = scopeFor(randomUUID(), "c");
    await seedWorkspace(admin, scopeA);
    await seedWorkspace(admin, scopeB);
    await admin.query("INSERT INTO meridian.workspaces (id, name) VALUES ($1, 'RLS pending workspace')", [scopeC.workspaceId]);
    await admin.query(`INSERT INTO meridian.integration_connections
      (id, workspace_id, store_id, sales_channel_id, target_id, provider_id, market, external_account_id,
       status, authentication_method, api_version, granted_scopes)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'pending_authorization', 'oauth2', 'test-v1', '[]'::jsonb)`,
    [randomUUID(), scopeC.workspaceId, scopeC.storeId, scopeC.salesChannelId, scopeC.targetId, scopeC.providerId, scopeC.market, scopeC.externalAccountId]);
    await admin.end(); admin = undefined;

    const actorA = identityFor(scopeA, "seller-a"), actorB = identityFor(scopeB, "seller-b"), actorC = identityFor(scopeC, "seller-c");
    const sessionDbA = integrationDatabaseForSession(runtime, actorA);
    const sessionDbB = integrationDatabaseForSession(runtime, actorB);
    const sessionStore = PostgresIntegrationSyncStore.forSession(runtime, actorA);
    const backendPid = (await runtime.query<{ pid: number }>("SELECT pg_backend_pid() AS pid")).rows[0].pid;
    for (const table of integrationRlsTables) {
      assert.deepEqual((await runtime.query(`SELECT workspace_id::text FROM meridian.${table}`)).rows, [],
        `${table} must expose no rows without authenticated workspace context`);
      assert.deepEqual((await sessionDbA.query<{ workspace_id: string }>(`SELECT DISTINCT workspace_id::text FROM meridian.${table} ORDER BY workspace_id`)).rows,
        [{ workspace_id: scopeA.workspaceId }], `${table} must expose only workspace A`);
      assert.deepEqual((await sessionDbB.query<{ workspace_id: string }>(`SELECT DISTINCT workspace_id::text FROM meridian.${table} ORDER BY workspace_id`)).rows,
        [{ workspace_id: scopeB.workspaceId }], `${table} must expose only workspace B`);
      assert.deepEqual((await runtime.query<{ visible: boolean }>(`SELECT NULLIF(current_setting('meridian.workspace_id', true), '') IS NULL AS visible`)).rows[0],
        { visible: true }, "transaction-local workspace context must reset before pool reuse");
      assert.equal((await runtime.query<{ pid: number }>("SELECT pg_backend_pid() AS pid")).rows[0].pid, backendPid,
        "the tenant switch and reset checks must reuse the same pooled PostgreSQL connection");
    }
    assert.equal((await sessionStore.getConnection(scopeA))?.scope.workspaceId, scopeA.workspaceId);
    assert.equal(await sessionStore.getConnection(scopeB), null, "a session-bound store must not read another workspace by changing scope");
    assert.throws(() => integrationDatabaseForSession(sessionDbA, actorB), /already bound to another workspace/);

    const connectionWriteDenied = await sessionDbA.query(`INSERT INTO meridian.integration_connections
      (id, workspace_id, store_id, sales_channel_id, target_id, provider_id, market, external_account_id,
       authentication_method, api_version, granted_scopes)
      VALUES ($1, $2, 'foreign-store', 'test-channel', 'test-target', 'test-provider', 'EU', 'foreign-account', 'oauth2', 'test-v1', '[]'::jsonb)`,
    [randomUUID(), scopeB.workspaceId]).then(() => false, (error: unknown) =>
      !!error && typeof error === "object" && "code" in error && (error as { code?: string }).code === "42501");
    assert.equal(connectionWriteDenied, true, "WITH CHECK must deny a cross-workspace insert while workspace A is bound");

    const hiddenUpdate = await sessionDbA.query(`UPDATE meridian.integration_connections SET updated_at = now()
      WHERE workspace_id = $1 RETURNING id`, [scopeB.workspaceId]);
    const hiddenDelete = await sessionDbA.query(`DELETE FROM meridian.integration_connections WHERE workspace_id = $1 RETURNING id`, [scopeB.workspaceId]);
    assert.equal(hiddenUpdate.rows.length, 0, "UPDATE must hide another tenant's rows");
    assert.equal(hiddenDelete.rows.length, 0, "DELETE must hide another tenant's rows");

    const unusedKeys = {
      async currentKey() { throw new CredentialVaultError("key_unavailable"); },
      async keyById() { return null; },
    };
    const credentialService = new WorkspaceIntegrationCredentialService(new PostgresIntegrationCredentialVault(runtime, unusedKeys));
    assert.equal(await credentialService.authorizationGeneration(actorC, scopeC), 0,
      "credential-service reads must bind RLS to the server-session workspace");
    assert.throws(() => credentialService.authorizationGeneration(actorA, scopeC),
      (error) => error instanceof CredentialVaultError && error.code === "workspace_scope_mismatch");
  } finally {
    try { await migrationDb?.close(); } finally {
      try { await runtime?.close(); } finally {
        try { await admin?.end(); } finally {
          try { await isolated.drop(); } finally {
            if (previousDatabaseUrl === undefined) delete process.env.DATABASE_URL;
            else process.env.DATABASE_URL = previousDatabaseUrl;
          }
        }
      }
    }
  }
});
