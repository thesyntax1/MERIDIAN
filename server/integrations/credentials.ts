import { Buffer } from "node:buffer";
import { createCipheriv, createDecipheriv, randomBytes, randomUUID } from "node:crypto";
import { SafeIntegrationCallbackError, type AdapterCredentials, type CredentialProvider } from "../../lib/integrations/contracts";
import type { IntegrationScope } from "../../lib/integrations/model";
import type { SessionIdentity } from "../auth";
import type { Database, Query } from "../database";
import { CredentialVaultError, type CredentialKey, type IntegrationCredentialKeyProvider } from "./credential-keyring";
import { integrationDatabaseForSession } from "./workspace-database";

export type IntegrationCredentialMaterial = AdapterCredentials;

type CredentialRow = {
  status: string;
  credential_revision: number | null;
  credential_generation: number;
  revision: number | null;
  key_id: string | null;
  nonce: Uint8Array | null;
  ciphertext: Uint8Array | null;
  auth_tag: Uint8Array | null;
  refresh_state?: string | null;
};
type CredentialContext = { generation: number; keyId: string; material: IntegrationCredentialMaterial };
type ConnectionRow = { status: string; credential_revision: number | null; credential_generation: number };
type RefreshLeaseRow = {
  attempt_id: string;
  lease_owner_id: string | null;
  credential_generation: number;
  state: string;
  lease_expires_at: Date | string | null;
  provider_token_rotation?: ProviderRefreshCapabilities["tokenRotation"];
  provider_idempotency?: ProviderRefreshCapabilities["idempotency"];
  uncertain_outcome?: ProviderRefreshCapabilities["uncertainOutcome"];
  lease_active?: boolean;
};
type RefreshLease = { attemptId: string; ownerId: string; generation: number; durationMs: number };
class RefreshLeaseExpiredError extends Error {
  constructor() { super("Refresh lease expired"); this.name = "RefreshLeaseExpiredError"; }
}
export type ProviderRefreshCapabilities = Readonly<{
  tokenRotation: "unknown" | "non_rotating" | "rotating";
  idempotency: "unsupported" | "attempt_id";
  uncertainOutcome: "reauthorize";
}>;
export type CredentialRefreshAttempt = Readonly<{
  attemptId: string;
  credentialGeneration: number;
  idempotencyKey: string | null;
}>;
export type CredentialRefreshFailureOutcome = "not_sent" | "invalid_grant" | "outcome_unknown";
const refreshRotationModes = ["unknown", "non_rotating", "rotating"] as const;
const refreshIdempotencyModes = ["unsupported", "attempt_id"] as const;
function canonicalRefreshCapabilities(value: unknown): ProviderRefreshCapabilities | null {
  try {
    if (!value || typeof value !== "object" || Array.isArray(value)) return null;
    const prototype = Object.getPrototypeOf(value);
    if (prototype !== Object.prototype && prototype !== null) return null;
    const capability = value as Record<string, unknown>;
    if (Object.keys(capability).length !== 3 || !Object.hasOwn(capability, "tokenRotation")
      || !Object.hasOwn(capability, "idempotency") || !Object.hasOwn(capability, "uncertainOutcome")
      || !(refreshRotationModes as readonly unknown[]).includes(capability.tokenRotation)
      || !(refreshIdempotencyModes as readonly unknown[]).includes(capability.idempotency)
      || capability.uncertainOutcome !== "reauthorize") return null;
    return Object.freeze({
      tokenRotation: capability.tokenRotation as ProviderRefreshCapabilities["tokenRotation"],
      idempotency: capability.idempotency as ProviderRefreshCapabilities["idempotency"],
      uncertainOutcome: "reauthorize",
    });
  } catch { return null; }
}

/** A provider-neutral, value-free refresh outcome. Only `not_sent` preserves the old token. */
export class CredentialRefreshOutcomeError extends Error {
  constructor(readonly outcome: CredentialRefreshFailureOutcome) {
    super(outcome);
    this.name = "CredentialRefreshOutcomeError";
  }
}

type DatabaseKeyRow = {
  revision: number;
  key_id: string;
  nonce: Uint8Array;
  ciphertext: Uint8Array;
  auth_tag: Uint8Array;
};

const scopeColumns = ["workspace_id", "store_id", "sales_channel_id", "target_id", "provider_id", "market", "external_account_id"] as const;
const scopeKeys = ["workspaceId", "storeId", "salesChannelId", "targetId", "providerId", "market", "externalAccountId"] as const;
const secretKeys = new Set(["access_token", "refresh_token", "api_key", "api_secret", "client_secret", "username", "password"]);
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const keyIdPattern = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
const valuePattern = /^[^\u0000-\u001f\u007f]*$/;
const maxSecretLength = 16_384;
const maxPlaintextBytes = 32_768;
const aadVersion = "meridian-integration-credential-v1";
const connectionScopeFilter = scopeColumns.map((column, index) => `${column} = $${index + 1}`).join(" AND ");

const isPlainObject = (value: unknown): value is Record<string, unknown> => {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
};
const safeScopeText = (value: unknown, maximum: number): value is string => typeof value === "string"
  && value.length > 0 && value.length <= maximum && valuePattern.test(value);

