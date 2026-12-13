import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { Buffer } from "node:buffer";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import type { SessionIdentity } from "./auth";
import { embeddedDatabase } from "./database";
import { CredentialVaultError, EnvironmentIntegrationCredentialKeyProvider, type IntegrationCredentialKeyProvider } from "./integrations/credential-keyring";
import {
  CredentialRefreshOutcomeError, PostgresIntegrationCredentialVault, WorkspaceIntegrationCredentialService,
  type ProviderRefreshCapabilities,
} from "./integrations/credentials";
import { IntegrationSyncFenceError, SafeIntegrationCallbackError, type SyncRunStart } from "../lib/integrations/contracts";
import { PostgresIntegrationSyncStore } from "./integrations/store";
import { rollbackIntegrationSchema } from "./integrations/migrations";
import { migrations } from "./schema";
import type { IntegrationScope } from "../lib/integrations/model";

const rotatingRefreshCapabilities: ProviderRefreshCapabilities = {
  tokenRotation: "rotating", idempotency: "unsupported", uncertainOutcome: "reauthorize",
};

class MemoryKeyring implements IntegrationCredentialKeyProvider {
  activeId = "vault-key-v1";
  readonly keys = new Map<string, Buffer>([[this.activeId, Buffer.alloc(32, 0x31)]]);

  add(id: string, key: Buffer) { this.keys.set(id, Buffer.from(key)); }
  remove(id: string) { this.keys.get(id)?.fill(0); this.keys.delete(id); }
  async currentKey() {
    const material = this.keys.get(this.activeId);
    if (!material) throw new CredentialVaultError("key_unavailable");
    return { id: this.activeId, material: Buffer.from(material) };
  }
  async keyById(id: string) {
    const material = this.keys.get(id);
    return material ? Buffer.from(material) : null;
  }
}

function scopeFor(workspaceId: string, suffix = "a"): IntegrationScope {
  return {
    workspaceId, storeId: `store-${suffix}`, salesChannelId: "trendyol-channel", targetId: "trendyol-tr",
    providerId: "trendyol", market: "TR", externalAccountId: `seller-${suffix}`,
  };
}
function actorFor(scope: IntegrationScope, name: string): SessionIdentity {
  return { accountId: randomUUID(), workspace: { id: scope.workspaceId, name, email: `${name.toLowerCase()}@example.invalid` } };
}
async function pendingConnection(db: Awaited<ReturnType<typeof embeddedDatabase>>, scope: IntegrationScope) {
  await db.query("INSERT INTO meridian.workspaces (id, name) VALUES ($1, $2)", [scope.workspaceId, `Credential ${scope.storeId}`]);
  const store = new PostgresIntegrationSyncStore(db);
  const connection = await store.registerPendingConnection({
    scope, authentication: "oauth2", apiVersion: "not-connected", grantedScopes: ["orders:read"],
  });
  assert.equal(connection.status, "pending_authorization");
  return store;
}
function dbError(error: unknown, code: string, constraint?: string) {
  return !!error && typeof error === "object" && "code" in error && (error as { code?: unknown }).code === code
    && (constraint === undefined || ("constraint" in error && (error as { constraint?: unknown }).constraint === constraint));
}

async function authorizedCredentialFixture(db: Awaited<ReturnType<typeof embeddedDatabase>>, suffix: string) {
  const scope = scopeFor(randomUUID(), suffix), actor = actorFor(scope, `Refresh ${suffix}`), keyring = new MemoryKeyring();
  const store = await pendingConnection(db, scope);
  const vault = new PostgresIntegrationCredentialVault(db, keyring);
  const service = new WorkspaceIntegrationCredentialService(vault);
  const generation = await service.authorizationGeneration(actor, scope);
  await service.authorize(actor, scope, { access_token: `initial-${suffix}`, refresh_token: `refresh-${suffix}` }, generation);
  return { scope, actor, store, vault, service, keyring };
}

