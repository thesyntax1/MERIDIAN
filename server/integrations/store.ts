import { randomUUID } from "node:crypto";
import type {
  IntegrationConnectionRecord, IntegrationSyncStore, NewIntegrationConnection, SyncCheckpoint, SyncPageCommit,
  SyncPageCommitResult, SyncRetryUpdate, SyncRunStart, SyncRunSummary,
} from "../../lib/integrations/contracts";
import { authenticationMethods, IntegrationSyncFenceError } from "../../lib/integrations/contracts";
import {
  integrationRecordKey, integrationResources, isUniversalInstant, recordKindsByResource, validateUniversalRecord,
  type IntegrationResource, type IntegrationScope, type UniversalRecord,
} from "../../lib/integrations/model";
import type { Database } from "../database";
import type { SessionIdentity } from "../auth";
import { integrationDatabaseForSession } from "./workspace-database";

type DbRow = Record<string, unknown>;
type ConnectionRow = DbRow & {
  id: string;
  workspace_id: string;
  store_id: string;
  sales_channel_id: string;
  target_id: string;
  provider_id: string;
  market: string;
  external_account_id: string;
  status: IntegrationConnectionRecord["status"];
  authentication_method: IntegrationConnectionRecord["authentication"];
  api_version: string | null;
  granted_scopes: unknown;
  created_at: Date | string;
  updated_at: Date | string;
  last_successful_sync_at: Date | string | null;
};
type ExistingRecordRow = DbRow & {
  id: string;
  workspace_id: string;
  store_id: string;
  sales_channel_id: string;
  target_id: string;
  provider_id: string;
  market: string;
  external_account_id: string;
  resource: IntegrationResource;
  kind: UniversalRecord["kind"];
  external_id: string;
  idempotency_key: string;
  content_sha256: string;
  record_revision: number;
};
type RunRow = DbRow & {
  status: "running" | SyncRunSummary["status"];
  started_at: Date | string;
  finished_at: Date | string | null;
  pages_read: number;
  source_records: number;
  normalized_records: number;
  inserted_records: number;
  unchanged_records: number;
  updated_records: number;
  warning_count: number;
  failure_code: string | null;
  retry_count: number;
  last_retry_code: string | null;
  retry_scheduled_at: Date | string | null;
  retry_delay_ms: number | null;
};

const scopeColumns = ["workspace_id", "store_id", "sales_channel_id", "target_id", "provider_id", "market", "external_account_id"] as const;
const scopeKeys = ["workspaceId", "storeId", "salesChannelId", "targetId", "providerId", "market", "externalAccountId"] as const;
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const digestPattern = /^[a-f0-9]{64}$/;
const retryCodes = ["rate_limited", "temporary_failure", "provider_unavailable"] as const;
const runStatusValues = ["completed", "blocked", "failed", "cancelled"] as const;
const runScopeFilter = `workspace_id = $1 AND run_id = $2 AND store_id = $3 AND sales_channel_id = $4
  AND target_id = $5 AND provider_id = $6 AND market = $7 AND external_account_id = $8 AND resource = $9`;
const qualifiedRunScopeFilter = `r.workspace_id = $1 AND r.run_id = $2 AND r.store_id = $3 AND r.sales_channel_id = $4
  AND r.target_id = $5 AND r.provider_id = $6 AND r.market = $7 AND r.external_account_id = $8 AND r.resource = $9`;
const connectionScopeFilter = `workspace_id = $1 AND store_id = $2 AND sales_channel_id = $3 AND target_id = $4
  AND provider_id = $5 AND market = $6 AND external_account_id = $7`;

export class IntegrationStoreConflictError extends Error {
  constructor(message = "Integration persistence conflict") { super(message); this.name = "IntegrationStoreConflictError"; }
}
class PageConflict extends Error {}

const safeText = (value: unknown, max: number): value is string => typeof value === "string"
  && value.length > 0 && value.length <= max && !/[\u0000-\u001f\u007f]/.test(value);
