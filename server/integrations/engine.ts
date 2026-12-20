import { createHash } from "node:crypto";
import { Buffer } from "node:buffer";
import { platformTargets } from "../../lib/platform-targets";
import type {
  AdapterCredentials, CredentialProvider, IntegrationSyncStore, SyncRetryUpdate, SyncRunStart, SyncRunSummary,
} from "../../lib/integrations/contracts";
import { IntegrationAdapterError as SafeAdapterError, IntegrationSyncFenceError, SafeIntegrationCallbackError } from "../../lib/integrations/contracts";
import { AdapterRegistry } from "../../lib/integrations/registry";
import {
  integrationRecordKey, integrationResources, isUniversalDate, isUniversalInstant, recordKindsByResource, validateUniversalRecord,
  type IntegrationResource, type IntegrationScope, type UniversalRecord,
} from "../../lib/integrations/model";
import type { CommittedRecord, FetchPageInput, NormalizationResult, SourcePage, SourcePageItem } from "../../lib/integrations/contracts";

export type SyncEngineOptions = {
  maxPages?: number;
  maxPageSize?: number;
  maxNormalizedRecordsPerPage?: number;
  maxPayloadBytesPerItem?: number;
  maxPayloadBytesPerPage?: number;
  retry?: { maxAttempts?: number; baseDelayMs?: number; maxDelayMs?: number };
  now?: () => string;
  sleep?: (milliseconds: number) => Promise<void>;
};
export type SyncRequest = {
  runId: string;
  scope: IntegrationScope;
  resource: IntegrationResource;
  from?: string | null;
  to?: string | null;
  pageSize?: number;
  signal?: AbortSignal;
};

type FailureCode = "invalid_scope" | "invalid_page_size" | "invalid_time_range" | "adapter_not_registered" | "unsupported_resource" | "unsupported_market"
  | "credential_error" | "store_error" | "provider_error" | "invalid_page" | "normalization_blocked"
  | "invalid_normalized_record" | "duplicate_source_conflict" | "record_conflict" | "cursor_cycle" | "page_limit" | "aborted";
type RunFailure = { code: FailureCode; status: "blocked" | "failed" | "cancelled" };
class SyncFailure extends SafeIntegrationCallbackError implements RunFailure {
  constructor(readonly code: FailureCode, readonly status: RunFailure["status"]) { super(code); this.name = "SyncFailure"; }
}

const sha256 = (text: string) => createHash("sha256").update(text, "utf8").digest("hex");
const safeText = (value: unknown, max = 256): value is string => typeof value === "string" && value.length > 0 && value.length <= max && !/[\u0000-\u001f\u007f]/.test(value);
const instant = isUniversalInstant;
const targetById = new Map<string, (typeof platformTargets)[number]>(platformTargets.map((target) => [target.id, target]));
const scopeKeys = ["workspaceId", "storeId", "salesChannelId", "targetId", "providerId", "market", "externalAccountId"] as const;
const abortError = (signal?: AbortSignal) => signal?.aborted === true;
const defaultSleep = (milliseconds: number) => new Promise<void>((resolve) => setTimeout(resolve, milliseconds));

function timeBoundary(value: string) {
  if (isUniversalInstant(value)) return Date.parse(value);
  if (isUniversalDate(value)) return Date.parse(`${value}T00:00:00Z`);
  return null;
}
function validTimeRange(from: string | null, to: string | null) {
  if (from === null && to === null) return true;
  const start = from === null ? null : timeBoundary(from), end = to === null ? null : timeBoundary(to);
  return (from === null || start !== null) && (to === null || end !== null) && (start === null || end === null || start <= end);
}
function payloadByteLength(payload: unknown) {
  try {
    const serialized = JSON.stringify(payload);
    return typeof serialized === "string" ? Buffer.byteLength(serialized, "utf8") : null;
  } catch { return null; }
}

function stableJson(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value) ?? "null";
  if (Array.isArray(value)) return `[${value.map(stableJson).join(",")}]`;
  const object = value as Record<string, unknown>;
  return `{${Object.keys(object).sort().map((key) => `${JSON.stringify(key)}:${stableJson(object[key])}`).join(",")}}`;
}