test("v14 moves pre-vault authorized connections to reauth_required and blocks unbacked authorization", { timeout: 35_000 }, async () => {
  const db = new PGlite();
  await db.waitReady;
  try {
    for (const migration of migrations.filter(({ version }) => version <= 13)) await db.exec(migration.sql);
    await db.exec(`CREATE TABLE meridian.schema_versions (version integer PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now());
      INSERT INTO meridian.schema_versions(version) SELECT generate_series(1, 13);`);
    const scope = scopeFor(randomUUID());
    await db.query("INSERT INTO meridian.workspaces (id, name) VALUES ($1, 'Legacy authorized workspace')", [scope.workspaceId]);
    await db.query(`INSERT INTO meridian.integration_connections
      (id, workspace_id, store_id, sales_channel_id, target_id, provider_id, market, external_account_id,
       status, authentication_method, api_version, granted_scopes)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'authorized', 'api_key', 'legacy-v13', '[]'::jsonb)`,
    [randomUUID(), scope.workspaceId, scope.storeId, scope.salesChannelId, scope.targetId, scope.providerId, scope.market, scope.externalAccountId]);

    const migration = migrations.find(({ version }) => version === 14);
    assert.ok(migration);
    await db.transaction(async (tx) => {
      await tx.exec(migration.sql);
      await tx.query("INSERT INTO meridian.schema_versions (version) VALUES (14)");
    });
    const upgraded = (await db.query<{ status: string; credential_revision: number | null }>(`SELECT status, credential_revision
      FROM meridian.integration_connections WHERE workspace_id = $1`, [scope.workspaceId])).rows[0];
    assert.deepEqual(upgraded, { status: "reauth_required", credential_revision: null });
    await assert.rejects(db.query(`UPDATE meridian.integration_connections SET status = 'authorized'
      WHERE workspace_id = $1`, [scope.workspaceId]),
    (error) => dbError(error, "23514", "meridian_integration_connection_authorized_credential_check"));
  } finally { await db.close(); }
});