const isPlainObject = (value: unknown): value is Record<string, unknown> => {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
};
function hasExactKeys(value: unknown, expected: readonly string[]) {
  return isPlainObject(value) && Object.keys(value).length === expected.length && expected.every((key) => Object.hasOwn(value, key));
}
function validScope(value: unknown): value is IntegrationScope {
  if (!hasExactKeys(value, scopeKeys)) return false;
  const scope = value as IntegrationScope;
  return uuidPattern.test(scope.workspaceId) && scope.workspaceId === scope.workspaceId.toLowerCase()
    && safeText(scope.storeId, 128) && safeText(scope.salesChannelId, 160) && safeText(scope.targetId, 160)
    && safeText(scope.providerId, 160) && safeText(scope.market, 80) && safeText(scope.externalAccountId, 256);
}
function assertScope(scope: IntegrationScope) {
  if (!validScope(scope)) throw new Error("Invalid integration scope");
}
function valuesForScope(scope: IntegrationScope) {
  return [scope.workspaceId, scope.storeId, scope.salesChannelId, scope.targetId, scope.providerId, scope.market, scope.externalAccountId];
}
function predicateForScope(startAt = 1, alias = "") {
  const qualifier = alias ? `${alias}.` : "";
  return scopeColumns.map((column, index) => `${qualifier}${column} = $${startAt + index}`).join(" AND ");
}
function timestamp(value: unknown): string | null {
  if (value instanceof Date) return Number.isFinite(value.valueOf()) ? value.toISOString() : null;
  if (typeof value !== "string" || !Number.isFinite(Date.parse(value))) return null;
  return new Date(value).toISOString();
}
function validInstant(value: unknown): value is string { return isUniversalInstant(value); }
function validRunId(value: unknown): value is string { return safeText(value, 128); }
function validResource(value: unknown): value is IntegrationResource {
  return typeof value === "string" && (integrationResources as readonly string[]).includes(value);
}
function validApiVersion(value: unknown): value is string | null { return value === null || safeText(value, 80); }
function readScopes(value: unknown): string[] {
  let decoded = value;
  if (typeof decoded === "string") {
    try { decoded = JSON.parse(decoded) as unknown; } catch { throw new Error("Invalid integration connection metadata"); }
  }
  if (!Array.isArray(decoded) || decoded.length > 100 || !decoded.every((entry) => safeText(entry, 128))) {
    throw new Error("Invalid integration connection metadata");
  }
  return [...decoded];
}
function mapConnection(row: ConnectionRow): IntegrationConnectionRecord {
  const createdAt = timestamp(row.created_at), updatedAt = timestamp(row.updated_at);
  const lastSuccessfulSyncAt = row.last_successful_sync_at === null ? null : timestamp(row.last_successful_sync_at);
  if (!createdAt || !updatedAt || (row.last_successful_sync_at !== null && !lastSuccessfulSyncAt)) {
    throw new Error("Invalid integration connection timestamps");
  }
  return {
    id: row.id,
    scope: {
      workspaceId: row.workspace_id, storeId: row.store_id, salesChannelId: row.sales_channel_id,
      targetId: row.target_id, providerId: row.provider_id, market: row.market, externalAccountId: row.external_account_id,
    },
    status: row.status,
    authentication: row.authentication_method,
    apiVersion: row.api_version,
    grantedScopes: readScopes(row.granted_scopes),
    createdAt,
    updatedAt,
    lastSuccessfulSyncAt,
  };
}
function canonicalScopeList(input: unknown): string[] {
  if (!Array.isArray(input) || input.length > 100 || !input.every((entry) => safeText(entry, 128))) {
    throw new Error("Invalid integration authorization metadata");
  }
  return [...new Set(input as string[])].sort();
}
function sameStringList(a: readonly string[], b: readonly string[]) {
  return a.length === b.length && a.every((value, index) => value === b[index]);
}
function canonicalInput(input: NewIntegrationConnection) {
  if (!hasExactKeys(input, ["scope", "authentication", "apiVersion", "grantedScopes"]) || !validScope(input.scope)
    || !(authenticationMethods as readonly unknown[]).includes(input.authentication) || !validApiVersion(input.apiVersion)) {
    throw new Error("Invalid pending integration connection");
  }
  return {
    scope: input.scope,
    authentication: input.authentication,
    apiVersion: input.apiVersion,
    grantedScopes: canonicalScopeList(input.grantedScopes),
  } satisfies NewIntegrationConnection;
}
function runIdentityValues(scope: IntegrationScope, runId: string, resource: IntegrationResource) {
  return [scope.workspaceId, runId, scope.storeId, scope.salesChannelId, scope.targetId, scope.providerId, scope.market, scope.externalAccountId, resource];
}
function matchesStartedRun(row: DbRow, run: SyncRunStart) {
  return row.status === "running" && row.store_id === run.scope.storeId && row.sales_channel_id === run.scope.salesChannelId
    && row.target_id === run.scope.targetId && row.provider_id === run.scope.providerId && row.market === run.scope.market
    && row.external_account_id === run.scope.externalAccountId && row.resource === run.resource
    && timestamp(row.started_at) === new Date(run.startedAt).toISOString();
}
function validSummary(summary: SyncRunSummary) {
  const keys = [
    "runId", "scope", "resource", "status", "startedAt", "finishedAt", "pagesRead", "sourceRecords", "normalizedRecords",
    "inserted", "unchanged", "updated", "warningCount", "failureCode",
  ];
  const counts = [summary.pagesRead, summary.sourceRecords, summary.normalizedRecords, summary.inserted, summary.unchanged, summary.updated, summary.warningCount];
  return hasExactKeys(summary, keys) && validRunId(summary.runId) && validScope(summary.scope) && validResource(summary.resource)
    && (runStatusValues as readonly unknown[]).includes(summary.status) && validInstant(summary.startedAt) && validInstant(summary.finishedAt)
    && Date.parse(summary.finishedAt) >= Date.parse(summary.startedAt)
    && counts.every((value) => Number.isSafeInteger(value) && value >= 0 && value <= 2_147_483_647)
    && (summary.failureCode === null || (typeof summary.failureCode === "string" && /^[a-z0-9_]{1,80}$/.test(summary.failureCode)));
}
function summaryMatchesRun(row: RunRow, summary: SyncRunSummary) {
  return row.status === summary.status && timestamp(row.started_at) === new Date(summary.startedAt).toISOString()
    && timestamp(row.finished_at) === new Date(summary.finishedAt).toISOString()
    && row.pages_read === summary.pagesRead && row.source_records === summary.sourceRecords
    && row.normalized_records === summary.normalizedRecords && row.inserted_records === summary.inserted
    && row.unchanged_records === summary.unchanged && row.updated_records === summary.updated
    && row.warning_count === summary.warningCount && row.failure_code === summary.failureCode;
}
function valuePlaceholders(rowCount: number, columnCount: number, casts: Readonly<Record<number, string>> = {}) {
  let parameter = 0;
  return Array.from({ length: rowCount }, () => `(${Array.from({ length: columnCount }, (_, column) => {
    parameter++;
    return `$${parameter}${casts[column] ? `::${casts[column]}` : ""}`;
  }).join(",")})`).join(",");
}
function isUniqueViolation(error: unknown) {
  return !!error && typeof error === "object" && "code" in error && (error as { code?: unknown }).code === "23505";
}