function validScope(value: unknown): value is IntegrationScope {
  if (!isPlainObject(value) || Object.keys(value).length !== scopeKeys.length || !scopeKeys.every((key) => Object.hasOwn(value, key))) return false;
  const scope = value as unknown as IntegrationScope;
  return uuidPattern.test(scope.workspaceId) && scope.workspaceId === scope.workspaceId.toLowerCase()
    && safeScopeText(scope.storeId, 128) && safeScopeText(scope.salesChannelId, 160) && safeScopeText(scope.targetId, 160)
    && safeScopeText(scope.providerId, 160) && safeScopeText(scope.market, 80) && safeScopeText(scope.externalAccountId, 256);
}

function valuesForScope(scope: IntegrationScope) {
  return [scope.workspaceId, scope.storeId, scope.salesChannelId, scope.targetId, scope.providerId, scope.market, scope.externalAccountId];
}

function canonicalMaterial(value: unknown): Record<string, string> {
  if (!isPlainObject(value)) throw new CredentialVaultError("invalid_credentials");
  const entries = Object.entries(value);
  if (entries.length < 1 || entries.length > secretKeys.size) throw new CredentialVaultError("invalid_credentials");
  const result: Record<string, string> = Object.create(null) as Record<string, string>;
  for (const [key, secret] of entries.sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)) {
    if (!secretKeys.has(key) || typeof secret !== "string" || secret.length < 1 || secret.length > maxSecretLength || !valuePattern.test(secret)) {
      throw new CredentialVaultError("invalid_credentials");
    }
    result[key] = secret;
  }
  if (Buffer.byteLength(JSON.stringify(result), "utf8") > maxPlaintextBytes) throw new CredentialVaultError("invalid_credentials");
  return result;
}

function clearMaterial(material: Record<string, string>) {
  for (const key of Object.keys(material)) material[key] = "";
}
function clearCandidateMaterial(value: unknown) {
  try {
    if (!value || typeof value !== "object" || Array.isArray(value)) return;
    for (const [key, entry] of Object.entries(value)) {
      if (typeof entry === "string") {
        try { (value as Record<string, unknown>)[key] = ""; } catch { /* best-effort clear for mutable provider results */ }
      }
    }
  } catch { /* never expose an object-inspection error from a provider result */ }
}

function additionalData(scope: IntegrationScope, revision: number, keyId: string) {
  return Buffer.from(JSON.stringify([
    aadVersion, keyId, scope.workspaceId, scope.storeId, scope.salesChannelId, scope.targetId,
    scope.providerId, scope.market, scope.externalAccountId, revision,
  ]), "utf8");
}

type EncryptedMaterial = { nonce: Buffer; ciphertext: Buffer; authTag: Buffer };
function encryptMaterial(scope: IntegrationScope, revision: number, key: CredentialKey, value: Record<string, string>): EncryptedMaterial {
  if (!keyIdPattern.test(key.id) || key.material.length !== 32 || !Number.isInteger(revision) || revision < 1) {
    throw new CredentialVaultError("key_unavailable");
  }
  const nonce = randomBytes(12);
  const plaintext = Buffer.from(JSON.stringify(value), "utf8");
  try {
    const cipher = createCipheriv("aes-256-gcm", key.material, nonce);
    cipher.setAAD(additionalData(scope, revision, key.id));
    const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
    return { nonce, ciphertext, authTag: cipher.getAuthTag() };
  } finally { plaintext.fill(0); }
}

function decryptMaterial(scope: IntegrationScope, row: DatabaseKeyRow, key: Buffer): Record<string, string> {
  if (key.length !== 32 || !keyIdPattern.test(row.key_id) || !Number.isInteger(row.revision) || row.revision < 1) {
    throw new CredentialVaultError("credential_unavailable");
  }
  let plaintext: Buffer | undefined;
  try {
    const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(row.nonce));
    decipher.setAAD(additionalData(scope, row.revision, row.key_id));
    decipher.setAuthTag(Buffer.from(row.auth_tag));
    plaintext = Buffer.concat([decipher.update(Buffer.from(row.ciphertext)), decipher.final()]);
    const parsed = JSON.parse(plaintext.toString("utf8")) as unknown;
    return canonicalMaterial(parsed);
  } catch {
    throw new CredentialVaultError("credential_unavailable");
  } finally { plaintext?.fill(0); }
}

/**
 * PostgreSQL-backed AES-256-GCM vault. Only ciphertext, nonce, tag, key ID and revision are persisted.
 * This server-only provider intentionally exposes material only to the engine's callback boundary.
 */
export class PostgresIntegrationCredentialVault implements CredentialProvider {
  constructor(private readonly db: Database, private readonly keys: IntegrationCredentialKeyProvider) {}

  /** Bind this server-only vault to the identity returned by the session reader before user-facing access. */
  forSession(identity: SessionIdentity): PostgresIntegrationCredentialVault {
    return new PostgresIntegrationCredentialVault(integrationDatabaseForSession(this.db, identity), this.keys);
  }

  /** Read the generation to bind to an opaque server-side OAuth state before redirecting to a provider. */
  async authorizationGeneration(scope: IntegrationScope): Promise<number> {
    if (!validScope(scope)) throw new CredentialVaultError("invalid_scope");
    await this.recoverExpiredRefreshLease(scope);
    let row: ConnectionRow | undefined;
    try {
      const result = await this.db.query<ConnectionRow>(`SELECT status, credential_revision, credential_generation
        FROM meridian.integration_connections WHERE ${connectionScopeFilter}`, valuesForScope(scope));
      row = result.rows[0];
    } catch { throw new CredentialVaultError("connection_unavailable"); }
    if (!row) throw new CredentialVaultError("connection_unavailable");
    if (!["pending_authorization", "reauth_required", "revoked"].includes(row.status)) {
      throw new CredentialVaultError("credential_conflict");
    }
    const generation = Number(row.credential_generation);
    if (!Number.isSafeInteger(generation) || generation < 0 || generation > 2_147_483_647) {
      throw new CredentialVaultError("credential_unavailable");
    }
    return generation;
  }