test("credential vault encrypts at rest, enforces workspace scope, rotates keys/tokens, and locally revokes", { timeout: 60_000 }, async () => {
  const db = await embeddedDatabase();
  const keyring = new MemoryKeyring();
  const vault = new PostgresIntegrationCredentialVault(db, keyring);
  const service = new WorkspaceIntegrationCredentialService(vault);
  try {
    const scope = scopeFor(randomUUID()), actor = actorFor(scope, "Seller A");
    const store = await pendingConnection(db, scope);
    const accessToken = "sensitive-access-token-do-not-log-01";
    const refreshToken = "sensitive-refresh-token-do-not-log-02";
    const credentials = { access_token: accessToken, refresh_token: refreshToken, client_secret: "private-client-secret" };
    const initialGeneration = await service.authorizationGeneration(actor, scope);
    assert.equal(initialGeneration, 0);

    await assert.rejects(service.authorize(actor, scope, { api_key: `${accessToken}\ninvalid` }, initialGeneration), (error) => {
      assert.ok(error instanceof CredentialVaultError);
      assert.equal(error.code, "invalid_credentials");
      assert.equal(error.message.includes(accessToken), false);
      return true;
    });
    const unavailableKeys: IntegrationCredentialKeyProvider = {
      async currentKey() { throw new CredentialVaultError("key_unavailable"); },
      async keyById() { return null; },
    };
    const unavailableVault = new PostgresIntegrationCredentialVault(db, unavailableKeys);
    await assert.rejects(unavailableVault.authorize(scope, credentials, initialGeneration),
      (error) => error instanceof CredentialVaultError && error.code === "key_unavailable");
    assert.equal((await store.getConnection(scope))?.status, "pending_authorization");
    assert.equal((await db.query<{ count: number }>(`SELECT count(*)::integer AS count FROM meridian.integration_credentials
      WHERE workspace_id = $1`, [scope.workspaceId])).rows[0].count, 0);
    await assert.rejects(db.query(`UPDATE meridian.integration_connections SET status = 'authorized'
      WHERE workspace_id = $1`, [scope.workspaceId]), (error) => dbError(error, "23514"));
    await assert.rejects(vault.requireReauthorization(scope), (error) => error instanceof CredentialVaultError && error.code === "credential_conflict");
    assert.equal((await store.getConnection(scope))?.status, "pending_authorization");

    const disabledScope = scopeFor(randomUUID(), "disabled"), disabledActor = actorFor(disabledScope, "Disabled Seller");
    const disabledStore = await pendingConnection(db, disabledScope);
    await db.query(`UPDATE meridian.integration_connections SET status = 'disabled' WHERE workspace_id = $1`, [disabledScope.workspaceId]);
    await assert.rejects(service.authorize(disabledActor, disabledScope, { api_key: "must-not-authorize-disabled" }, 0),
      (error) => error instanceof CredentialVaultError && error.code === "credential_conflict");
    await assert.rejects(service.revoke(disabledActor, disabledScope),
      (error) => error instanceof CredentialVaultError && error.code === "credential_conflict");
    assert.equal((await disabledStore.getConnection(disabledScope))?.status, "disabled");

    const otherScope = scopeFor(randomUUID(), "b"), otherActor = actorFor(otherScope, "Seller B");
    assert.throws(() => service.authorize(otherActor, scope, credentials, initialGeneration), (error) => {
      assert.ok(error instanceof CredentialVaultError);
      assert.equal(error.code, "workspace_scope_mismatch");
      assert.equal(error.message.includes(accessToken), false);
      return true;
    });
    assert.equal((await store.getConnection(scope))?.status, "pending_authorization");

    const revision1 = await service.authorize(actor, scope, credentials, initialGeneration);
    assert.equal(revision1, 1);
    assert.deepEqual((await store.getConnection(scope))?.status, "authorized");
    const stored1 = (await db.query<{ key_id: string; revision: number; nonce: Uint8Array; ciphertext: Uint8Array; auth_tag: Uint8Array }>(`SELECT key_id, revision, nonce, ciphertext, auth_tag
      FROM meridian.integration_credentials WHERE workspace_id = $1`, [scope.workspaceId])).rows[0];
    assert.equal(stored1.key_id, "vault-key-v1");
    assert.equal(stored1.revision, 1);
    assert.equal(Buffer.from(stored1.nonce).length, 12);
    assert.equal(Buffer.from(stored1.auth_tag).length, 16);
    const ciphertext1 = Buffer.from(stored1.ciphertext).toString("utf8");
    for (const secret of Object.values(credentials)) assert.equal(ciphertext1.includes(secret), false);

    await assert.rejects(rollbackIntegrationSchema(db), /contains persistent data/);
    const adapterResult = await vault.withCredentials(scope, async (resolved) => {
      assert.deepEqual({ ...resolved }, credentials);
      return "adapter-only-result";
    });
    assert.equal(adapterResult, "adapter-only-result");
    await assert.rejects(vault.withCredentials(scope, async (resolved) => {
      throw new Error(`provider error contained ${resolved.access_token}`);
    }), (error) => {
      assert.ok(error instanceof CredentialVaultError);
      assert.equal(error.code, "credential_unavailable");
      assert.equal(error.message.includes(accessToken), false);
      return true;
    });
    await assert.rejects(vault.withCredentials({ ...scope, targetId: "different-target" }, async () => undefined),
      (error) => error instanceof CredentialVaultError && error.code === "credential_unavailable");

    keyring.add("vault-key-v2", Buffer.alloc(32, 0x72));
    keyring.activeId = "vault-key-v2";
    assert.equal(await service.rotateEncryptionKey(actor, scope), true);
    const stored2 = (await db.query<{ key_id: string; revision: number; ciphertext: Uint8Array }>(`SELECT key_id, revision, ciphertext
      FROM meridian.integration_credentials WHERE workspace_id = $1`, [scope.workspaceId])).rows[0];
    assert.equal(stored2.key_id, "vault-key-v2");
    assert.equal(stored2.revision, 2);
    assert.notDeepEqual(Buffer.from(stored2.ciphertext), Buffer.from(stored1.ciphertext));
    assert.equal((await db.query<{ count: number }>(`SELECT count(*)::integer AS count FROM meridian.integration_credentials
      WHERE workspace_id = $1`, [scope.workspaceId])).rows[0].count, 1, "old ciphertext revisions are removed during rewrap");
    keyring.remove("vault-key-v1");
    assert.equal(await vault.withCredentials(scope, async (resolved) => resolved.access_token), accessToken);

    const rotatedAccess = "sensitive-access-token-rotated-03";
    await assert.rejects(service.rotateCredentials(actor, scope, { access_token: "stale-provider-token" }, 1),
      (error) => error instanceof CredentialVaultError && error.code === "credential_conflict");
    assert.equal(await vault.withCredentials(scope, async (resolved) => resolved.access_token), accessToken);
    await assert.rejects(service.refreshCredentials(actor, scope, rotatingRefreshCapabilities, async (resolved) => {
      assert.equal(resolved.refresh_token, refreshToken);
      throw new CredentialRefreshOutcomeError("not_sent");
    }), (error) => {
      assert.ok(error instanceof CredentialVaultError);
      assert.equal(error.code, "credential_unavailable");
      assert.equal(error.message.includes(refreshToken), false);
      return true;
    });
    assert.equal((await store.getConnection(scope))?.status, "authorized", "a provider-confirmed not-sent failure preserves the current credential");

    const revision3 = await service.refreshCredentials(actor, scope, rotatingRefreshCapabilities, async (resolved) => {
      assert.equal(resolved.access_token, accessToken);
      return { access_token: rotatedAccess, refresh_token: "refresh-v2" };
    });
    assert.equal(revision3, 3);
    assert.equal(await vault.withCredentials(scope, async (resolved) => resolved.access_token), rotatedAccess);
    assert.equal((await db.query<{ count: number }>(`SELECT count(*)::integer AS count FROM meridian.integration_credentials
      WHERE workspace_id = $1 AND revision = 2`, [scope.workspaceId])).rows[0].count, 0);

    await service.requireReauthorization(actor, scope);
    assert.equal((await store.getConnection(scope))?.status, "reauth_required");
    assert.equal((await db.query<{ count: number }>(`SELECT count(*)::integer AS count FROM meridian.integration_credentials
      WHERE workspace_id = $1`, [scope.workspaceId])).rows[0].count, 0);
    await assert.rejects(vault.withCredentials(scope, async () => undefined), (error) => {
      assert.ok(error instanceof CredentialVaultError);
      assert.equal(error.code, "credential_unavailable");
      assert.equal(error.message.includes(rotatedAccess), false);
      return true;
    });

    const reauthGeneration = await service.authorizationGeneration(actor, scope);
    assert.equal(reauthGeneration, 4);
    await service.authorize(actor, scope, { api_key: "reauthorized-token" }, reauthGeneration);
    assert.equal((await db.query<{ credential_generation: number }>(`SELECT credential_generation
      FROM meridian.integration_connections WHERE workspace_id = $1`, [scope.workspaceId])).rows[0].credential_generation, 5);
    assert.equal((await store.getConnection(scope))?.status, "authorized");

    let signalRefreshStarted!: () => void;
    let releaseRefresh!: () => void;
    const refreshStarted = new Promise<void>((resolve) => { signalRefreshStarted = resolve; });
    const refreshGate = new Promise<void>((resolve) => { releaseRefresh = resolve; });
    const staleRefresh = service.refreshCredentials(actor, scope, rotatingRefreshCapabilities, async () => {
      signalRefreshStarted();
      await refreshGate;
      return { access_token: "stale-refresh-token" };
    });
    await refreshStarted;
    await service.revoke(actor, scope);
    assert.equal((await store.getConnection(scope))?.status, "revoked");
    assert.equal((await db.query<{ count: number }>(`SELECT count(*)::integer AS count FROM meridian.integration_credentials
      WHERE workspace_id = $1`, [scope.workspaceId])).rows[0].count, 0);
    const generationAfterRevoke = await service.authorizationGeneration(actor, scope);
    assert.equal(generationAfterRevoke, 6);
    await service.revoke(actor, scope); // Even a repeated revoke invalidates a pending OAuth callback.
    await assert.rejects(service.authorize(actor, scope, { api_key: "stale-oauth-grant" }, generationAfterRevoke),
      (error) => error instanceof CredentialVaultError && error.code === "credential_conflict");
    const freshGeneration = await service.authorizationGeneration(actor, scope);
    assert.equal(freshGeneration, 7);
    await service.authorize(actor, scope, { api_key: "fresh-after-revoke" }, freshGeneration);
    releaseRefresh();
    await assert.rejects(staleRefresh, (error) => error instanceof CredentialVaultError && error.code === "credential_conflict");
    assert.equal(await vault.withCredentials(scope, async (resolved) => resolved.api_key), "fresh-after-revoke");

    await service.revoke(actor, scope);
    assert.equal((await store.getConnection(scope))?.status, "revoked");
    const finalConnection = (await db.query<{ credential_revision: number | null; credential_generation: number }>(`SELECT credential_revision, credential_generation
      FROM meridian.integration_connections WHERE workspace_id = $1`, [scope.workspaceId])).rows[0];
    assert.equal(finalConnection.credential_revision, null);
    assert.equal(finalConnection.credential_generation, 9, "the non-secret generation survives deletion to invalidate stale callbacks");
    assert.equal((await db.query<{ count: number }>(`SELECT count(*)::integer AS count FROM meridian.integration_credentials
      WHERE workspace_id = $1`, [scope.workspaceId])).rows[0].count, 0);
  } finally { await db.close(); }
});