function validatePageCommit(page: SyncPageCommit) {
  const keys = [
    "runId", "scope", "resource", "expectedCursor", "expectedRevision", "nextCursor", "nextWatermark", "records",
  ];
  if (!hasExactKeys(page, keys) || !validRunId(page.runId) || !validScope(page.scope) || !validResource(page.resource)
    || !(page.expectedCursor === null || safeText(page.expectedCursor, 4096))
    || !Number.isSafeInteger(page.expectedRevision) || page.expectedRevision < 0 || page.expectedRevision >= 2_147_483_647
    || !(page.nextCursor === null || safeText(page.nextCursor, 4096))
    || !(page.nextWatermark === null || safeText(page.nextWatermark, 256))
    || !Array.isArray(page.records) || page.records.length > 10_000) throw new Error("Invalid integration page commit");

  const keysSeen = new Set<string>();
  for (const committed of page.records) {
    if (!hasExactKeys(committed, ["idempotencyKey", "contentSha256", "record"])
      || !safeText(committed.idempotencyKey, 2048) || !digestPattern.test(committed.contentSha256)
      || !committed.record || typeof committed.record !== "object"
      || !recordKindsByResource[page.resource].includes(committed.record.kind)
      || validateUniversalRecord(committed.record, page.scope) !== null
      || committed.record.externalId.length > 512
      || committed.idempotencyKey !== integrationRecordKey(committed.record)) throw new Error("Invalid normalized integration record");
    if (keysSeen.has(committed.idempotencyKey)) return false;
    keysSeen.add(committed.idempotencyKey);
  }
  return true;
}