  /** Completes an authorization only if its server-side state still matches the connection generation. */
  authorize(scope: IntegrationScope, credentials: IntegrationCredentialMaterial, expectedGeneration: number): Promise<number> {
    return this.writeCredentials(scope, credentials, ["pending_authorization", "reauth_required", "revoked"], expectedGeneration);
  }

  /** Replace provider-issued tokens only if no newer credential generation won the race. */
  rotateCredentials(scope: IntegrationScope, credentials: IntegrationCredentialMaterial, expectedGeneration: number): Promise<number> {
    return this.writeCredentials(scope, credentials, ["authorized"], expectedGeneration);
  }

  /**
   * Coordinate a provider refresh with a durable per-connection lease. The callback receives a stable
   * attempt ID for providers that explicitly support idempotency or recovery; this vault assumes neither.
   */
  async refreshCredentials(
    scope: IntegrationScope,
    capabilities: ProviderRefreshCapabilities,
    refresh: (credentials: AdapterCredentials, attempt: CredentialRefreshAttempt) => Promise<IntegrationCredentialMaterial>,
    leaseDurationMs = 60_000,
  ): Promise<number> {
    const declaredCapabilities = canonicalRefreshCapabilities(capabilities);
    if (!declaredCapabilities) throw new CredentialVaultError("credential_conflict");
    if (!Number.isSafeInteger(leaseDurationMs) || leaseDurationMs < 1 || leaseDurationMs > 600_000) {
      throw new CredentialVaultError("credential_conflict");
    }
    const context = await this.decryptCurrent(scope);
    let refreshed: Record<string, string> | undefined;
    let returned: IntegrationCredentialMaterial | undefined;
    let lease: RefreshLease | undefined;
    try {
      lease = await this.acquireRefreshLease(scope, context.generation, leaseDurationMs, declaredCapabilities);
      await this.markRefreshProviderStarted(scope, lease);

      try {
        returned = await refresh(context.material, {
          attemptId: lease.attemptId,
          credentialGeneration: lease.generation,
          idempotencyKey: declaredCapabilities.idempotency === "attempt_id" ? lease.attemptId : null,
        });
      } catch (error) {
        if (error instanceof CredentialRefreshOutcomeError && error.outcome === "not_sent") {
          await this.markRefreshSafeFailure(scope, lease, "provider_not_sent");
          throw new CredentialVaultError("credential_unavailable");
        }
        await this.markRefreshRecoveryRequired(scope, lease, error instanceof CredentialRefreshOutcomeError
          ? error.outcome : "provider_outcome_unknown");
        throw new SafeIntegrationCallbackError("credential_refresh_recovery_required");
      }

      try { refreshed = canonicalMaterial(returned); }
      catch {
        await this.markRefreshRecoveryRequired(scope, lease, "invalid_refresh_result");
        throw new SafeIntegrationCallbackError("credential_refresh_recovery_required");
      } finally {
        clearCandidateMaterial(returned);
        returned = undefined;
      }

      try { return await this.persistRefreshedCredentials(scope, refreshed, lease); }
      catch (error) {
        if (error instanceof CredentialVaultError && error.code === "credential_conflict") throw error;
        await this.markRefreshRecoveryRequired(scope, lease,
          error instanceof RefreshLeaseExpiredError ? "lease_expired_during_persistence" : "persistence_failed");
        throw new SafeIntegrationCallbackError("credential_refresh_recovery_required");
      }
    } finally {
      clearMaterial(context.material as Record<string, string>);
      if (refreshed) clearMaterial(refreshed);
    }
  }

  /** Re-encrypt an active credential under the current external key without exposing it to a caller. */
  async rotateEncryptionKey(scope: IntegrationScope): Promise<boolean> {
    const context = await this.decryptCurrent(scope);
    let key: CredentialKey | undefined;
    try {
      key = await this.keys.currentKey();
      if (key.id === context.keyId) return false;
      await this.writeCredentials(scope, context.material, ["authorized"], context.generation, key);
      key = undefined; // writeCredentials owns and zeroes this key material.
      return true;
    } catch (error) {
      if (error instanceof CredentialVaultError) throw error;
      throw new CredentialVaultError("key_unavailable");
    } finally {
      clearMaterial(context.material as Record<string, string>);
      key?.material.fill(0);
    }
  }

  /** Local revocation: remove the encrypted row and mark the connection revoked in one transaction. */
  revoke(scope: IntegrationScope): Promise<void> {
    return this.deactivate(scope, "revoked", ["pending_authorization", "authorized", "reauth_required", "revoked"]);
  }

  /** Remove unusable local tokens after refresh failure and require a fresh authorization grant. */
  requireReauthorization(scope: IntegrationScope): Promise<void> {
    return this.deactivate(scope, "reauth_required", ["authorized", "reauth_required"]);
  }

  async withCredentials<T>(scope: IntegrationScope, callback: (credentials: AdapterCredentials) => Promise<T>): Promise<T> {
    const context = await this.decryptCurrent(scope);
    try { return await callback(context.material); }
    catch (error) {
      if (error instanceof CredentialVaultError || error instanceof SafeIntegrationCallbackError) throw error;
      throw new CredentialVaultError("credential_unavailable");
    } finally { clearMaterial(context.material as Record<string, string>); }
  }