test("refresh leases are single-flight across vault instances and pass only declared idempotency keys", { timeout: 45_000 }, async () => {
  const db = await embeddedDatabase();
  try {
    const fixture = await authorizedCredentialFixture(db, "single-flight");
    const secondVault = new PostgresIntegrationCredentialVault(db, fixture.keyring);
    const secondService = new WorkspaceIntegrationCredentialService(secondVault);
    const capabilities: ProviderRefreshCapabilities = {
      tokenRotation: "rotating", idempotency: "attempt_id", uncertainOutcome: "reauthorize",
    };
    let callbackCount = 0, announceStarted!: () => void, release!: () => void;
    const started = new Promise<void>((resolve) => { announceStarted = resolve; });
    const gate = new Promise<void>((resolve) => { release = resolve; });
    const first = fixture.service.refreshCredentials(fixture.actor, fixture.scope, capabilities, async (_credentials, attempt) => {
      callbackCount++;
      assert.equal(attempt.idempotencyKey, attempt.attemptId);
      assert.equal(attempt.credentialGeneration, 1);
      announceStarted();
      await gate;
      return { access_token: "single-flight-rotated" };
    });
    await started;
    await assert.rejects(secondService.refreshCredentials(fixture.actor, fixture.scope, capabilities, async () => {
      callbackCount++;
      return { access_token: "must-not-run" };
    }), (error) => error instanceof SafeIntegrationCallbackError && error.code === "credential_refresh_in_progress");
    release();
    assert.equal(await first, 2);
    assert.equal(callbackCount, 1);
    assert.equal(await fixture.vault.withCredentials(fixture.scope, async (credentials) => credentials.access_token), "single-flight-rotated");
    assert.deepEqual((await db.query<{ state: string; provider_idempotency: string; credential_generation: number }>(`SELECT state,
      provider_idempotency, credential_generation FROM meridian.integration_credential_refresh_leases WHERE workspace_id = $1`,
    [fixture.scope.workspaceId])).rows[0], { state: "succeeded", provider_idempotency: "attempt_id", credential_generation: 2 });
  } finally { await db.close(); }
});