const recordColumns = `id, workspace_id, store_id, sales_channel_id, target_id, provider_id, market, external_account_id,
  resource, kind, external_id, idempotency_key, content_sha256, record, record_revision, first_run_id, last_run_id`;
const historyColumns = `workspace_id, record_id, record_revision, run_id, store_id, sales_channel_id, target_id, provider_id, market,
  external_account_id, resource, change_kind, content_sha256, record, observed_at`;

/** PostgreSQL-backed tenant-scoped integration metadata, run history, checkpoints and normalized records. */
export class PostgresIntegrationSyncStore implements IntegrationSyncStore {
  constructor(private readonly db: Database) {}

  /** Construct only after `authorized` / `readSession` supplied the workspace identity. */
  static forSession(db: Database, identity: SessionIdentity): PostgresIntegrationSyncStore {
    return new PostgresIntegrationSyncStore(integrationDatabaseForSession(db, identity));
  }

  async registerPendingConnection(rawInput: NewIntegrationConnection): Promise<IntegrationConnectionRecord> {
    const input = canonicalInput(rawInput), scopeValues = valuesForScope(input.scope), id = randomUUID();
    return this.db.transaction(async (tx) => {
      const { rows: inserted } = await tx.query<ConnectionRow>(`INSERT INTO meridian.integration_connections
        (id, workspace_id, store_id, sales_channel_id, target_id, provider_id, market, external_account_id,
         authentication_method, api_version, granted_scopes)
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11::jsonb)
        ON CONFLICT (workspace_id, store_id, sales_channel_id, target_id, provider_id, market, external_account_id) DO NOTHING
        RETURNING *`, [id, ...scopeValues, input.authentication, input.apiVersion, JSON.stringify(input.grantedScopes)]);
      if (inserted[0]) return mapConnection(inserted[0]);

      const { rows } = await tx.query<ConnectionRow>(`SELECT * FROM meridian.integration_connections
        WHERE ${connectionScopeFilter} FOR KEY SHARE`, scopeValues);
      const existing = rows[0];
      if (!existing) throw new Error("Integration connection registration did not persist");
      const mapped = mapConnection(existing);
      if (mapped.authentication !== input.authentication || mapped.apiVersion !== input.apiVersion
        || !sameStringList(mapped.grantedScopes, input.grantedScopes)) {
        throw new IntegrationStoreConflictError("Integration connection metadata already exists with different values");
      }
      return mapped;
    });
  }

  async getConnection(scope: IntegrationScope): Promise<IntegrationConnectionRecord | null> {
    assertScope(scope);
    const { rows } = await this.db.query<ConnectionRow>(`SELECT * FROM meridian.integration_connections
      WHERE ${connectionScopeFilter}`, valuesForScope(scope));
    return rows[0] ? mapConnection(rows[0]) : null;
  }

  async getCheckpoint(scope: IntegrationScope, resource: IntegrationResource): Promise<SyncCheckpoint | null> {
    assertScope(scope);
    if (!validResource(resource)) throw new Error("Invalid integration resource");
    const { rows } = await this.db.query<DbRow & { cursor: string | null; watermark: string | null; revision: number }>(`SELECT cursor, watermark, revision
      FROM meridian.integration_checkpoints WHERE ${predicateForScope()} AND resource = $8`, [...valuesForScope(scope), resource]);
    return rows[0] ? { cursor: rows[0].cursor, watermark: rows[0].watermark, revision: rows[0].revision } : null;
  }

