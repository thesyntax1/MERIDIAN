import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import {
  IntegrationAdapterError, IntegrationSyncFenceError, SafeIntegrationCallbackError, type AdapterCredentials, type CredentialProvider,
  type IntegrationSyncStore, type NewIntegrationConnection,
  type IntegrationConnectionRecord, type PlatformAdapter, type SourcePageItem, type SyncPageCommit, type SyncPageCommitResult,
  type SyncRetryUpdate, type SyncRunStart, type SyncRunSummary,
} from "../lib/integrations/contracts";
import {
  integrationRecordKey, validateUniversalRecord, type IntegrationResource, type IntegrationScope, type UniversalRecord,
} from "../lib/integrations/model";
import { AdapterRegistry } from "../lib/integrations/registry";
import type { SourcePage } from "../lib/integrations/contracts";
import { IntegrationSyncEngine, type SyncEngineOptions } from "./integrations/engine";

const scope: IntegrationScope = {
  workspaceId: "workspace-a", storeId: "store-a", salesChannelId: "trendyol-tr", targetId: "trendyol-tr",
  providerId: "trendyol", market: "TR", externalAccountId: "seller-a",
};
const observedAt = "2026-12-12T12:00:00.000Z";
const evidenceHash = "a".repeat(64);

function sourceItem(externalId: string, overrides: Partial<SourcePageItem> = {}): SourcePageItem {
  return {
    externalId, entity: "orders", sourceVersion: "1", schemaVersion: "orders-v1", observedAt, effectiveAt: observedAt,
    contentSha256: evidenceHash, rawPayloadRef: "opaque-object-ref-1", payload: { accessToken: "transient-secret", id: externalId },
    ...overrides,
  };
}
function orderRecord(forScope: IntegrationScope, item: SourcePageItem) {
  return {
    schemaVersion: 1 as const, kind: "order" as const, externalId: item.externalId, scope: forScope,
    orderReference: item.externalId, status: "PAID", financialStatus: "PAID", placedAt: item.effectiveAt, currency: "TRY",
    subtotal: null, discount: null, shipping: null, tax: null, total: null,
    evidence: {
      providerId: item.entity === "orders" ? forScope.providerId : forScope.providerId,
      entity: item.entity, externalId: item.externalId, sourceVersion: item.sourceVersion,
      schemaVersion: item.schemaVersion, observedAt: item.observedAt, effectiveAt: item.effectiveAt,
      contentSha256: item.contentSha256, rawPayloadRef: item.rawPayloadRef,
    },
    extensions: [],
    fieldGaps: ["subtotal", "discount", "shipping", "tax", "total"].map((field) => ({ field, reason: "not_reported" as const })),
  };
}

class FakeAdapter implements PlatformAdapter {
  readonly providerId = "trendyol";
  readonly adapterVersion = "test-adapter-1";
  readonly apiVersion = null;
  readonly authentication = ["api_key"] as const;
  readonly resources = ["orders"] as const;
  readonly webhookResources = [] as const;
  readonly extensionFields = [] as const;
  readonly markets = ["TR"] as const;
  readonly requests: { cursor: string | null; watermark: string | null; credential: string | undefined }[] = [];
  readonly receivedSignals: (AbortSignal | undefined)[] = [];
  fetch: (input: Parameters<PlatformAdapter["fetchPage"]>[0]) => Promise<SourcePage> = async () => ({ items: [], nextCursor: null, nextWatermark: null });
  normalizeRecord: (item: SourcePageItem, inputScope: IntegrationScope) => UniversalRecord = (item, inputScope) => orderRecord(inputScope, item) as UniversalRecord;

  async fetchPage(input: Parameters<PlatformAdapter["fetchPage"]>[0], credentials: AdapterCredentials, signal?: AbortSignal) {
    this.requests.push({ cursor: input.cursor, watermark: input.watermark, credential: credentials.apiKey });
    this.receivedSignals.push(signal);
    return this.fetch(input);
  }
  normalize(item: SourcePageItem, inputScope: IntegrationScope) {
    return { records: [this.normalizeRecord(item, inputScope)] };
  }
}