test("uncertain provider outcomes and refresh persistence failures require reauthorization", { timeout: 60_000 }, async () => {
  const db = await embeddedDatabase();
  try {
    const uncertain = await authorizedCredentialFixture(db, "uncertain");
    await assert.rejects(uncertain.service.refreshCredentials(uncertain.actor, uncertain.scope, rotatingRefreshCapabilities, async () => {
      throw new CredentialRefreshOutcomeError("outcome_unknown");
    }), (error) => error instanceof SafeIntegrationCallbackError
      && error.code === "credential_refresh_recovery_required" && !error.message.includes("refresh-uncertain"));
    assert.equal((await uncertain.store.getConnection(uncertain.scope))?.status, "reauth_required");
    assert.equal((await db.query<{ count: number }>(`SELECT count(*)::integer AS count FROM meridian.integration_credentials
      WHERE workspace_id = $1`, [uncertain.scope.workspaceId])).rows[0].count, 0);
    assert.equal((await db.query<{ state: string }>(`SELECT state FROM meridian.integration_credential_refresh_leases
      WHERE workspace_id = $1`, [uncertain.scope.workspaceId])).rows[0].state, "recovery_required");
    const uncertainGeneration = await uncertain.service.authorizationGeneration(uncertain.actor, uncertain.scope);
    assert.equal(uncertainGeneration, 2);
    await uncertain.service.authorize(uncertain.actor, uncertain.scope, { access_token: "uncertain-reauthorized" }, uncertainGeneration);
    assert.equal((await db.query<{ state: string }>(`SELECT state FROM meridian.integration_credential_refresh_leases
      WHERE workspace_id = $1`, [uncertain.scope.workspaceId])).rows[0].state, "reauthorized");
    assert.equal(await uncertain.vault.withCredentials(uncertain.scope, async (credentials) => credentials.access_token), "uncertain-reauthorized");

    const persistence = await authorizedCredentialFixture(db, "persist-failure");
    await db.exec(`CREATE FUNCTION meridian.reject_test_refresh_envelope() RETURNS trigger LANGUAGE plpgsql AS $refresh_failure$
      BEGIN
        IF NEW.workspace_id = '${persistence.scope.workspaceId}'::uuid THEN
          RAISE EXCEPTION 'synthetic credential persistence failure' USING ERRCODE = '23514';
        END IF;
        RETURN NEW;
      END $refresh_failure$;
      CREATE TRIGGER meridian_test_refresh_envelope_failure BEFORE INSERT ON meridian.integration_credentials
      FOR EACH ROW EXECUTE FUNCTION meridian.reject_test_refresh_envelope();`);
    await assert.rejects(persistence.service.refreshCredentials(persistence.actor, persistence.scope, rotatingRefreshCapabilities, async () => ({
      access_token: "provider-rotated-but-not-persisted",
    })), (error) => error instanceof SafeIntegrationCallbackError
      && error.code === "credential_refresh_recovery_required" && !error.message.includes("provider-rotated-but-not-persisted"));
    assert.equal((await persistence.store.getConnection(persistence.scope))?.status, "reauth_required");
    assert.equal((await db.query<{ count: number }>(`SELECT count(*)::integer AS count FROM meridian.integration_credentials
      WHERE workspace_id = $1`, [persistence.scope.workspaceId])).rows[0].count, 0);
    assert.equal((await db.query<{ state: string; failure_code: string }>(`SELECT state, failure_code
      FROM meridian.integration_credential_refresh_leases WHERE workspace_id = $1`, [persistence.scope.workspaceId])).rows[0].state,
    "recovery_required");
    await db.exec("DROP TRIGGER meridian_test_refresh_envelope_failure ON meridian.integration_credentials;");
    await db.exec("DROP FUNCTION meridian.reject_test_refresh_envelope();");
    const recoveryGeneration = await persistence.service.authorizationGeneration(persistence.actor, persistence.scope);
    await persistence.service.authorize(persistence.actor, persistence.scope, { access_token: "persistence-reauthorized" }, recoveryGeneration);
    assert.equal(await persistence.vault.withCredentials(persistence.scope, async (credentials) => credentials.access_token), "persistence-reauthorized");
  } finally { await db.close(); }
});