function safePayloadRef(value: unknown) {
  return value === null || (typeof value === "string" && /^[A-Za-z0-9][A-Za-z0-9._/-]{0,511}$/.test(value)
    && !/(?:^|\/)\.{1,2}(?:\/|$)/.test(value));
}
function validateSourceItem(item: SourcePageItem) {
  return !!item && typeof item === "object" && safeText(item.externalId) && safeText(item.entity)
    && (item.sourceVersion === null || safeText(item.sourceVersion))
    && (item.schemaVersion === null || safeText(item.schemaVersion)) && instant(item.observedAt)
    && (item.effectiveAt === null || instant(item.effectiveAt)) && /^[a-f0-9]{64}$/.test(item.contentSha256)
    && safePayloadRef(item.rawPayloadRef);
}
function validatePage(page: SourcePage, pageSize: number) {
  return !!page && Array.isArray(page.items) && page.items.length <= pageSize
    && (page.nextCursor === null || safeText(page.nextCursor, 4096))
    && (page.nextWatermark === null || safeText(page.nextWatermark, 256));
}
function validateScope(scope: IntegrationScope) {
  return !!scope && typeof scope === "object" && !Array.isArray(scope)
    && Object.keys(scope).length === scopeKeys.length && scopeKeys.every((key) => Object.hasOwn(scope, key) && safeText(scope[key]));
}
function credentialShape(credentials: AdapterCredentials) {
  return credentials && typeof credentials === "object" && !Array.isArray(credentials)
    && Object.entries(credentials).every(([key, value]) => safeText(key, 80) && typeof value === "string" && value.length <= 16_384);
}
function normalizedHash(adapterVersion: string, record: UniversalRecord) {
  return sha256(stableJson({ adapterVersion, record }));
}
function isNormalizationResult(value: unknown): value is NormalizationResult {
  if (!value || typeof value !== "object") return false;
  const result = value as NormalizationResult;
  return Array.isArray(result.records) && (result.issues === undefined || (Array.isArray(result.issues) && result.issues.length <= 1_000
    && result.issues.every((issue) => !!issue && safeText(issue.code, 80) && (issue.severity === "warning" || issue.severity === "blocking"))));
}

async function fetchWithRetry<T>(
  work: () => Promise<T>,
  settings: {
    maxAttempts: number;
    baseDelayMs: number;
    maxDelayMs: number;
    sleep: (ms: number) => Promise<void>;
    beforeAttempt?: () => Promise<void>;
    onRetry?: (retry: { retryCount: number; code: SyncRetryUpdate["code"]; retryDelayMs: number }) => Promise<void>;
    signal?: AbortSignal;
  },
): Promise<T> {
  const retryCodes = ["rate_limited", "temporary_failure", "provider_unavailable"] as const;
  for (let attempt = 1; ; attempt++) {
    if (abortError(settings.signal)) throw new SyncFailure("aborted", "cancelled");
    await settings.beforeAttempt?.();
    if (abortError(settings.signal)) throw new SyncFailure("aborted", "cancelled");
    try { return await work(); }
    catch (error) {
      if (abortError(settings.signal)) throw new SyncFailure("aborted", "cancelled");
      if (!(error instanceof SafeAdapterError) || !error.retryable
        || !(retryCodes as readonly string[]).includes(error.code) || attempt >= settings.maxAttempts) throw error;
      const backoff = settings.baseDelayMs * 2 ** (attempt - 1);
      const requested = error.retryAfterMs;
      const retryDelayMs = typeof requested === "number" && Number.isFinite(requested) && requested >= 0
        ? Math.max(0, Math.min(settings.maxDelayMs, requested))
        : Math.max(0, Math.min(settings.maxDelayMs, backoff));
      await settings.onRetry?.({
        retryCount: attempt,
        code: error.code as SyncRetryUpdate["code"],
        retryDelayMs,
      });
      await settings.sleep(retryDelayMs);
    }
  }
}

function boundedInteger(value: number | undefined, fallback: number, maximum: number, minimum = 1) {
  return Number.isInteger(value) ? Math.max(minimum, Math.min(maximum, value as number)) : fallback;
}

function summaryBase(request: SyncRequest, startedAt: string): SyncRunSummary {
  return {
    runId: request.runId, scope: request.scope, resource: request.resource, status: "completed", startedAt, finishedAt: startedAt,
    pagesRead: 0, sourceRecords: 0, normalizedRecords: 0, inserted: 0, unchanged: 0, updated: 0, warningCount: 0, failureCode: null,
  };
}

/** Read-only, provider-neutral orchestration. Durable stores own transactions, uniqueness, and checkpoint CAS. */
export class IntegrationSyncEngine {
  private readonly maxPages: number;
  private readonly maxPageSize: number;
  private readonly maxNormalizedRecordsPerPage: number;
  private readonly maxPayloadBytesPerItem: number;
  private readonly maxPayloadBytesPerPage: number;
  private readonly maxAttempts: number;
  private readonly baseDelayMs: number;
  private readonly maxDelayMs: number;
  private readonly now: () => string;
  private readonly sleep: (milliseconds: number) => Promise<void>;