  private async recoverExpiredRefreshLease(scope: IntegrationScope): Promise<void> {
    if (!validScope(scope)) return;
    try {
      await this.db.transaction(async (tx) => {
        const { rows: connections } = await tx.query<ConnectionRow>(`SELECT status, credential_revision, credential_generation
          FROM meridian.integration_connections WHERE ${connectionScopeFilter} FOR UPDATE`, valuesForScope(scope));
        const connection = connections[0];
        if (!connection) return;
        const { rows: leases } = await tx.query<RefreshLeaseRow & { lease_active: boolean }>(`SELECT attempt_id, lease_owner_id,
            credential_generation, state, lease_expires_at, lease_expires_at > clock_timestamp() AS lease_active
          FROM meridian.integration_credential_refresh_leases WHERE ${connectionScopeFilter} FOR UPDATE`, valuesForScope(scope));
        const lease = leases[0];
        if (!lease) return;
        if (lease.state === "leased" && !lease.lease_active) {
          await tx.query(`UPDATE meridian.integration_credential_refresh_leases SET state = 'safe_failure',
            lease_owner_id = NULL, lease_expires_at = NULL, failure_code = 'lease_expired_before_provider_start', updated_at = now()
            WHERE ${connectionScopeFilter} AND attempt_id = $8`, [...valuesForScope(scope), lease.attempt_id]);
          return;
        }
        if (lease.state === "provider_started" && !lease.lease_active) {
          await this.markRefreshRecoveryRequiredInTransaction(tx, scope, lease.credential_generation,
            lease.attempt_id, "lease_expired_after_provider_start");
        }
      });
    } catch (error) {
      if (error instanceof CredentialVaultError) throw error;
      throw new CredentialVaultError("credential_unavailable");
    }
  }

  private async markRefreshRecoveryRequiredInTransaction(
    tx: Query,
    scope: IntegrationScope,
    expectedGeneration: number,
    attemptId: string,
    failureCode: string,
  ): Promise<boolean> {
    const { rows: connections } = await tx.query<ConnectionRow>(`SELECT status, credential_revision, credential_generation
      FROM meridian.integration_connections WHERE ${connectionScopeFilter} FOR UPDATE`, valuesForScope(scope));
    const connection = connections[0];
    const { rows: leases } = await tx.query<RefreshLeaseRow>(`SELECT attempt_id, lease_owner_id, credential_generation,
        state, lease_expires_at FROM meridian.integration_credential_refresh_leases
      WHERE ${connectionScopeFilter} FOR UPDATE`, valuesForScope(scope));
    const lease = leases[0];
    if (!connection || connection.status !== "authorized" || connection.credential_generation !== expectedGeneration
      || !lease || lease.attempt_id !== attemptId || lease.credential_generation !== expectedGeneration
      || lease.state !== "provider_started") return false;

    const nextGeneration = Math.min(expectedGeneration + 1, 2_147_483_647);
    await tx.query(`UPDATE meridian.integration_connections SET status = 'reauth_required', credential_revision = NULL,
      credential_generation = $8, updated_at = now() WHERE ${connectionScopeFilter}`,
    [...valuesForScope(scope), nextGeneration]);
    await tx.query(`DELETE FROM meridian.integration_credentials WHERE ${connectionScopeFilter}`, valuesForScope(scope));
    await tx.query(`UPDATE meridian.integration_credential_refresh_leases SET state = 'recovery_required',
      lease_owner_id = NULL, lease_expires_at = NULL, failure_code = $9, updated_at = now()
      WHERE ${connectionScopeFilter} AND attempt_id = $8`, [...valuesForScope(scope), attemptId, failureCode]);
    return true;
  }