  async startRun(run: SyncRunStart): Promise<void> {
    if (!hasExactKeys(run, ["runId", "scope", "resource", "startedAt"]) || !validRunId(run.runId)
      || !validScope(run.scope) || !validResource(run.resource) || !validInstant(run.startedAt)) {
      throw new Error("Invalid integration run");
    }
    await this.db.transaction(async (tx) => {
      const scopeValues = valuesForScope(run.scope);
      const { rows: connections } = await tx.query<DbRow & { status: string; credential_generation: number; refresh_state: string | null }>(`SELECT c.status, c.credential_generation,
          f.state AS refresh_state FROM meridian.integration_connections c
        LEFT JOIN meridian.integration_credential_refresh_leases f
          ON f.workspace_id = c.workspace_id AND f.store_id = c.store_id AND f.sales_channel_id = c.sales_channel_id
          AND f.target_id = c.target_id AND f.provider_id = c.provider_id AND f.market = c.market
          AND f.external_account_id = c.external_account_id
        WHERE ${scopeColumns.map((column, index) => `c.${column} = $${index + 1}`).join(" AND ")} FOR SHARE OF c`, scopeValues);
      const connection = connections[0];
      if (!connection || connection.status !== "authorized" || !Number.isSafeInteger(connection.credential_generation)
        || ["leased", "provider_started", "recovery_required"].includes(connection.refresh_state ?? "")) {
        throw new IntegrationSyncFenceError();
      }

      const identity = runIdentityValues(run.scope, run.runId, run.resource);
      const { rows: existing } = await tx.query<DbRow & { status: string; started_at: Date | string; credential_generation: number }>(`SELECT status, started_at, credential_generation
        FROM meridian.integration_sync_runs WHERE ${runScopeFilter} FOR UPDATE`, identity);
      if (existing[0]) {
        if (!matchesStartedRun(existing[0], run)) throw new IntegrationStoreConflictError("Integration run ID has already been used");
        if (existing[0].credential_generation !== connection.credential_generation) throw new IntegrationSyncFenceError();
        return;
      }

      await tx.query(`INSERT INTO meridian.integration_checkpoints
        (workspace_id, store_id, sales_channel_id, target_id, provider_id, market, external_account_id, resource)
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
        ON CONFLICT (workspace_id, store_id, sales_channel_id, target_id, provider_id, market, external_account_id, resource) DO NOTHING`,
      [...scopeValues, run.resource]);
      const runValues = [...identity, run.startedAt, connection.credential_generation];
      const { rows: inserted } = await tx.query(`INSERT INTO meridian.integration_sync_runs
        (workspace_id, run_id, store_id, sales_channel_id, target_id, provider_id, market, external_account_id,
         resource, status, started_at, credential_generation)
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'running', $10, $11)
        ON CONFLICT (workspace_id, run_id) DO NOTHING RETURNING run_id`, runValues);
      if (inserted.length) return;
      const { rows: raced } = await tx.query<DbRow & { status: string; started_at: Date | string; credential_generation: number }>(`SELECT status, started_at, credential_generation
        FROM meridian.integration_sync_runs WHERE ${runScopeFilter} FOR UPDATE`, identity);
      if (!raced[0] || !matchesStartedRun(raced[0], run)) throw new IntegrationStoreConflictError("Integration run ID has already been used");
      if (raced[0].credential_generation !== connection.credential_generation) throw new IntegrationSyncFenceError();
    });
  }

  async assertRunCurrent(run: SyncRunStart): Promise<void> {
    if (!hasExactKeys(run, ["runId", "scope", "resource", "startedAt"]) || !validRunId(run.runId)
      || !validScope(run.scope) || !validResource(run.resource) || !validInstant(run.startedAt)) {
      throw new IntegrationSyncFenceError();
    }
    const values = runIdentityValues(run.scope, run.runId, run.resource);
    const { rows } = await this.db.query<DbRow & {
      status: string; run_status: string; run_started_at: Date | string; run_generation: number;
      connection_generation: number; refresh_state: string | null;
    }>(`SELECT c.status, c.credential_generation AS connection_generation, r.status AS run_status,
        r.started_at AS run_started_at, r.credential_generation AS run_generation, f.state AS refresh_state
      FROM meridian.integration_sync_runs r
      JOIN meridian.integration_connections c
        ON c.workspace_id = r.workspace_id AND c.store_id = r.store_id AND c.sales_channel_id = r.sales_channel_id
        AND c.target_id = r.target_id AND c.provider_id = r.provider_id AND c.market = r.market
        AND c.external_account_id = r.external_account_id
      LEFT JOIN meridian.integration_credential_refresh_leases f
        ON f.workspace_id = c.workspace_id AND f.store_id = c.store_id AND f.sales_channel_id = c.sales_channel_id
        AND f.target_id = c.target_id AND f.provider_id = c.provider_id AND f.market = c.market
        AND f.external_account_id = c.external_account_id
      WHERE ${qualifiedRunScopeFilter}`, values);
    const row = rows[0];
    if (!row || row.status !== "authorized" || row.run_status !== "running"
      || timestamp(row.run_started_at) !== new Date(run.startedAt).toISOString()
      || row.run_generation !== row.connection_generation
      || ["leased", "provider_started", "recovery_required"].includes(row.refresh_state ?? "")) {
      throw new IntegrationSyncFenceError();
    }
  }

