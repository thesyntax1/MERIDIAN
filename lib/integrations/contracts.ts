import type { IntegrationResource, IntegrationScope, UniversalRecord } from "./model";

export const authenticationMethods = ["api_key", "http_basic", "oauth2", "oauth1", "signed_request", "custom"] as const;
export type AuthenticationMethod = typeof authenticationMethods[number];
export type AdapterCredentials = Readonly<Record<string, string>>;
export type AdapterErrorCode = "rate_limited" | "temporary_failure" | "authentication_failed" | "permission_denied" | "invalid_response" | "provider_unavailable" | "credential_expired";

export const safeIntegrationCallbackCodes = [
  "rate_limited", "temporary_failure", "authentication_failed", "permission_denied", "invalid_response", "provider_unavailable", "credential_expired",
  "invalid_scope", "invalid_page_size", "invalid_time_range", "adapter_not_registered", "unsupported_resource", "unsupported_market",
  "credential_error", "store_error", "provider_error", "invalid_page", "normalization_blocked", "invalid_normalized_record",
  "duplicate_source_conflict", "record_conflict", "cursor_cycle", "page_limit", "aborted",
  "credential_refresh_in_progress", "credential_refresh_recovery_required",
] as const;
export type SafeIntegrationCallbackCode = typeof safeIntegrationCallbackCodes[number];
const safeIntegrationCallbackCodeSet: ReadonlySet<string> = new Set(safeIntegrationCallbackCodes);

/** Safe callback errors can carry only a fixed classification, never provider text or credentials. */
export class SafeIntegrationCallbackError extends Error {
  readonly code: SafeIntegrationCallbackCode;
  constructor(code: string) {
    const safeCode = safeIntegrationCallbackCodeSet.has(code) ? code as SafeIntegrationCallbackCode : "provider_error";
    super(safeCode);
    this.code = safeCode;
    this.name = "SafeIntegrationCallbackError";
  }
}

/** Raised when a persisted sync generation is no longer authorized to read or commit. */
export class IntegrationSyncFenceError extends Error {
  constructor() { super("credential_error"); this.name = "IntegrationSyncFenceError"; }
}

/** Safe provider error classification; never attach raw response bodies, URLs, or credential values. */
export class IntegrationAdapterError extends SafeIntegrationCallbackError {
  constructor(readonly code: AdapterErrorCode, readonly retryable = false, readonly retryAfterMs: number | null = null) {
    super(code);
    this.name = "IntegrationAdapterError";
  }
}

export type SourcePageItem = {
  externalId: string;
  entity: string;
  sourceVersion: string | null;
  schemaVersion: string | null;
  observedAt: string;
  effectiveAt: string | null;
  contentSha256: string;
  rawPayloadRef: string | null;
  /** Transient adapter input only. Do not persist, log, return, or attach this object to a normalized record. */
  payload: unknown;
};
export type SourcePage = { items: readonly SourcePageItem[]; nextCursor: string | null; nextWatermark: string | null };
export type FetchPageInput = {
  scope: IntegrationScope;
  resource: IntegrationResource;
  cursor: string | null;
  watermark: string | null;
  from: string | null;
  to: string | null;
  pageSize: number;
};
export type NormalizationIssue = { code: string; severity: "warning" | "blocking" };
export type NormalizationResult = { records: readonly UniversalRecord[]; issues?: readonly NormalizationIssue[] };

/** Provider-specific code is isolated behind this read-only contract. No write method is exposed. */
export interface PlatformAdapter {
  readonly providerId: string;
  readonly adapterVersion: string;
  readonly apiVersion: string | null;
  readonly authentication: readonly AuthenticationMethod[];
  readonly resources: readonly IntegrationResource[];
  readonly webhookResources: readonly IntegrationResource[];
  /** Non-secret extension keys this adapter may emit; all other provider fields are rejected. */
  readonly extensionFields: readonly string[];
  readonly markets: readonly string[] | "*";
  fetchPage(input: FetchPageInput, credentials: AdapterCredentials, signal?: AbortSignal): Promise<SourcePage>;
  normalize(item: SourcePageItem, scope: IntegrationScope): NormalizationResult;
}

/** Implementations must load a tenant/account-scoped secret from a managed vault and never return it to UI/logs. */
export interface CredentialProvider {
  withCredentials<T>(scope: IntegrationScope, callback: (credentials: AdapterCredentials) => Promise<T>): Promise<T>;
}

/**
 * A durable implementation must scope all reads/writes by the complete identity below and atomically
 * persist normalized rows plus the new cursor. CAS or record conflicts must leave both rows and cursor unchanged.
 */
export interface IntegrationSyncStore {
  registerPendingConnection(input: NewIntegrationConnection): Promise<IntegrationConnectionRecord>;
  getConnection(scope: IntegrationScope): Promise<IntegrationConnectionRecord | null>;
  getCheckpoint(scope: IntegrationScope, resource: IntegrationResource): Promise<SyncCheckpoint | null>;
  /** Capture and persist the connection generation used by this run. */
  startRun(run: SyncRunStart): Promise<void>;
  /** Check the persisted run generation before issuing each new provider request. */
  assertRunCurrent(run: SyncRunStart): Promise<void>;
  recordRetry(retry: SyncRetryUpdate): Promise<void>;
  commitPage(page: SyncPageCommit): Promise<SyncPageCommitResult>;
  finishRun(summary: SyncRunSummary): Promise<void>;
}

export type IntegrationConnectionStatus = "pending_authorization" | "authorized" | "reauth_required" | "revoked" | "disabled";
export type NewIntegrationConnection = {
  scope: IntegrationScope;
  authentication: AuthenticationMethod;
  apiVersion: string | null;
  grantedScopes: readonly string[];
};
export type IntegrationConnectionRecord = NewIntegrationConnection & {
  id: string;
  status: IntegrationConnectionStatus;
  createdAt: string;
  updatedAt: string;
  lastSuccessfulSyncAt: string | null;
};
export type SyncRetryUpdate = {
  runId: string;
  scope: IntegrationScope;
  resource: IntegrationResource;
  retryCount: number;
  code: Extract<AdapterErrorCode, "rate_limited" | "temporary_failure" | "provider_unavailable">;
  retryScheduledAt: string;
  retryDelayMs: number;
};

export type SyncCheckpoint = { cursor: string | null; watermark: string | null; revision: number };
export type SyncRunStart = {
  runId: string;
  scope: IntegrationScope;
  resource: IntegrationResource;
  startedAt: string;
};
export type CommittedRecord = { idempotencyKey: string; contentSha256: string; record: UniversalRecord };
export type SyncPageCommit = {
  runId: string;
  scope: IntegrationScope;
  resource: IntegrationResource;
  expectedCursor: string | null;
  expectedRevision: number;
  nextCursor: string | null;
  nextWatermark: string | null;
  records: readonly CommittedRecord[];
};
export type SyncPageCommitResult = { inserted: number; unchanged: number; updated: number; conflicts: number };

export type SyncStatus = "completed" | "blocked" | "failed" | "cancelled";
export type SyncRunSummary = {
  runId: string;
  scope: IntegrationScope;
  resource: IntegrationResource;
  status: SyncStatus;
  startedAt: string;
  finishedAt: string;
  pagesRead: number;
  sourceRecords: number;
  normalizedRecords: number;
  inserted: number;
  unchanged: number;
  updated: number;
  warningCount: number;
  failureCode: string | null;
};