test("expired or stolen refresh leases fence stale workers and recover only by reauthorization", { timeout: 60_000 }, async () => {
  const db = await embeddedDatabase();
  try {
    const fixture = await authorizedCredentialFixture(db, "lease-expiry");
    let announceStarted!: () => void, release!: () => void;
    const started = new Promise<void>((resolve) => { announceStarted = resolve; });
    const gate = new Promise<void>((resolve) => { release = resolve; });
    const staleWorker = fixture.service.refreshCredentials(fixture.actor, fixture.scope, rotatingRefreshCapabilities, async () => {
      announceStarted();
      await gate;
      return { access_token: "must-not-persist-after-lease-expiry" };
    });
    await started;
    const ownedLease = (await db.query<{ attempt_id: string; lease_owner_id: string }>(`SELECT attempt_id, lease_owner_id
      FROM meridian.integration_credential_refresh_leases WHERE workspace_id = $1`, [fixture.scope.workspaceId])).rows[0];
    assert.ok(ownedLease.attempt_id && ownedLease.lease_owner_id);
    await db.query(`UPDATE meridian.integration_credential_refresh_leases SET lease_owner_id = $8
      WHERE workspace_id = $1 AND store_id = $2 AND sales_channel_id = $3 AND target_id = $4
        AND provider_id = $5 AND market = $6 AND external_account_id = $7`, [
      fixture.scope.workspaceId, fixture.scope.storeId, fixture.scope.salesChannelId, fixture.scope.targetId,
      fixture.scope.providerId, fixture.scope.market, fixture.scope.externalAccountId, randomUUID(),
    ]);
    release();
    await assert.rejects(staleWorker, (error) => error instanceof CredentialVaultError && error.code === "credential_conflict");
    await assert.rejects(fixture.vault.withCredentials(fixture.scope, async () => undefined),
      (error) => error instanceof SafeIntegrationCallbackError && error.code === "credential_refresh_in_progress");
    await db.query(`UPDATE meridian.integration_credential_refresh_leases SET lease_expires_at = now() - interval '1 second'
      WHERE workspace_id = $1 AND store_id = $2 AND sales_channel_id = $3 AND target_id = $4
        AND provider_id = $5 AND market = $6 AND external_account_id = $7`, [
      fixture.scope.workspaceId, fixture.scope.storeId, fixture.scope.salesChannelId, fixture.scope.targetId,
      fixture.scope.providerId, fixture.scope.market, fixture.scope.externalAccountId,
    ]);
    await assert.rejects(fixture.vault.withCredentials(fixture.scope, async () => undefined),
      (error) => error instanceof SafeIntegrationCallbackError && error.code === "credential_refresh_recovery_required");
    assert.equal((await fixture.store.getConnection(fixture.scope))?.status, "reauth_required");
    assert.equal((await db.query<{ state: string }>(`SELECT state FROM meridian.integration_credential_refresh_leases
      WHERE workspace_id = $1`, [fixture.scope.workspaceId])).rows[0].state, "recovery_required");
    assert.equal((await db.query<{ count: number }>(`SELECT count(*)::integer AS count FROM meridian.integration_credentials
      WHERE workspace_id = $1`, [fixture.scope.workspaceId])).rows[0].count, 0);
  } finally { await db.close(); }
});