const checkpointKey = (s: IntegrationScope, r: IntegrationResource) => JSON.stringify([
  s.workspaceId, s.storeId, s.salesChannelId, s.targetId, s.providerId, s.market, s.externalAccountId, r,
]);
const connectionKey = (s: IntegrationScope) => JSON.stringify([
  s.workspaceId, s.storeId, s.salesChannelId, s.targetId, s.providerId, s.market, s.externalAccountId,
]);
class MemoryStore implements IntegrationSyncStore {
  readonly connections = new Map<string, IntegrationConnectionRecord>();
  readonly checkpoints = new Map<string, { cursor: string | null; watermark: string | null; revision: number }>();
  readonly records = new Map<string, { idempotencyKey: string; contentSha256: string }>();
  readonly starts: SyncRunStart[] = [];
  readonly retries: SyncRetryUpdate[] = [];
  readonly finishes: SyncRunSummary[] = [];
  assertCurrentCalls = 0;
  fenceOnAssertCall: number | null = null;
  fenceOnCommit = false;
  fenceOnCompletedFinish = false;
  rejectUpdates = false;

  async registerPendingConnection(input: NewIntegrationConnection) {
    const key = connectionKey(input.scope), existing = this.connections.get(key);
    if (existing) return existing;
    const connection: IntegrationConnectionRecord = {
      ...input, grantedScopes: [...input.grantedScopes], id: randomUUID(), status: "pending_authorization",
      createdAt: observedAt, updatedAt: observedAt, lastSuccessfulSyncAt: null,
    };
    this.connections.set(key, connection);
    return connection;
  }
  async getConnection(s: IntegrationScope) { return this.connections.get(connectionKey(s)) ?? null; }
  async recordRetry(retry: SyncRetryUpdate) { this.retries.push(retry); }
  async startRun(run: SyncRunStart) { this.starts.push(run); }
  async assertRunCurrent(_run: SyncRunStart) {
    this.assertCurrentCalls++;
    if (this.fenceOnAssertCall === this.assertCurrentCalls) throw new IntegrationSyncFenceError();
  }
  async getCheckpoint(s: IntegrationScope, r: IntegrationResource) { return this.checkpoints.get(checkpointKey(s, r)) ?? null; }
  async commitPage(page: SyncPageCommit): Promise<SyncPageCommitResult> {
    if (this.fenceOnCommit) throw new IntegrationSyncFenceError();
    const key = checkpointKey(page.scope, page.resource);
    const current = this.checkpoints.get(key) ?? { cursor: null, watermark: null, revision: 0 };
    if (current.cursor !== page.expectedCursor || current.revision !== page.expectedRevision) return { inserted: 0, unchanged: 0, updated: 0, conflicts: 1 };
    const actions: { key: string; hash: string; action: "inserted" | "unchanged" | "updated" }[] = [];
    for (const row of page.records) {
      const existing = this.records.get(row.idempotencyKey);
      if (!existing) actions.push({ key: row.idempotencyKey, hash: row.contentSha256, action: "inserted" });
      else if (existing.contentSha256 === row.contentSha256) actions.push({ key: row.idempotencyKey, hash: row.contentSha256, action: "unchanged" });
      else if (this.rejectUpdates) return { inserted: 0, unchanged: 0, updated: 0, conflicts: 1 };
      else actions.push({ key: row.idempotencyKey, hash: row.contentSha256, action: "updated" });
    }
    for (const action of actions) this.records.set(action.key, { idempotencyKey: action.key, contentSha256: action.hash });
    this.checkpoints.set(key, { cursor: page.nextCursor, watermark: page.nextWatermark, revision: current.revision + 1 });
    return {
      inserted: actions.filter(({ action }) => action === "inserted").length,
      unchanged: actions.filter(({ action }) => action === "unchanged").length,
      updated: actions.filter(({ action }) => action === "updated").length,
      conflicts: 0,
    };
  }
  async finishRun(summary: SyncRunSummary) {
    if (this.fenceOnCompletedFinish && summary.status === "completed") throw new IntegrationSyncFenceError();
    this.finishes.push(summary);
  }
}

class FakeCredentials implements CredentialProvider {
  calls = 0;
  constructor(private readonly secret = "test-only-credential") {}
  async withCredentials<T>(_scope: IntegrationScope, operation: (credentials: AdapterCredentials) => Promise<T>) {
    this.calls++;
    return operation({ apiKey: this.secret });
  }
}

function engine(adapter: FakeAdapter | null, store = new MemoryStore(), credentials: CredentialProvider = new FakeCredentials(), options: SyncEngineOptions = {}) {
  const registry = new AdapterRegistry(adapter ? [adapter] : []);
  const sync = new IntegrationSyncEngine(registry, credentials, store, {
    now: () => observedAt, sleep: async () => undefined, ...options,
  });
  return { sync, store, credentials, registry };
}