  private async acquireRefreshLease(
    scope: IntegrationScope,
    generation: number,
    durationMs: number,
    capabilities: ProviderRefreshCapabilities,
  ): Promise<RefreshLease> {
    const attemptId = randomUUID(), ownerId = randomUUID();
    let outcome: { kind: "acquired"; lease: RefreshLease } | { kind: "error"; code: "connection_unavailable" | "credential_conflict" | "credential_refresh_in_progress" | "credential_refresh_recovery_required" };
    try {
      outcome = await this.db.transaction(async (tx) => {
        const { rows: connections } = await tx.query<ConnectionRow>(`SELECT status, credential_revision, credential_generation
          FROM meridian.integration_connections WHERE ${connectionScopeFilter} FOR UPDATE`, valuesForScope(scope));
        const connection = connections[0];
        if (!connection) return { kind: "error", code: "connection_unavailable" };
        const { rows: leases } = await tx.query<RefreshLeaseRow & { lease_active: boolean }>(`SELECT attempt_id, lease_owner_id,
            credential_generation, state, lease_expires_at, lease_expires_at > clock_timestamp() AS lease_active
          FROM meridian.integration_credential_refresh_leases WHERE ${connectionScopeFilter} FOR UPDATE`, valuesForScope(scope));
        const existing = leases[0];
        if (existing?.state === "recovery_required") {
          return { kind: "error", code: "credential_refresh_recovery_required" };
        }
        if (connection.status !== "authorized" || connection.credential_generation !== generation) {
          return { kind: "error", code: "credential_conflict" };
        }
        if (existing && ["leased", "provider_started"].includes(existing.state)) {
          if (existing.lease_active) return { kind: "error", code: "credential_refresh_in_progress" };
          if (existing.state === "provider_started") {
            await this.markRefreshRecoveryRequiredInTransaction(tx, scope, generation, existing.attempt_id,
              "lease_expired_after_provider_start");
            return { kind: "error", code: "credential_refresh_recovery_required" };
          }
          await tx.query(`UPDATE meridian.integration_credential_refresh_leases SET state = 'safe_failure',
            lease_owner_id = NULL, lease_expires_at = NULL, failure_code = 'lease_expired_before_provider_start', updated_at = now()
            WHERE ${connectionScopeFilter} AND attempt_id = $8`, [...valuesForScope(scope), existing.attempt_id]);
        }
        const lease: RefreshLease = { attemptId, ownerId, generation, durationMs };
        await tx.query(`INSERT INTO meridian.integration_credential_refresh_leases
          (workspace_id, store_id, sales_channel_id, target_id, provider_id, market, external_account_id,
           attempt_id, lease_owner_id, credential_generation, state, lease_expires_at, failure_code,
           provider_token_rotation, provider_idempotency, uncertain_outcome)
          VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 'leased',
            clock_timestamp() + ($11::integer * interval '1 millisecond'), NULL, $12, $13, $14)
          ON CONFLICT (workspace_id, store_id, sales_channel_id, target_id, provider_id, market, external_account_id)
          DO UPDATE SET attempt_id = EXCLUDED.attempt_id, lease_owner_id = EXCLUDED.lease_owner_id,
            credential_generation = EXCLUDED.credential_generation, state = 'leased',
            lease_expires_at = EXCLUDED.lease_expires_at, failure_code = NULL,
            provider_token_rotation = EXCLUDED.provider_token_rotation,
            provider_idempotency = EXCLUDED.provider_idempotency, uncertain_outcome = EXCLUDED.uncertain_outcome,
            updated_at = now()`,
        [...valuesForScope(scope), attemptId, ownerId, generation, durationMs,
          capabilities.tokenRotation, capabilities.idempotency, capabilities.uncertainOutcome]);
        return { kind: "acquired", lease };
      });
    } catch {
      throw new CredentialVaultError("credential_unavailable");
    }
    if (outcome.kind === "error") {
      if (outcome.code === "credential_refresh_in_progress" || outcome.code === "credential_refresh_recovery_required") {
        throw new SafeIntegrationCallbackError(outcome.code);
      }
      throw new CredentialVaultError(outcome.code);
    }
    return outcome.lease;
  }

  private async markRefreshProviderStarted(scope: IntegrationScope, lease: RefreshLease): Promise<void> {
    try {
      await this.db.transaction(async (tx) => {
        const { rows: connections } = await tx.query<ConnectionRow>(`SELECT status, credential_revision, credential_generation
          FROM meridian.integration_connections WHERE ${connectionScopeFilter} FOR UPDATE`, valuesForScope(scope));
        const connection = connections[0];
        const { rows: leases } = await tx.query<RefreshLeaseRow & { lease_active: boolean }>(`SELECT attempt_id, lease_owner_id,
            credential_generation, state, lease_expires_at, lease_expires_at > clock_timestamp() AS lease_active
          FROM meridian.integration_credential_refresh_leases WHERE ${connectionScopeFilter} FOR UPDATE`, valuesForScope(scope));
        const current = leases[0];
        if (!connection || connection.status !== "authorized" || connection.credential_generation !== lease.generation
          || !current || current.attempt_id !== lease.attemptId || current.lease_owner_id !== lease.ownerId
          || current.credential_generation !== lease.generation || current.state !== "leased" || !current.lease_active) {
          throw new CredentialVaultError("credential_conflict");
        }
        const { rows: started } = await tx.query(`UPDATE meridian.integration_credential_refresh_leases SET state = 'provider_started',
          lease_expires_at = clock_timestamp() + ($11::integer * interval '1 millisecond'), updated_at = now()
          WHERE ${connectionScopeFilter} AND attempt_id = $8 AND lease_owner_id = $9 AND credential_generation = $10
            AND state = 'leased' AND lease_expires_at > clock_timestamp()
          RETURNING attempt_id`, [...valuesForScope(scope), lease.attemptId, lease.ownerId, lease.generation, lease.durationMs]);
        if (!started.length) throw new CredentialVaultError("credential_conflict");
      });
    } catch (error) {
      if (error instanceof CredentialVaultError) throw error;
      throw new CredentialVaultError("credential_unavailable");
    }
  }

  private async markRefreshSafeFailure(scope: IntegrationScope, lease: RefreshLease, failureCode: string): Promise<void> {
    try {
      await this.db.transaction(async (tx) => {
        const { rows: connections } = await tx.query<ConnectionRow>(`SELECT status, credential_revision, credential_generation
          FROM meridian.integration_connections WHERE ${connectionScopeFilter} FOR UPDATE`, valuesForScope(scope));
        const connection = connections[0];
        const { rows: leases } = await tx.query<RefreshLeaseRow>(`SELECT attempt_id, lease_owner_id, credential_generation,
            state, lease_expires_at FROM meridian.integration_credential_refresh_leases
          WHERE ${connectionScopeFilter} FOR UPDATE`, valuesForScope(scope));
        const current = leases[0];
        if (!connection || connection.status !== "authorized" || connection.credential_generation !== lease.generation
          || !current || current.attempt_id !== lease.attemptId || current.lease_owner_id !== lease.ownerId
          || current.credential_generation !== lease.generation || current.state !== "provider_started") {
          throw new CredentialVaultError("credential_conflict");
        }
        const { rows: settled } = await tx.query(`UPDATE meridian.integration_credential_refresh_leases SET state = 'safe_failure',
          lease_owner_id = NULL, lease_expires_at = NULL, failure_code = $9, updated_at = now()
          WHERE ${connectionScopeFilter} AND attempt_id = $8 AND lease_owner_id = $10 AND credential_generation = $11
            AND state = 'provider_started' AND lease_expires_at > clock_timestamp()
          RETURNING attempt_id`, [...valuesForScope(scope), lease.attemptId, failureCode, lease.ownerId, lease.generation]);
        if (!settled.length) throw new CredentialVaultError("credential_conflict");
      });
    } catch (error) {
      if (error instanceof CredentialVaultError) throw error;
      throw new SafeIntegrationCallbackError("credential_refresh_recovery_required");
    }
  }

