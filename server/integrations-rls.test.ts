import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { test } from "node:test";
import type { Database, Query } from "./database";
import type { SessionIdentity } from "./auth";
import type { IntegrationScope } from "../lib/integrations/model";
import { CredentialVaultError } from "./integrations/credential-keyring";
import { PostgresIntegrationCredentialVault, WorkspaceIntegrationCredentialService } from "./integrations/credentials";
import { integrationRlsTables } from "./schema-integration-rls";
import { embeddedDatabase, postgresDatabase } from "./database";
import { PostgresIntegrationSyncStore } from "./integrations/store";
import { integrationDatabaseForSession } from "./integrations/workspace-database";

const nativeUrl = process.env.MERIDIAN_TEST_DATABASE_URL;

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
  } finally { await admin.end(); }
  if (!created) throw new Error("Could not create isolated RLS test database");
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

function databaseForClient(client: InstanceType<typeof import("pg").Client>): Database {
  const query = <T extends Record<string, unknown> = Record<string, unknown>>(executor: Query, sql: string, values?: unknown[]) =>
    executor.query<T>(sql, values);
  return {
    query: <T extends Record<string, unknown> = Record<string, unknown>>(sql: string, values?: unknown[]) =>
      query<T>({ query: (text, params) => client.query(text, params), exec: async (text) => { await client.query(text); } }, sql, values),
    exec: async (sql) => { await client.query(sql); },
    async transaction<T>(work: (tx: Query) => Promise<T>) {
      await client.query("BEGIN");
      const tx: Query = {
        query: (sql, values) => client.query(sql, values),
        exec: async (sql) => { await client.query(sql); },
      };
      try {
        const result = await work(tx);
        await client.query("COMMIT");
        return result;
      } catch (error) {
        await client.query("ROLLBACK").catch(() => undefined);
        throw error;
      }
    },
    close: () => client.end(),
  };
}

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

async function readRowsInWorkspace<T extends Record<string, unknown>>(
  client: InstanceType<typeof import("pg").Client>, workspaceId: string,
  work: () => Promise<T[]>,
): Promise<T[]> {
  await client.query("BEGIN");
  try {
    await client.query("SELECT pg_catalog.set_config('meridian.workspace_id', $1, true)", [workspaceId]);
    const rows = await work();
    await client.query("COMMIT");
    return rows;
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  }
}