function twoPageAdapter() {
  const adapter = new FakeAdapter();
  adapter.fetch = async ({ cursor }) => cursor === null
    ? { items: [sourceItem("order-1")], nextCursor: "page-2", nextWatermark: "wm-1" }
    : { items: [sourceItem("order-2", { contentSha256: "b".repeat(64) })], nextCursor: null, nextWatermark: "wm-2" };
  return adapter;
}

test("catalog targets do not register connectors or produce connected status", async () => {
  const credentials = new FakeCredentials();
  const { sync, store, registry } = engine(null, new MemoryStore(), credentials);
  assert.equal(registry.size, 0);
  const result = await sync.run({ runId: "run-no-adapter", scope, resource: "orders" });
  assert.equal(result.status, "blocked");
  assert.equal(result.failureCode, "adapter_not_registered");
  assert.equal(credentials.calls, 0);
  assert.equal(store.starts.length, 0);
});

test("safe callback errors normalize unknown and secret-bearing codes to a fixed classification", async () => {
  const error = new SafeIntegrationCallbackError("provider-token-must-not-escape");
  assert.equal(error.code, "provider_error");
  assert.equal(error.message, "provider_error");
  assert.equal(error.message.includes("provider-token-must-not-escape"), false);
});

test("sync traverses pages, scopes checkpoints, and makes identical replays idempotent", async () => {
  const adapter = twoPageAdapter();
  const { sync, store } = engine(adapter);
  const first = await sync.run({ runId: "run-first", scope, resource: "orders" });
  assert.equal(first.status, "completed");
  assert.equal(first.pagesRead, 2);
  assert.equal(first.sourceRecords, 2);
  assert.equal(first.normalizedRecords, 2);
  assert.equal(first.inserted, 2);
  assert.equal(first.unchanged, 0);
  assert.equal(store.records.size, 2);
  assert.deepEqual(adapter.requests.map(({ cursor }) => cursor), [null, "page-2"]);
  assert.deepEqual(adapter.requests.map(({ watermark }) => watermark), [null, "wm-1"]);

  const replay = await sync.run({ runId: "run-replay", scope, resource: "orders" });
  assert.equal(replay.status, "completed");
  assert.equal(replay.inserted, 0);
  assert.equal(replay.unchanged, 2);
  assert.equal(store.records.size, 2);
  assert.equal(adapter.requests[2].watermark, "wm-2");
  assert.equal(store.finishes.length, 2);
});

test("a revocation observed between pages prevents the next provider request", async () => {
  const adapter = twoPageAdapter(), store = new MemoryStore();
  store.fenceOnAssertCall = 2;
  const { sync } = engine(adapter, store);
  const result = await sync.run({ runId: "run-revoked-between-pages", scope, resource: "orders" });
  assert.equal(result.status, "blocked");
  assert.equal(result.failureCode, "credential_error");
  assert.equal(store.assertCurrentCalls, 2);
  assert.equal(adapter.requests.length, 1);
  assert.equal(store.records.size, 1, "only the page committed before revocation remains durable");
  assert.equal(store.checkpoints.get(checkpointKey(scope, "orders"))?.cursor, "page-2");
});

test("a generation fence raised inside page persistence leaves records and checkpoint unchanged", async () => {
  const adapter = new FakeAdapter(), store = new MemoryStore();
  adapter.fetch = async () => ({ items: [sourceItem("revocation-race")], nextCursor: null, nextWatermark: null });
  store.fenceOnCommit = true;
  const { sync } = engine(adapter, store);
  const result = await sync.run({ runId: "run-revocation-commit-race", scope, resource: "orders" });
  assert.equal(result.status, "blocked");
  assert.equal(result.failureCode, "credential_error");
  assert.equal(store.records.size, 0);
  assert.equal(store.checkpoints.size, 0);
  assert.equal(store.finishes[0]?.status, "blocked");
});

test("a completion fence after revocation records a blocked run instead of stale success", async () => {
  const adapter = new FakeAdapter(), store = new MemoryStore();
  adapter.fetch = async () => ({ items: [], nextCursor: null, nextWatermark: null });
  store.fenceOnCompletedFinish = true;
  const { sync } = engine(adapter, store);
  const result = await sync.run({ runId: "run-revoked-during-finish", scope, resource: "orders" });
  assert.equal(result.status, "blocked");
  assert.equal(result.failureCode, "credential_error");
  assert.equal(store.finishes.length, 1);
  assert.equal(store.finishes[0].status, "blocked");
  assert.equal(store.finishes[0].failureCode, "credential_error");
});