  private async markRefreshRecoveryRequired(scope: IntegrationScope, lease: RefreshLease, failureCode: string): Promise<void> {
    try {
      await this.db.transaction((tx) => this.markRefreshRecoveryRequiredInTransaction(
        tx, scope, lease.generation, lease.attemptId, failureCode,
      ));
    } catch {
      // provider_started remains a durable fence: reads and page commits fail closed until recovery can run.
    }
  }

  private async persistRefreshedCredentials(
    scope: IntegrationScope,
    credentials: Record<string, string>,
    lease: RefreshLease,
  ): Promise<number> {
    const key = await this.keys.currentKey();
    try {
      if (!keyIdPattern.test(key.id) || key.material.length !== 32) throw new CredentialVaultError("key_unavailable");
      const result = await this.db.transaction(async (tx) => {
        const { rows: connections } = await tx.query<ConnectionRow>(`SELECT status, credential_revision, credential_generation
          FROM meridian.integration_connections WHERE ${connectionScopeFilter} FOR UPDATE`, valuesForScope(scope));
        const connection = connections[0];
        const { rows: leases } = await tx.query<RefreshLeaseRow & { lease_active: boolean }>(`SELECT attempt_id, lease_owner_id,
            credential_generation, state, lease_expires_at, lease_expires_at > clock_timestamp() AS lease_active
          FROM meridian.integration_credential_refresh_leases WHERE ${connectionScopeFilter} FOR UPDATE`, valuesForScope(scope));
        const current = leases[0];
        if (!connection || connection.status !== "authorized" || connection.credential_generation !== lease.generation
          || !current || current.attempt_id !== lease.attemptId || current.lease_owner_id !== lease.ownerId
          || current.credential_generation !== lease.generation || current.state !== "provider_started") {
          return { kind: "stale" as const };
        }
        if (!current.lease_active || connection.credential_generation >= 2_147_483_647) {
          await this.markRefreshRecoveryRequiredInTransaction(tx, scope, lease.generation, lease.attemptId,
            !current.lease_active ? "lease_expired_after_provider_start" : "generation_exhausted");
          return { kind: "recovery" as const };
        }
        if (connection.credential_revision !== connection.credential_generation) {
          return { kind: "stale" as const };
        }
        const revision = connection.credential_generation + 1;
        const encrypted = encryptMaterial(scope, revision, key, credentials);
        await tx.query(`INSERT INTO meridian.integration_credentials
          (workspace_id, store_id, sales_channel_id, target_id, provider_id, market, external_account_id,
           revision, key_id, nonce, ciphertext, auth_tag)
          VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`, [
          ...valuesForScope(scope), revision, key.id, encrypted.nonce, encrypted.ciphertext, encrypted.authTag,
        ]);
        await tx.query(`UPDATE meridian.integration_connections SET credential_revision = $8,
          credential_generation = $8, updated_at = now() WHERE ${connectionScopeFilter}`,
        [...valuesForScope(scope), revision]);
        await tx.query(`DELETE FROM meridian.integration_credentials WHERE ${connectionScopeFilter} AND revision <> $8`,
          [...valuesForScope(scope), revision]);
        const { rows: succeeded } = await tx.query(`UPDATE meridian.integration_credential_refresh_leases SET state = 'succeeded',
          credential_generation = $9, lease_owner_id = NULL, lease_expires_at = NULL, failure_code = NULL, updated_at = now()
          WHERE ${connectionScopeFilter} AND attempt_id = $8 AND lease_owner_id = $10 AND credential_generation = $11
            AND state = 'provider_started' AND lease_expires_at > clock_timestamp()
          RETURNING attempt_id`, [...valuesForScope(scope), lease.attemptId, revision, lease.ownerId, lease.generation]);
        if (!succeeded.length) throw new RefreshLeaseExpiredError();
        return { kind: "succeeded" as const, revision };
      });
      if (result.kind === "recovery") throw new SafeIntegrationCallbackError("credential_refresh_recovery_required");
      if (result.kind === "stale") throw new CredentialVaultError("credential_conflict");
      return result.revision;
    } finally { key.material.fill(0); }
  }