  async recordRetry(retry: SyncRetryUpdate): Promise<void> {
    if (!hasExactKeys(retry, ["runId", "scope", "resource", "retryCount", "code", "retryScheduledAt", "retryDelayMs"])
      || !validRunId(retry.runId) || !validScope(retry.scope) || !validResource(retry.resource)
      || !Number.isSafeInteger(retry.retryCount) || retry.retryCount < 1 || retry.retryCount > 2_147_483_647
      || !(retryCodes as readonly unknown[]).includes(retry.code) || !validInstant(retry.retryScheduledAt)
      || !Number.isSafeInteger(retry.retryDelayMs) || retry.retryDelayMs < 0 || retry.retryDelayMs > 2_147_483_647) {
      throw new Error("Invalid integration retry state");
    }
    await this.db.transaction(async (tx) => {
      const values = runIdentityValues(retry.scope, retry.runId, retry.resource);
      const { rows } = await tx.query<RunRow>(`SELECT status, retry_count, last_retry_code, retry_scheduled_at, retry_delay_ms
        FROM meridian.integration_sync_runs WHERE ${runScopeFilter} FOR UPDATE`, values);
      const run = rows[0];
      if (!run || run.status !== "running") throw new Error("Integration run is not active in this scope");
      if (retry.retryCount === run.retry_count) {
        if (run.last_retry_code === retry.code && timestamp(run.retry_scheduled_at) === new Date(retry.retryScheduledAt).toISOString()
          && run.retry_delay_ms === retry.retryDelayMs) return;
        throw new IntegrationStoreConflictError("Integration retry count was already recorded differently");
      }
      if (retry.retryCount !== run.retry_count + 1) throw new IntegrationStoreConflictError("Integration retry count is out of sequence");
      await tx.query(`UPDATE meridian.integration_sync_runs SET retry_count = $10, last_retry_code = $11,
        last_retry_at = now(), retry_scheduled_at = $12, retry_delay_ms = $13, updated_at = now()
        WHERE ${runScopeFilter} AND status = 'running'`, [...values, retry.retryCount, retry.code, retry.retryScheduledAt, retry.retryDelayMs]);
    });
  }