test("the engine propagates AbortSignal to adapters and cancels persistence when a provider call aborts", async () => {
  const adapter = new FakeAdapter(), controller = new AbortController(), store = new MemoryStore();
  adapter.fetch = async () => {
    controller.abort();
    return { items: [sourceItem("cancelled-page")], nextCursor: null, nextWatermark: null };
  };
  const { sync } = engine(adapter, store);
  const result = await sync.run({ runId: "run-abort-signal", scope, resource: "orders", signal: controller.signal });
  assert.equal(adapter.receivedSignals[0], controller.signal);
  assert.equal(result.status, "cancelled");
  assert.equal(result.failureCode, "aborted");
  assert.equal(store.records.size, 0);
  assert.equal(store.checkpoints.size, 0);
});

test("credential values and transient raw payloads never enter sync history or summaries", async () => {
  const adapter = new FakeAdapter();
  adapter.fetch = async () => ({ items: [sourceItem("secret-order")], nextCursor: null, nextWatermark: null });
  const { sync, store } = engine(adapter);
  const result = await sync.run({ runId: "run-redaction", scope, resource: "orders" });
  const output = JSON.stringify({ result, history: store.finishes });
  assert.equal(result.status, "completed");
  assert.equal(output.includes("test-only-credential"), false);
  assert.equal(output.includes("transient-secret"), false);
  assert.equal(output.includes("accessToken"), false);
  assert.equal(adapter.requests[0].credential, "test-only-credential");
});

test("rate limits retry with bounded Retry-After and expose no provider message", async () => {
  const adapter = new FakeAdapter();
  let attempts = 0;
  adapter.fetch = async () => {
    attempts++;
    if (attempts === 1) throw new IntegrationAdapterError("rate_limited", true, 40);
    return { items: [sourceItem("retry-order")], nextCursor: null, nextWatermark: null };
  };
  const delays: number[] = [], store = new MemoryStore();
  const { sync } = engine(adapter, store, new FakeCredentials(), {
    retry: { maxAttempts: 3, baseDelayMs: 10, maxDelayMs: 50 }, sleep: async (ms: number) => { delays.push(ms); },
  });
  const result = await sync.run({ runId: "run-retry", scope, resource: "orders" });
  assert.equal(result.status, "completed");
  assert.equal(attempts, 2);
  assert.deepEqual(delays, [40]);
  assert.deepEqual(store.retries, [{
    runId: "run-retry", scope, resource: "orders", retryCount: 1, code: "rate_limited",
    retryScheduledAt: "2026-12-12T12:00:00.040Z", retryDelayMs: 40,
  }]);
});

test("the sync fence is rechecked after retry backoff before every provider request", async () => {
  const adapter = new FakeAdapter(), store = new MemoryStore();
  let attempts = 0, sleeps = 0;
  adapter.fetch = async () => {
    attempts++;
    if (attempts === 1) throw new IntegrationAdapterError("temporary_failure", true, 5);
    return { items: [], nextCursor: null, nextWatermark: null };
  };
  store.fenceOnAssertCall = 2;
  const { sync } = engine(adapter, store, new FakeCredentials(), {
    retry: { maxAttempts: 3, baseDelayMs: 5, maxDelayMs: 10 }, sleep: async () => { sleeps++; },
  });
  const result = await sync.run({ runId: "run-retry-revoked", scope, resource: "orders" });
  assert.equal(result.status, "blocked");
  assert.equal(result.failureCode, "credential_error");
  assert.equal(store.assertCurrentCalls, 2);
  assert.equal(store.retries.length, 1);
  assert.equal(attempts, 1, "a revoked generation must not issue another provider request");
  assert.equal(sleeps, 1);
});

test("a retry-state persistence error fails closed before another provider attempt", async () => {
  const adapter = new FakeAdapter();
  let attempts = 0, sleeps = 0;
  adapter.fetch = async () => {
    attempts++;
    throw new IntegrationAdapterError("temporary_failure", true, 5);
  };
  const store = new MemoryStore();
  store.recordRetry = async () => { throw new Error("secret database error"); };
  const { sync } = engine(adapter, store, new FakeCredentials(), {
    retry: { maxAttempts: 3, baseDelayMs: 5, maxDelayMs: 10 }, sleep: async () => { sleeps++; },
  });
  const result = await sync.run({ runId: "run-retry-store-error", scope, resource: "orders" });
  assert.equal(result.status, "failed");
  assert.equal(result.failureCode, "store_error");
  assert.equal(attempts, 1);
  assert.equal(sleeps, 0);
  assert.equal(store.finishes[0]?.failureCode, "store_error");
  assert.doesNotMatch(JSON.stringify(store.finishes), /secret database error/);
});