  constructor(
    private readonly registry: AdapterRegistry,
    private readonly credentials: CredentialProvider,
    private readonly store: IntegrationSyncStore,
    options: SyncEngineOptions = {},
  ) {
    this.maxPages = boundedInteger(options.maxPages, 1_000, 10_000);
    this.maxPageSize = boundedInteger(options.maxPageSize, 500, 1_000);
    this.maxNormalizedRecordsPerPage = boundedInteger(options.maxNormalizedRecordsPerPage, 10_000, 50_000);
    this.maxPayloadBytesPerItem = boundedInteger(options.maxPayloadBytesPerItem, 256 * 1024, 2 * 1024 * 1024);
    this.maxPayloadBytesPerPage = boundedInteger(options.maxPayloadBytesPerPage, 4 * 1024 * 1024, 32 * 1024 * 1024);
    this.maxAttempts = boundedInteger(options.retry?.maxAttempts, 3, 5);
    this.baseDelayMs = boundedInteger(options.retry?.baseDelayMs, 250, 5_000, 0);
    this.maxDelayMs = boundedInteger(options.retry?.maxDelayMs, 5_000, 30_000, 0);
    this.now = options.now ?? (() => new Date().toISOString());
    this.sleep = options.sleep ?? defaultSleep;
  }

  async run(request: SyncRequest): Promise<SyncRunSummary> {
    const startedAt = this.now();
    const summary = summaryBase(request, startedAt);
    let started = false;
    if (!safeText(request.runId, 128) || !validateScope(request.scope) || !integrationResources.includes(request.resource)) {
      summary.status = "blocked"; summary.failureCode = "invalid_scope";
      return this.finishWithoutStore(summary);
    }
    const target = targetById.get(request.scope.targetId);
    if (!target || target.provider !== request.scope.providerId) {
      summary.status = "blocked"; summary.failureCode = "invalid_scope";
      return this.finishWithoutStore(summary);
    }
    if ((target.marketScope === "tr" && request.scope.market !== "TR")
      || (target.marketScope === "outside-tr" && request.scope.market === "TR")) {
      summary.status = "blocked"; summary.failureCode = "unsupported_market";
      return this.finishWithoutStore(summary);
    }
    const from = request.from ?? null, to = request.to ?? null;
    if (!validTimeRange(from, to)) {
      summary.status = "blocked"; summary.failureCode = "invalid_time_range";
      return this.finishWithoutStore(summary);
    }
    if (!Number.isInteger(request.pageSize ?? 100) || (request.pageSize ?? 100) < 1 || (request.pageSize ?? 100) > this.maxPageSize) {
      summary.status = "blocked"; summary.failureCode = "invalid_page_size";
      return this.finishWithoutStore(summary);
    }
    const adapter = this.registry.get(request.scope.providerId);
    if (!adapter) {
      summary.status = "blocked"; summary.failureCode = "adapter_not_registered";
      return this.finishWithoutStore(summary);
    }
    if (!adapter.resources.includes(request.resource)) {
      summary.status = "blocked"; summary.failureCode = "unsupported_resource";
      return this.finishWithoutStore(summary);
    }
    if (adapter.markets !== "*" && !adapter.markets.includes(request.scope.market)) {
      summary.status = "blocked"; summary.failureCode = "unsupported_market";
      return this.finishWithoutStore(summary);
    }
    if (adapter.providerId !== request.scope.providerId) {
      summary.status = "blocked"; summary.failureCode = "invalid_scope";
      return this.finishWithoutStore(summary);
    }

    const run: SyncRunStart = { runId: request.runId, scope: request.scope, resource: request.resource, startedAt };
    try {
      try { await this.store.startRun(run); }
      catch (error) {
        if (error instanceof IntegrationSyncFenceError) throw new SyncFailure("credential_error", "blocked");
        throw new SyncFailure("store_error", "failed");
      }
      started = true;
      let checkpoint;
      try { checkpoint = await this.store.getCheckpoint(request.scope, request.resource); }
      catch { throw new SyncFailure("store_error", "failed"); }
      let cursor = checkpoint?.cursor ?? null;
      let watermark = checkpoint?.watermark ?? null;
      let revision = checkpoint?.revision ?? 0;
      if (!Number.isInteger(revision) || revision < 0 || (cursor !== null && !safeText(cursor, 4096))
        || (watermark !== null && !safeText(watermark, 256))) throw new SyncFailure("store_error", "failed");
      const seenCursors = new Set<string>(cursor === null ? [] : [cursor]);
      const complete = { value: false };
      let credentialResolution = true;
      try {
        await this.credentials.withCredentials(request.scope, async (resolved) => {
          credentialResolution = false;
          if (!credentialShape(resolved)) throw new SyncFailure("credential_error", "blocked");
          for (let pageNumber = 0; pageNumber < this.maxPages; pageNumber++) {
            if (abortError(request.signal)) throw new SyncFailure("aborted", "cancelled");
            const pageInput: FetchPageInput = {
              scope: request.scope, resource: request.resource, cursor, watermark,
              from, to, pageSize: request.pageSize ?? 100,
            };
            let page: SourcePage;
            try {
              page = await fetchWithRetry(
                () => adapter.fetchPage(pageInput, resolved, request.signal),
                {
                  maxAttempts: this.maxAttempts, baseDelayMs: this.baseDelayMs, maxDelayMs: this.maxDelayMs,
                  sleep: this.sleep, signal: request.signal,
                  beforeAttempt: async () => {
                    try { await this.store.assertRunCurrent(run); }
                    catch (error) {
                      if (error instanceof IntegrationSyncFenceError) throw new SyncFailure("credential_error", "blocked");
                      throw new SyncFailure("store_error", "failed");
                    }
                  },
                  onRetry: async ({ retryCount, code, retryDelayMs }) => {
                    const now = Date.parse(this.now());
                    if (!Number.isFinite(now)) throw new SyncFailure("store_error", "failed");
                    const retryScheduledAt = new Date(now + retryDelayMs).toISOString();
                    try {
                      await this.store.recordRetry({
                        runId: request.runId, scope: request.scope, resource: request.resource,
                        retryCount, code, retryScheduledAt, retryDelayMs,
                      });
                    } catch { throw new SyncFailure("store_error", "failed"); }
                  },
                },
              );
            } catch (error) {
              if (error instanceof SyncFailure) throw error;
              if (error instanceof SafeAdapterError) {
                const status = error.code === "authentication_failed" || error.code === "permission_denied" || error.code === "credential_expired" ? "blocked" : "failed";
                throw new SyncFailure("provider_error", status);
              }
              throw new SyncFailure("provider_error", "failed");
            }
            if (!validatePage(page, pageInput.pageSize)) throw new SyncFailure("invalid_page", "blocked");
            if (page.nextCursor !== null && (page.nextCursor === cursor || seenCursors.has(page.nextCursor))) throw new SyncFailure("cursor_cycle", "blocked");
            summary.pagesRead++;
            summary.sourceRecords += page.items.length;

            const pending = new Map<string, CommittedRecord>();
            const sourceSeenInPage = new Map<string, string>();
            let duplicateRecords = 0;
            let normalizedThisPage = 0, pagePayloadBytes = 0;
            for (const item of page.items) {
              if (!validateSourceItem(item)) throw new SyncFailure("invalid_page", "blocked");
              const payloadBytes = payloadByteLength(item.payload);
              if (payloadBytes === null || payloadBytes > this.maxPayloadBytesPerItem) throw new SyncFailure("invalid_page", "blocked");
              pagePayloadBytes += payloadBytes;
              if (pagePayloadBytes > this.maxPayloadBytesPerPage) throw new SyncFailure("invalid_page", "blocked");
              const sourceIdentity = JSON.stringify([item.entity, item.externalId]);
              const previousHash = sourceSeenInPage.get(sourceIdentity);
              if (previousHash !== undefined) {
                if (previousHash !== item.contentSha256) throw new SyncFailure("duplicate_source_conflict", "blocked");
                continue;
              }
              sourceSeenInPage.set(sourceIdentity, item.contentSha256);
              let normalized: NormalizationResult;
              try { normalized = adapter.normalize(item, request.scope); }
              catch { throw new SyncFailure("normalization_blocked", "blocked"); }
              if (!isNormalizationResult(normalized)) throw new SyncFailure("normalization_blocked", "blocked");
              if (normalized.issues?.some((issue) => issue?.severity === "blocking")) throw new SyncFailure("normalization_blocked", "blocked");
              summary.warningCount += normalized.issues?.filter((issue) => issue?.severity === "warning").length ?? 0;
              normalizedThisPage += normalized.records.length;
              if (normalizedThisPage > this.maxNormalizedRecordsPerPage) throw new SyncFailure("invalid_page", "blocked");
              summary.normalizedRecords += normalized.records.length;
              for (const record of normalized.records) {
                if (!record || typeof record !== "object" || !recordKindsByResource[request.resource].includes(record.kind)
                  || validateUniversalRecord(record, request.scope, adapter.extensionFields) !== null
                  || record.evidence.providerId !== adapter.providerId
                  || record.evidence.entity !== item.entity
                  || record.evidence.externalId !== item.externalId
                  || record.evidence.sourceVersion !== item.sourceVersion
                  || record.evidence.schemaVersion !== item.schemaVersion
                  || record.evidence.observedAt !== item.observedAt
                  || record.evidence.effectiveAt !== item.effectiveAt
                  || record.evidence.contentSha256 !== item.contentSha256
                  || record.evidence.rawPayloadRef !== item.rawPayloadRef) throw new SyncFailure("invalid_normalized_record", "blocked");
                let contentSha256: string;
                try { contentSha256 = normalizedHash(adapter.adapterVersion, record); }
                catch { throw new SyncFailure("invalid_normalized_record", "blocked"); }
                const committed = { idempotencyKey: integrationRecordKey(record), contentSha256, record };
                const existing = pending.get(committed.idempotencyKey);
                if (existing) {
                  if (existing.contentSha256 !== committed.contentSha256) throw new SyncFailure("duplicate_source_conflict", "blocked");
                  duplicateRecords++;
                } else pending.set(committed.idempotencyKey, committed);
              }
            }
            let committed;
            try {
              if (abortError(request.signal)) throw new SyncFailure("aborted", "cancelled");
              committed = await this.store.commitPage({
                runId: request.runId, scope: request.scope, resource: request.resource, expectedCursor: cursor, expectedRevision: revision,
                nextCursor: page.nextCursor, nextWatermark: page.nextWatermark ?? watermark, records: [...pending.values()],
              });
            } catch (error) {
              if (error instanceof SyncFailure) throw error;
              if (error instanceof IntegrationSyncFenceError) throw new SyncFailure("credential_error", "blocked");
              throw new SyncFailure("store_error", "failed");
            }
            if (!committed || typeof committed !== "object" || !Number.isInteger(committed.conflicts) || committed.conflicts < 0) {
              throw new SyncFailure("store_error", "failed");
            }
            if (committed.conflicts > 0) throw new SyncFailure("record_conflict", "blocked");
            const countValues = [committed.inserted, committed.unchanged, committed.updated];
            if (!countValues.every((count) => Number.isInteger(count) && count >= 0)
              || countValues.reduce((sum, count) => sum + count, 0) !== pending.size) throw new SyncFailure("store_error", "failed");
            summary.inserted += committed.inserted;
            summary.unchanged += committed.unchanged + duplicateRecords;
            summary.updated += committed.updated;
            revision++;
            if (page.nextCursor === null) {
              complete.value = true;
              break;
            }
            seenCursors.add(page.nextCursor);
            cursor = page.nextCursor;
            watermark = page.nextWatermark ?? watermark;
          }
          if (!complete.value) throw new SyncFailure("page_limit", "blocked");
        });
      } catch (error) {
        if (credentialResolution && !(error instanceof SyncFailure)) throw new SyncFailure("credential_error", "blocked");
        throw error;
      }
      summary.status = "completed";
    } catch (error) {
      if (error instanceof SyncFailure) {
        summary.status = error.status;
        summary.failureCode = error.code;
      } else if (request.signal?.aborted || (error instanceof Error && error.name === "AbortError")) {
        summary.status = "cancelled";
        summary.failureCode = "aborted";
      } else if (error instanceof SafeAdapterError) {
        summary.status = error.code === "authentication_failed" || error.code === "permission_denied" || error.code === "credential_expired" ? "blocked" : "failed";
        summary.failureCode = "provider_error";
      } else if (error instanceof SafeIntegrationCallbackError) {
        summary.status = error instanceof SafeAdapterError ? "failed" : "blocked";
        summary.failureCode = error instanceof SafeAdapterError ? "provider_error" : "credential_error";
      } else {
        summary.status = "failed";
        summary.failureCode = "provider_error";
      }
    }
    summary.finishedAt = this.now();
    if (started) {
      try { await this.store.finishRun(summary); }
      catch (error) {
        if (summary.status === "completed" && error instanceof IntegrationSyncFenceError) {
          summary.status = "blocked";
          summary.failureCode = "credential_error";
          try { await this.store.finishRun(summary); }
          catch {
            summary.status = "failed";
            summary.failureCode = "store_error";
          }
        } else {
          summary.status = "failed";
          summary.failureCode = "store_error";
        }
      }
    }
    return summary;
  }

  private async finishWithoutStore(summary: SyncRunSummary) {
    summary.finishedAt = this.now();
    return summary;
  }
}