  private async decryptCurrent(scope: IntegrationScope): Promise<CredentialContext> {
    if (!validScope(scope)) throw new CredentialVaultError("invalid_scope");
    await this.recoverExpiredRefreshLease(scope);
    let row: CredentialRow | undefined;
    try {
      const result = await this.db.query<CredentialRow>(`SELECT c.status, c.credential_revision, c.credential_generation, v.revision,
          v.key_id, v.nonce, v.ciphertext, v.auth_tag, f.state AS refresh_state
        FROM meridian.integration_connections c
        LEFT JOIN meridian.integration_credentials v
          ON v.workspace_id = c.workspace_id AND v.store_id = c.store_id AND v.sales_channel_id = c.sales_channel_id
          AND v.target_id = c.target_id AND v.provider_id = c.provider_id AND v.market = c.market
          AND v.external_account_id = c.external_account_id AND v.revision = c.credential_revision
        LEFT JOIN meridian.integration_credential_refresh_leases f
          ON f.workspace_id = c.workspace_id AND f.store_id = c.store_id AND f.sales_channel_id = c.sales_channel_id
          AND f.target_id = c.target_id AND f.provider_id = c.provider_id AND f.market = c.market
          AND f.external_account_id = c.external_account_id
        WHERE ${scopeColumns.map((column, index) => `c.${column} = $${index + 1}`).join(" AND ")}`,
      valuesForScope(scope));
      row = result.rows[0];
    } catch {
      throw new CredentialVaultError("credential_unavailable");
    }
    if (row?.refresh_state === "leased" || row?.refresh_state === "provider_started") {
      throw new SafeIntegrationCallbackError("credential_refresh_in_progress");
    }
    if (row?.refresh_state === "recovery_required") throw new SafeIntegrationCallbackError("credential_refresh_recovery_required");
    if (!row || row.status !== "authorized" || row.credential_revision === null || row.revision === null
      || !Number.isSafeInteger(row.credential_generation) || row.credential_generation < 1
      || !row.key_id || !row.nonce || !row.ciphertext || !row.auth_tag
      || row.revision !== row.credential_revision || row.revision !== row.credential_generation) {
      throw new CredentialVaultError("credential_unavailable");
    }

    let key: Buffer | null = null;
    try {
      key = await this.keys.keyById(row.key_id);
      if (!key) throw new CredentialVaultError("key_unavailable");
      const material = decryptMaterial(scope, row as DatabaseKeyRow, key);
      return { generation: row.credential_generation, keyId: row.key_id, material };
    } catch (error) {
      if (error instanceof CredentialVaultError) throw error;
      throw new CredentialVaultError("credential_unavailable");
    } finally { key?.fill(0); }
  }

  private async writeCredentials(
    scope: IntegrationScope,
    rawCredentials: IntegrationCredentialMaterial,
    allowedStatuses: readonly string[],
    expectedGeneration: number | undefined,
    suppliedKey?: CredentialKey,
  ): Promise<number> {
    if (!validScope(scope)) throw new CredentialVaultError("invalid_scope");
    if (allowedStatuses.includes("authorized")) await this.recoverExpiredRefreshLease(scope);
    if (expectedGeneration !== undefined
      && (!Number.isSafeInteger(expectedGeneration) || expectedGeneration < 0 || expectedGeneration > 2_147_483_647)) {
      throw new CredentialVaultError("credential_conflict");
    }
    const credentials = canonicalMaterial(rawCredentials);
    let key: CredentialKey | undefined = suppliedKey;
    try {
      key ??= await this.keys.currentKey();
      if (!keyIdPattern.test(key.id) || key.material.length !== 32) throw new CredentialVaultError("key_unavailable");
      return await this.db.transaction(async (tx) => {
        const { rows } = await tx.query<ConnectionRow>(`SELECT status, credential_revision, credential_generation
          FROM meridian.integration_connections WHERE ${connectionScopeFilter} FOR UPDATE`, valuesForScope(scope));
        const connection = rows[0];
        if (!connection) throw new CredentialVaultError("connection_unavailable");
        if (!allowedStatuses.includes(connection.status)) throw new CredentialVaultError("credential_conflict");
        const { rows: refreshLeases } = await tx.query<RefreshLeaseRow>(`SELECT attempt_id, lease_owner_id,
            credential_generation, state, lease_expires_at FROM meridian.integration_credential_refresh_leases
          WHERE ${connectionScopeFilter} FOR UPDATE`, valuesForScope(scope));
        if (connection.status === "authorized" && refreshLeases[0]
          && ["leased", "provider_started"].includes(refreshLeases[0].state)) {
          throw new SafeIntegrationCallbackError("credential_refresh_in_progress");
        }
        const currentGeneration = Number(connection.credential_generation);
        const currentRevision = connection.credential_revision;
        if (!Number.isSafeInteger(currentGeneration) || currentGeneration < 0 || currentGeneration > 2_147_483_647) {
          throw new CredentialVaultError("credential_unavailable");
        }
        if (expectedGeneration !== undefined && currentGeneration !== expectedGeneration) throw new CredentialVaultError("credential_conflict");
        if (connection.status === "authorized" && (currentRevision === null || currentRevision !== currentGeneration)) {
          throw new CredentialVaultError("credential_unavailable");
        }
        if (connection.status !== "authorized" && currentRevision !== null) throw new CredentialVaultError("credential_unavailable");
        if (currentGeneration >= 2_147_483_647) throw new CredentialVaultError("credential_conflict");

        const revision = currentGeneration + 1;
        const encrypted = encryptMaterial(scope, revision, key!, credentials);
        await tx.query(`INSERT INTO meridian.integration_credentials
          (workspace_id, store_id, sales_channel_id, target_id, provider_id, market, external_account_id,
           revision, key_id, nonce, ciphertext, auth_tag)
          VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`, [
          ...valuesForScope(scope), revision, key!.id, encrypted.nonce, encrypted.ciphertext, encrypted.authTag,
        ]);
        await tx.query(`UPDATE meridian.integration_connections SET status = 'authorized', credential_revision = $8,
          credential_generation = $8, updated_at = now() WHERE ${connectionScopeFilter}`, [...valuesForScope(scope), revision]);
        await tx.query(`DELETE FROM meridian.integration_credentials WHERE ${connectionScopeFilter} AND revision <> $8`,
          [...valuesForScope(scope), revision]);
        if (connection.status !== "authorized") {
          await tx.query(`UPDATE meridian.integration_credential_refresh_leases SET state = 'reauthorized',
            credential_generation = $8, lease_owner_id = NULL, lease_expires_at = NULL, failure_code = NULL, updated_at = now()
            WHERE ${connectionScopeFilter}`, [...valuesForScope(scope), revision]);
        }
        return revision;
      });
    } catch (error) {
      if (error instanceof CredentialVaultError) throw error;
      throw new CredentialVaultError("credential_conflict");
    } finally {
      key?.material.fill(0);
      clearMaterial(credentials);
    }
  }