test("revocation fences an existing sync generation before page commit and after reauthorization", { timeout: 45_000 }, async () => {
  const db = await embeddedDatabase();
  try {
    const fixture = await authorizedCredentialFixture(db, "sync-fence");
    const run: SyncRunStart = {
      runId: randomUUID(), scope: fixture.scope, resource: "orders", startedAt: "2026-11-18T11:00:00.000Z",
    };
    await fixture.store.startRun(run);
    await fixture.store.assertRunCurrent(run);
    await fixture.service.revoke(fixture.actor, fixture.scope);
    await assert.rejects(fixture.store.assertRunCurrent(run), (error) => error instanceof IntegrationSyncFenceError);
    await assert.rejects(fixture.store.commitPage({
      runId: run.runId, scope: run.scope, resource: run.resource, expectedCursor: null, expectedRevision: 0,
      nextCursor: "stale-cursor", nextWatermark: null, records: [],
    }), (error) => error instanceof IntegrationSyncFenceError);
    assert.deepEqual(await fixture.store.getCheckpoint(fixture.scope, "orders"), { cursor: null, watermark: null, revision: 0 });
    const reauthorizationGeneration = await fixture.service.authorizationGeneration(fixture.actor, fixture.scope);
    await fixture.service.authorize(fixture.actor, fixture.scope, { access_token: "new-sync-generation" }, reauthorizationGeneration);
    await assert.rejects(fixture.store.commitPage({
      runId: run.runId, scope: run.scope, resource: run.resource, expectedCursor: null, expectedRevision: 0,
      nextCursor: "stale-after-reauth", nextWatermark: null, records: [],
    }), (error) => error instanceof IntegrationSyncFenceError);
    const freshRun = { ...run, runId: randomUUID(), startedAt: "2026-11-18T11:01:00.000Z" };
    await fixture.store.startRun(freshRun);
    await fixture.store.assertRunCurrent(freshRun);
    assert.deepEqual(await fixture.store.commitPage({
      runId: freshRun.runId, scope: freshRun.scope, resource: freshRun.resource, expectedCursor: null, expectedRevision: 0,
      nextCursor: null, nextWatermark: null, records: [],
    }), { inserted: 0, unchanged: 0, updated: 0, conflicts: 0 });
  } finally { await db.close(); }
});