test("native PostgreSQL 17 enforces integration RLS for a restricted non-owner role", { skip: !nativeUrl, timeout: 120_000 }, async () => {
  const isolated = await createIsolatedNativeDatabase(nativeUrl!);
  const { Client } = await import("pg");
  const roleName = `meridian_rls_${randomUUID().replaceAll("-", "")}`;
  const rolePassword = randomBytes(32).toString("base64url");
  let roleCreated = false;
  let admin: InstanceType<typeof Client> | undefined;
  let app: InstanceType<typeof Client> | undefined;
  let adminDb: Database | undefined;
  try {
    adminDb = await postgresDatabase(isolated.connectionString);
    const pgVersion = (await adminDb.query<{ version: number }>("SELECT current_setting('server_version_num')::integer AS version")).rows[0].version;
    assert.ok(pgVersion >= 170000 && pgVersion < 180000, `RLS verification requires PostgreSQL 17, received ${pgVersion}`);
    await adminDb.close(); adminDb = undefined;

    admin = new Client({ connectionString: isolated.connectionString, connectionTimeoutMillis: 5_000, statement_timeout: 12_000 });
    await admin.connect();
    await admin.query(`CREATE ROLE "${roleName}" LOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOREPLICATION NOINHERIT PASSWORD '${rolePassword}'`);
    roleCreated = true;
    await admin.query(`GRANT CONNECT ON DATABASE "${isolated.name}" TO "${roleName}"`);
    await admin.query(`GRANT USAGE ON SCHEMA meridian TO "${roleName}"`);
    await admin.query(`GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE ${integrationRlsTables.map((table) => `meridian.${table}`).join(", ")} TO "${roleName}"`);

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

    const appUrl = new URL(isolated.connectionString);
    appUrl.username = roleName;
    appUrl.password = rolePassword;
    app = new Client({ connectionString: appUrl.toString(), connectionTimeoutMillis: 5_000, statement_timeout: 12_000 });
    await app.connect();
    const role = (await app.query<{ superuser: boolean; bypassrls: boolean; createdb: boolean; createrole: boolean;
      replication: boolean; schema_create: boolean; owns_connections: boolean }>(`SELECT r.rolsuper AS superuser,
        r.rolbypassrls AS bypassrls, r.rolcreatedb AS createdb, r.rolcreaterole AS createrole,
        r.rolreplication AS replication, has_schema_privilege(current_user, 'meridian', 'CREATE') AS schema_create,
        pg_get_userbyid(c.relowner) = current_user AS owns_connections
      FROM pg_roles r CROSS JOIN pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE r.rolname = current_user AND n.nspname = 'meridian' AND c.relname = 'integration_connections'`)).rows[0];
    assert.deepEqual(role, {
      superuser: false, bypassrls: false, createdb: false, createrole: false, replication: false,
      schema_create: false, owns_connections: false,
    });

    const appRows = (table: string) => readRowsInWorkspace(app!, scopeA.workspaceId, async () =>
      (await app!.query<{ workspace_id: string }>(`SELECT DISTINCT workspace_id::text FROM meridian.${table} ORDER BY workspace_id`)).rows);
    for (const table of integrationRlsTables) {
      assert.deepEqual((await app.query<{ workspace_id: string }>(`SELECT workspace_id::text FROM meridian.${table}`)).rows, [],
        `${table} must expose no rows without workspace context`);
      assert.deepEqual(await appRows(table), [{ workspace_id: scopeA.workspaceId }], `${table} must expose only workspace A`);
    }
    assert.deepEqual((await app.query<{ workspace_id: string }>("SELECT workspace_id::text FROM meridian.integration_connections")).rows, [],
      "transaction-local workspace context must not leak after commit");
    assert.deepEqual(await readRowsInWorkspace(app, randomUUID(), async () =>
      (await app!.query<{ workspace_id: string }>("SELECT workspace_id::text FROM meridian.integration_connections")).rows), [],
    "an unrelated workspace context must not see tenant rows");

    const actorA = identityFor(scopeA, "seller-a"), actorC = identityFor(scopeC, "seller-c");
    const rawAppDb = databaseForClient(app);
    const appDbForSession = integrationDatabaseForSession(rawAppDb, actorA);
    const sessionStore = PostgresIntegrationSyncStore.forSession(rawAppDb, actorA);
    assert.equal((await sessionStore.getConnection(scopeA))?.scope.workspaceId, scopeA.workspaceId);
    assert.equal(await sessionStore.getConnection(scopeB), null, "a session-bound store must not read another workspace by changing scope");
    assert.throws(() => integrationDatabaseForSession(
      integrationDatabaseForSession(appDbForSession, actorA), actorC,
    ), /already bound to another workspace/);

    const connectionWriteDenied = await appDbForSession.query(`INSERT INTO meridian.integration_connections
      (id, workspace_id, store_id, sales_channel_id, target_id, provider_id, market, external_account_id,
       authentication_method, api_version, granted_scopes)
      VALUES ($1, $2, 'foreign-store', 'test-channel', 'test-target', 'test-provider', 'EU', 'foreign-account', 'oauth2', 'test-v1', '[]'::jsonb)`,
    [randomUUID(), scopeB.workspaceId]).then(() => false, (error: unknown) =>
      !!error && typeof error === "object" && "code" in error && (error as { code?: string }).code === "42501");
    assert.equal(connectionWriteDenied, true, "WITH CHECK must deny a cross-workspace insert while workspace A is bound");

    await readRowsInWorkspace(app, scopeA.workspaceId, async () => {
      const updated = await app!.query(`UPDATE meridian.integration_connections SET updated_at = now() WHERE workspace_id = $1`, [scopeB.workspaceId]);
      const deleted = await app!.query(`DELETE FROM meridian.integration_connections WHERE workspace_id = $1`, [scopeB.workspaceId]);
      assert.equal(updated.rowCount, 0, "UPDATE must hide another tenant's rows");
      assert.equal(deleted.rowCount, 0, "DELETE must hide another tenant's rows");
      return [];
    });

    const unusedKeys = {
      async currentKey() { throw new CredentialVaultError("key_unavailable"); },
      async keyById() { return null; },
    };
    const credentialService = new WorkspaceIntegrationCredentialService(new PostgresIntegrationCredentialVault(rawAppDb, unusedKeys));
    assert.equal(await credentialService.authorizationGeneration(actorC, scopeC), 0,
      "credential-service reads must bind RLS to the server-session workspace");
    assert.throws(() => credentialService.authorizationGeneration(actorA, scopeC),
      (error) => error instanceof CredentialVaultError && error.code === "workspace_scope_mismatch");
  } finally {
    try {
      if (app) await app.end();
    } finally {
      try {
        if (admin) await admin.end();
      } finally {
        try {
          await isolated.drop();
        } finally {
          if (roleCreated) {
            const cleanup = new Client({ connectionString: nativeUrl!, connectionTimeoutMillis: 5_000, statement_timeout: 12_000 });
            await cleanup.connect();
            try { await cleanup.query(`DROP ROLE IF EXISTS "${roleName}"`); } finally { await cleanup.end(); }
          }
        }
      }
    }
  }
});