  private async deactivate(
    scope: IntegrationScope,
    status: "revoked" | "reauth_required",
    allowedStatuses: readonly string[],
  ): Promise<void> {
    if (!validScope(scope)) throw new CredentialVaultError("invalid_scope");
    try {
      await this.db.transaction(async (tx) => {
        const { rows } = await tx.query<ConnectionRow>(`SELECT status, credential_revision, credential_generation
          FROM meridian.integration_connections WHERE ${connectionScopeFilter} FOR UPDATE`, valuesForScope(scope));
        const connection = rows[0];
        if (!connection) throw new CredentialVaultError("connection_unavailable");
        if (!allowedStatuses.includes(connection.status)) throw new CredentialVaultError("credential_conflict");
        const currentGeneration = Number(connection.credential_generation);
        if (!Number.isSafeInteger(currentGeneration) || currentGeneration < 0 || currentGeneration > 2_147_483_647) {
          throw new CredentialVaultError("credential_unavailable");
        }
        const nextGeneration = currentGeneration + 1;
        if (nextGeneration > 2_147_483_647) throw new CredentialVaultError("credential_conflict");
        await tx.query(`UPDATE meridian.integration_connections SET status = $8, credential_revision = NULL,
          credential_generation = $9, updated_at = now() WHERE ${connectionScopeFilter}`,
        [...valuesForScope(scope), status, nextGeneration]);
        await tx.query(`DELETE FROM meridian.integration_credentials WHERE ${connectionScopeFilter}`, valuesForScope(scope));
        await tx.query(`UPDATE meridian.integration_credential_refresh_leases SET state = 'cancelled',
          credential_generation = $8, lease_owner_id = NULL, lease_expires_at = NULL, failure_code = $9, updated_at = now()
          WHERE ${connectionScopeFilter} AND state IN ('leased', 'provider_started')`,
        [...valuesForScope(scope), nextGeneration, status]);
      });
    } catch (error) {
      if (error instanceof CredentialVaultError) throw error;
      throw new CredentialVaultError("credential_conflict");
    }
  }
}

/** User-facing credential operations require the authenticated session's workspace, never caller-supplied identity. */
export class WorkspaceIntegrationCredentialService {
  constructor(private readonly vault: PostgresIntegrationCredentialVault) {}

  private assertWorkspace(identity: SessionIdentity, scope: IntegrationScope) {
    if (!identity || !identity.workspace || !validScope(scope) || identity.workspace.id !== scope.workspaceId) {
      throw new CredentialVaultError("workspace_scope_mismatch");
    }
  }

  authorizationGeneration(identity: SessionIdentity, scope: IntegrationScope): Promise<number> {
    this.assertWorkspace(identity, scope);
    return this.vault.forSession(identity).authorizationGeneration(scope);
  }

  authorize(
    identity: SessionIdentity,
    scope: IntegrationScope,
    credentials: IntegrationCredentialMaterial,
    expectedGeneration: number,
  ): Promise<number> {
    this.assertWorkspace(identity, scope);
    return this.vault.forSession(identity).authorize(scope, credentials, expectedGeneration);
  }

  rotateCredentials(
    identity: SessionIdentity,
    scope: IntegrationScope,
    credentials: IntegrationCredentialMaterial,
    expectedGeneration: number,
  ): Promise<number> {
    this.assertWorkspace(identity, scope);
    return this.vault.forSession(identity).rotateCredentials(scope, credentials, expectedGeneration);
  }

  refreshCredentials(
    identity: SessionIdentity,
    scope: IntegrationScope,
    capabilities: ProviderRefreshCapabilities,
    refresh: (credentials: AdapterCredentials, attempt: CredentialRefreshAttempt) => Promise<IntegrationCredentialMaterial>,
    leaseDurationMs = 60_000,
  ): Promise<number> {
    this.assertWorkspace(identity, scope);
    return this.vault.forSession(identity).refreshCredentials(scope, capabilities, refresh, leaseDurationMs);
  }

  rotateEncryptionKey(identity: SessionIdentity, scope: IntegrationScope): Promise<boolean> {
    this.assertWorkspace(identity, scope);
    return this.vault.forSession(identity).rotateEncryptionKey(scope);
  }

  requireReauthorization(identity: SessionIdentity, scope: IntegrationScope): Promise<void> {
    this.assertWorkspace(identity, scope);
    return this.vault.forSession(identity).requireReauthorization(scope);
  }

  revoke(identity: SessionIdentity, scope: IntegrationScope): Promise<void> {
    this.assertWorkspace(identity, scope);
    return this.vault.forSession(identity).revoke(scope);
  }
}