test("unsupported resource and market fail before credentials or provider calls", async () => {
  const adapter = new FakeAdapter();
  const credentials = new FakeCredentials();
  const { sync } = engine(adapter, new MemoryStore(), credentials);
  const unsupported = await sync.run({ runId: "run-resource", scope, resource: "payouts" });
  assert.equal(unsupported.failureCode, "unsupported_resource");
  const otherMarket = await sync.run({ runId: "run-market", scope: { ...scope, market: "US" }, resource: "orders" });
  assert.equal(otherMarket.failureCode, "unsupported_market");
  const mismatchedTarget = await sync.run({ runId: "run-target", scope: { ...scope, targetId: "amazon" }, resource: "orders" });
  assert.equal(mismatchedTarget.failureCode, "invalid_scope");
  const invalidRange = await sync.run({ runId: "run-range", scope, resource: "orders", from: "2026-12-13", to: "2026-12-12" });
  assert.equal(invalidRange.failureCode, "invalid_time_range");
  assert.equal(credentials.calls, 0);
  assert.equal(adapter.requests.length, 0);
});

test("cross-workspace normalized records are blocked without committing a page", async () => {
  const adapter = new FakeAdapter();
  adapter.fetch = async () => ({ items: [sourceItem("foreign-order")], nextCursor: null, nextWatermark: null });
  adapter.normalizeRecord = (item, inputScope) => orderRecord({ ...inputScope, workspaceId: "workspace-b" }, item);
  const { sync, store } = engine(adapter);
  const result = await sync.run({ runId: "run-tenant", scope, resource: "orders" });
  assert.equal(result.status, "blocked");
  assert.equal(result.failureCode, "invalid_normalized_record");
  assert.equal(store.records.size, 0);
  assert.equal(store.checkpoints.size, 0);
});

test("a failed page cursor cycle is detected before that page is committed", async () => {
  const adapter = new FakeAdapter();
  adapter.fetch = async ({ cursor }) => cursor === null
    ? { items: [sourceItem("cycle-1")], nextCursor: "repeat", nextWatermark: null }
    : { items: [sourceItem("cycle-2", { contentSha256: "b".repeat(64) })], nextCursor: "repeat", nextWatermark: null };
  const { sync, store } = engine(adapter);
  const result = await sync.run({ runId: "run-cycle", scope, resource: "orders" });
  assert.equal(result.failureCode, "cursor_cycle");
  assert.equal(result.pagesRead, 1);
  assert.equal(store.records.size, 1);
  assert.deepEqual(await store.getCheckpoint(scope, "orders"), { cursor: "repeat", watermark: null, revision: 1 });
});

test("a record conflict blocks the sync and leaves its checkpoint unchanged", async () => {
  const adapter = new FakeAdapter();
  adapter.fetch = async () => ({ items: [sourceItem("conflict-order")], nextCursor: null, nextWatermark: "wm" });
  const store = new MemoryStore();
  store.rejectUpdates = true;
  store.records.set(integrationRecordKey(orderRecord(scope, sourceItem("conflict-order"))), {
    idempotencyKey: integrationRecordKey(orderRecord(scope, sourceItem("conflict-order"))), contentSha256: "c".repeat(64),
  });
  const { sync } = engine(adapter, store);
  const result = await sync.run({ runId: "run-conflict", scope, resource: "orders" });
  assert.equal(result.failureCode, "record_conflict");
  assert.equal(store.checkpoints.size, 0);
});

test("unexpected adapter errors are sanitized and do not leak bearer values", async () => {
  const adapter = new FakeAdapter();
  adapter.fetch = async () => { throw new Error("Bearer very-secret-token from provider response"); };
  const { sync, store } = engine(adapter);
  const result = await sync.run({ runId: "run-provider-error", scope, resource: "orders" });
  const output = JSON.stringify({ result, history: store.finishes });
  assert.equal(result.status, "failed");
  assert.equal(result.failureCode, "provider_error");
  assert.equal(output.includes("very-secret-token"), false);
  assert.equal(output.includes("Bearer"), false);
});