  async commitPage(page: SyncPageCommit): Promise<SyncPageCommitResult> {
    if (!validatePageCommit(page)) return { inserted: 0, unchanged: 0, updated: 0, conflicts: 1 };
    const conflict = (): SyncPageCommitResult => ({ inserted: 0, unchanged: 0, updated: 0, conflicts: 1 });
    try {
      return await this.db.transaction(async (tx) => {
        const scopeValues = valuesForScope(page.scope);
        const { rows: connections } = await tx.query<DbRow & {
          status: string; credential_generation: number; refresh_state: string | null;
        }>(`SELECT c.status, c.credential_generation, f.state AS refresh_state
          FROM meridian.integration_connections c
          LEFT JOIN meridian.integration_credential_refresh_leases f
            ON f.workspace_id = c.workspace_id AND f.store_id = c.store_id AND f.sales_channel_id = c.sales_channel_id
            AND f.target_id = c.target_id AND f.provider_id = c.provider_id AND f.market = c.market
            AND f.external_account_id = c.external_account_id
          WHERE ${scopeColumns.map((column, index) => `c.${column} = $${index + 1}`).join(" AND ")} FOR SHARE OF c`, scopeValues);
        const connection = connections[0];
        if (!connection || connection.status !== "authorized" || !Number.isSafeInteger(connection.credential_generation)
          || ["leased", "provider_started", "recovery_required"].includes(connection.refresh_state ?? "")) {
          throw new IntegrationSyncFenceError();
        }

        const runValues = runIdentityValues(page.scope, page.runId, page.resource);
        const { rows: runs } = await tx.query<DbRow & { credential_generation: number }>(`SELECT credential_generation
          FROM meridian.integration_sync_runs WHERE ${runScopeFilter} AND status = 'running' FOR UPDATE`, runValues);
        if (!runs.length) throw new Error("Integration run is not active in this scope");
        if (runs[0].credential_generation !== connection.credential_generation) throw new IntegrationSyncFenceError();

        const { rows: checkpoint } = await tx.query(`UPDATE meridian.integration_checkpoints SET cursor = $11, watermark = $12,
          revision = revision + 1, updated_at = now()
          WHERE ${predicateForScope()} AND resource = $8 AND revision = $9 AND cursor IS NOT DISTINCT FROM $10
          RETURNING revision`, [...scopeValues, page.resource, page.expectedRevision, page.expectedCursor, page.nextCursor, page.nextWatermark]);
        if (!checkpoint.length) throw new PageConflict();

        let insertedCount = 0, unchangedCount = 0, updatedCount = 0;
        const batchSize = 250;
        for (let offset = 0; offset < page.records.length; offset += batchSize) {
          const batch = page.records.slice(offset, offset + batchSize);
          const batchHistory: {
            id: string; revision: number; change: "inserted" | "updated"; hash: string; record: UniversalRecord; observedAt: string;
          }[] = [];
          const keys = batch.map(({ idempotencyKey }) => idempotencyKey);
          const { rows: existingRows } = await tx.query<ExistingRecordRow>(`SELECT id, workspace_id, store_id, sales_channel_id, target_id,
            provider_id, market, external_account_id, resource, kind, external_id, idempotency_key, content_sha256, record_revision
            FROM meridian.integration_records WHERE ${predicateForScope()} AND resource = $8
              AND idempotency_key = ANY($9::text[]) FOR UPDATE`, [...scopeValues, page.resource, keys]);
          const existing = new Map(existingRows.map((row) => [row.idempotency_key, row]));
          const newRows: { id: string; item: SyncPageCommit["records"][number] }[] = [];
          const updates: { id: string; revision: number; item: SyncPageCommit["records"][number] }[] = [];
          const unchanged: string[] = [];

          for (const item of batch) {
            const current = existing.get(item.idempotencyKey);
            if (!current) {
              newRows.push({ id: randomUUID(), item });
              continue;
            }
            const record = item.record;
            if (current.workspace_id !== page.scope.workspaceId || current.store_id !== page.scope.storeId
              || current.sales_channel_id !== page.scope.salesChannelId || current.target_id !== page.scope.targetId
              || current.provider_id !== page.scope.providerId || current.market !== page.scope.market
              || current.external_account_id !== page.scope.externalAccountId || current.resource !== page.resource
              || current.kind !== record.kind || current.external_id !== record.externalId) throw new PageConflict();
            if (current.content_sha256 === item.contentSha256) unchanged.push(current.id);
            else updates.push({ id: current.id, revision: current.record_revision + 1, item });
          }

          if (newRows.length) {
            const values = newRows.flatMap(({ id, item }) => [
              id, ...scopeValues, page.resource, item.record.kind, item.record.externalId, item.idempotencyKey, item.contentSha256,
              JSON.stringify(item.record), 1, page.runId, page.runId,
            ]);
            await tx.query(`INSERT INTO meridian.integration_records (${recordColumns}) VALUES ${valuePlaceholders(newRows.length, 17, { 13: "jsonb" })}`, values);
            for (const { id, item } of newRows) batchHistory.push({
              id, revision: 1, change: "inserted", hash: item.contentSha256, record: item.record,
              observedAt: item.record.evidence.observedAt,
            });
            insertedCount += newRows.length;
          }

          if (updates.length) {
            const updateValues = updates.flatMap(({ id, revision, item }) => [
              id, revision, item.contentSha256, JSON.stringify(item.record), page.runId,
            ]);
            const scopeStart = updateValues.length + 1;
            const { rows: changed } = await tx.query(`UPDATE meridian.integration_records AS current SET
              record_revision = incoming.record_revision, content_sha256 = incoming.content_sha256, record = incoming.record,
              last_seen_at = now(), updated_at = now(), last_run_id = incoming.run_id
              FROM (VALUES ${valuePlaceholders(updates.length, 5, { 0: "uuid", 1: "integer", 2: "text", 3: "jsonb", 4: "text" })})
                AS incoming(id, record_revision, content_sha256, record, run_id)
              WHERE ${predicateForScope(scopeStart, "current")} AND current.resource = $${scopeStart + scopeColumns.length}
                AND current.id = incoming.id AND current.record_revision = incoming.record_revision - 1
              RETURNING current.id`, [...updateValues, ...scopeValues, page.resource]);
            if (changed.length !== updates.length) throw new PageConflict();
            for (const { id, revision, item } of updates) batchHistory.push({
              id, revision, change: "updated", hash: item.contentSha256, record: item.record,
              observedAt: item.record.evidence.observedAt,
            });
            updatedCount += updates.length;
          }

          if (unchanged.length) {
            const { rows: seen } = await tx.query(`UPDATE meridian.integration_records SET last_seen_at = now(), last_run_id = $10
              WHERE ${predicateForScope()} AND resource = $8 AND id = ANY($9::uuid[]) RETURNING id`,
            [...scopeValues, page.resource, unchanged, page.runId]);
            if (seen.length !== unchanged.length) throw new PageConflict();
            unchangedCount += unchanged.length;
          }
          if (batchHistory.length) {
            const values = batchHistory.flatMap(({ id, revision, change, hash, record, observedAt }) => [
              page.scope.workspaceId, id, revision, page.runId, ...scopeValues.slice(1), page.resource, change, hash,
              JSON.stringify(record), observedAt,
            ]);
            await tx.query(`INSERT INTO meridian.integration_record_history (${historyColumns})
              VALUES ${valuePlaceholders(batchHistory.length, 15, { 13: "jsonb" })}`, values);
          }
        }

        await tx.query(`UPDATE meridian.integration_sync_runs SET retry_scheduled_at = NULL, updated_at = now()
          WHERE ${runScopeFilter} AND status = 'running'`, runValues);
        return { inserted: insertedCount, unchanged: unchangedCount, updated: updatedCount, conflicts: 0 };
      });
    } catch (error) {
      if (error instanceof PageConflict || isUniqueViolation(error)) return conflict();
      throw error;
    }
  }