test("credential authentication tags reject tampered ciphertext without exposing secrets",  { timeout: 35_000 }, async () => {
  const db = await embeddedDatabase();
  const keyring = new MemoryKeyring();
  const vault = new PostgresIntegrationCredentialVault(db, keyring);
  const service = new WorkspaceIntegrationCredentialService(vault);
  try {
    const scope = scopeFor(randomUUID(), "tamper"), actor = actorFor(scope, "Tamper Seller");
    await pendingConnection(db, scope);
    const generation = await service.authorizationGeneration(actor, scope);
    await service.authorize(actor, scope, { access_token: "tamper-test-secret" }, generation);
    const stored = (await db.query<{ revision: number; ciphertext: Uint8Array }>(`SELECT revision, ciphertext
      FROM meridian.integration_credentials WHERE workspace_id = $1`, [scope.workspaceId])).rows[0];
    const tampered = Buffer.from(stored.ciphertext);
    tampered[0] ^= 0x01;
    await db.query(`UPDATE meridian.integration_credentials SET ciphertext = $8
      WHERE workspace_id = $1 AND store_id = $2 AND sales_channel_id = $3 AND target_id = $4
        AND provider_id = $5 AND market = $6 AND external_account_id = $7 AND revision = $9`,
    [scope.workspaceId, scope.storeId, scope.salesChannelId, scope.targetId, scope.providerId, scope.market,
      scope.externalAccountId, tampered, stored.revision]);
    await assert.rejects(vault.withCredentials(scope, async () => undefined), (error) => {
      assert.ok(error instanceof CredentialVaultError);
      assert.equal(error.code, "credential_unavailable");
      assert.equal(error.message.includes("tamper-test-secret"), false);
      return true;
    });
    await service.revoke(actor, scope);
  } finally { await db.close(); }
});

test("environment keyring uses versioned external keys and fails closed when configuration is absent", async () => {
  const first = Buffer.alloc(32, 0x11), second = Buffer.alloc(32, 0x22);
  const provider = new EnvironmentIntegrationCredentialKeyProvider({
    MERIDIAN_INTEGRATION_CREDENTIAL_KEYRING: JSON.stringify({ "env-v1": first.toString("base64"), "env-v2": second.toString("base64") }),
    MERIDIAN_INTEGRATION_CREDENTIAL_ACTIVE_KEY_ID: "env-v2",
  });
  const active = await provider.currentKey();
  assert.equal(active.id, "env-v2");
  assert.deepEqual(active.material, second);
  active.material.fill(0);
  const old = await provider.keyById("env-v1");
  assert.deepEqual(old, first);
  old?.fill(0);
  await assert.rejects(new EnvironmentIntegrationCredentialKeyProvider({}).currentKey(), (error) => {
    assert.ok(error instanceof CredentialVaultError);
    assert.equal(error.code, "key_unavailable");
    assert.equal(error.message.includes(first.toString("base64")), false);
    return true;
  });
});