test("credential resolution failure is sanitized and never calls the adapter", async () => {
  const adapter = new FakeAdapter();
  let calls = 0;
  adapter.fetch = async () => { calls++; return { items: [], nextCursor: null, nextWatermark: null }; };
  const credentials = { withCredentials: async <T>(_scope: IntegrationScope, _use: (value: AdapterCredentials) => Promise<T>): Promise<T> => { throw new Error("secret token"); } };
  const { sync, store } = engine(adapter, new MemoryStore(), credentials);
  const result = await sync.run({ runId: "run-credential-error", scope, resource: "orders" });
  assert.equal(result.status, "blocked");
  assert.equal(result.failureCode, "credential_error");
  assert.equal(JSON.stringify(store.finishes).includes("secret token"), false);
  assert.equal(calls, 0);
});

test("normalized records reject unknown raw fields and only allow declared provider extensions", () => {
  const source = sourceItem("strict-order");
  const base = structuredClone(orderRecord(scope, source)) as unknown as Record<string, unknown>;
  const accepted = structuredClone(base) as Record<string, unknown>;
  accepted.extensions = [{ providerId: "trendyol", fields: { fulfillmentState: "PACKED" } }];
  assert.equal(validateUniversalRecord(accepted, scope, ["fulfillmentState"]), null);

  const rawCopy = structuredClone(base) as Record<string, unknown>;
  rawCopy.rawPayload = source.payload;
  assert.equal(validateUniversalRecord(rawCopy, scope), "invalid_record_shape");
  const undeclared = structuredClone(accepted) as Record<string, unknown>;
  undeclared.extensions = [{ providerId: "trendyol", fields: { accessToken: "secret" } }];
  assert.equal(validateUniversalRecord(undeclared, scope, ["fulfillmentState"]), "invalid_extension");
  const missingCoverage = structuredClone(base) as Record<string, unknown>;
  missingCoverage.fieldGaps = (missingCoverage.fieldGaps as { field: string; reason: string }[]).filter(({ field }) => field !== "total");
  assert.equal(validateUniversalRecord(missingCoverage, scope), "invalid_field_coverage");
  const invalidDate = structuredClone(base) as Record<string, unknown>;
  invalidDate.placedAt = "2026-02-30T00:00:00Z";
  assert.equal(validateUniversalRecord(invalidDate, scope), "invalid_timestamp");
});

test("the engine blocks an adapter that tries to persist raw payload beside a normalized record", async () => {
  const adapter = new FakeAdapter();
  adapter.fetch = async () => ({ items: [sourceItem("raw-copy-order")], nextCursor: null, nextWatermark: null });
  adapter.normalize = (item, inputScope) => {
    const record = orderRecord(inputScope, item) as unknown as Record<string, unknown>;
    record.rawPayload = item.payload;
    return { records: [record as unknown as UniversalRecord] };
  };
  const { sync, store } = engine(adapter);
  const result = await sync.run({ runId: "run-raw-copy", scope, resource: "orders" });
  assert.equal(result.failureCode, "invalid_normalized_record");
  assert.equal(store.records.size, 0);
  assert.equal(store.checkpoints.size, 0);
  assert.equal(JSON.stringify(store.finishes).includes("transient-secret"), false);
});

test("provider payload size is bounded before normalization and commit", async () => {
  const adapter = new FakeAdapter();
  adapter.fetch = async () => ({
    items: [sourceItem("large-order", { payload: { content: "x".repeat(1_024) } })], nextCursor: null, nextWatermark: null,
  });
  const { sync, store } = engine(adapter, new MemoryStore(), new FakeCredentials(), { maxPayloadBytesPerItem: 128 });
  const result = await sync.run({ runId: "run-large-payload", scope, resource: "orders" });
  assert.equal(result.failureCode, "invalid_page");
  assert.equal(store.records.size, 0);
  assert.equal(store.checkpoints.size, 0);
});

test("same external ID is namespaced by tenant, store, provider, market, and account", () => {
  const record = orderRecord(scope, sourceItem("same-order"));
  assert.notEqual(integrationRecordKey(record), integrationRecordKey(orderRecord({ ...scope, workspaceId: "workspace-b" }, sourceItem("same-order"))));
  assert.notEqual(integrationRecordKey(record), integrationRecordKey(orderRecord({ ...scope, externalAccountId: "seller-b" }, sourceItem("same-order"))));
  assert.notEqual(integrationRecordKey(record), integrationRecordKey(orderRecord({ ...scope, market: "US" }, sourceItem("same-order"))));
});