  async finishRun(summary: SyncRunSummary): Promise<void> {
    if (!validSummary(summary)) throw new Error("Invalid integration run summary");
    await this.db.transaction(async (tx) => {
      const connectionValues = valuesForScope(summary.scope);
      const { rows: lockedConnections } = await tx.query<DbRow & { id: string; status: string; credential_generation: number }>(
        `SELECT id, status, credential_generation FROM meridian.integration_connections
          WHERE ${connectionScopeFilter} FOR UPDATE`, connectionValues);
      const connection = lockedConnections[0];
      if (!connection) throw new Error("Integration run is not active in this scope");
      const values = runIdentityValues(summary.scope, summary.runId, summary.resource);
      const { rows } = await tx.query<RunRow & { credential_generation: number }>(`SELECT status, started_at, finished_at, credential_generation,
        pages_read, source_records, normalized_records, inserted_records, unchanged_records, updated_records, warning_count,
        failure_code, retry_count, last_retry_code, retry_scheduled_at, retry_delay_ms
        FROM meridian.integration_sync_runs WHERE ${runScopeFilter} FOR UPDATE`, values);
      const run = rows[0];
      if (!run) throw new Error("Integration run is not active in this scope");
      if (run.status !== "running") {
        if (summaryMatchesRun(run, summary)) return;
        throw new IntegrationStoreConflictError("Integration run was already finished with different results");
      }
      if (timestamp(run.started_at) !== new Date(summary.startedAt).toISOString()) {
        throw new IntegrationStoreConflictError("Integration run start time does not match");
      }
      if (summary.status === "completed"
        && (connection.status !== "authorized" || run.credential_generation !== connection.credential_generation)) {
        throw new IntegrationSyncFenceError();
      }
      await tx.query(`UPDATE meridian.integration_sync_runs SET status = $10, finished_at = $11,
        pages_read = $12, source_records = $13, normalized_records = $14, inserted_records = $15,
        unchanged_records = $16, updated_records = $17, warning_count = $18, failure_code = $19,
        retry_scheduled_at = NULL, updated_at = now()
        WHERE ${runScopeFilter} AND status = 'running'`, [
        ...values, summary.status, summary.finishedAt, summary.pagesRead, summary.sourceRecords, summary.normalizedRecords,
        summary.inserted, summary.unchanged, summary.updated, summary.warningCount, summary.failureCode,
      ]);
      if (summary.status === "completed") {
        const { rows: connections } = await tx.query(`UPDATE meridian.integration_connections SET
          last_successful_sync_at = $8, updated_at = now() WHERE ${connectionScopeFilter}
            AND status = 'authorized' AND credential_generation = $9 RETURNING id`,
        [...valuesForScope(summary.scope), summary.finishedAt, run.credential_generation]);
        if (!connections.length) throw new IntegrationSyncFenceError();
      }
    });
  }
}
