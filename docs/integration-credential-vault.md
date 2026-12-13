# Integration Credential Vault and Lifecycle Fencing (schema v16)

## Scope and readiness

Schema v14 introduced encrypted envelope storage; v15 adds generation-fenced sync runs and durable refresh leases; v16 enables and forces workspace RLS on the seven integration persistence/vault tables. These are local persistence and lifecycle controls, **not** OAuth pages/callbacks, a public credential API, live Trendyol/Hepsiburada adapters, remote token revocation, or a production KMS/HSM adapter. The disposable PostgreSQL 17 restricted-role test passed in CI, but production role/ACL configuration, AWS access/cost/recovery, and independent review remain separate gates. No marketplace should be presented as connected or authorized for sync until those pieces are separately implemented and reviewed. Production credentials and live marketplace connections remain blocked.

## At-rest format and generation

`PostgresIntegrationCredentialVault` encrypts an allowlisted flat credential object with AES-256-GCM. A fresh 12-byte nonce is generated for each revision; the 16-byte authentication tag, ciphertext, key ID, and revision are stored in `meridian.integration_credentials`. Workspace, store, channel, target, provider, market, external account, key ID, and revision are bound as authenticated additional data, so moving an envelope across scopes or revisions fails authentication. The connection's `credential_revision` references its active envelope. A separate non-secret `credential_generation` advances across authorization writes, token refreshes, reauthorization, and revocation; revocation clears the envelope and invalidates older sync runs and refresh workers. The database check constraint prevents `authorized` without an envelope matching both values.

Only named secret fields are accepted (`access_token`, `refresh_token`, `api_key`, `api_secret`, `client_secret`, `username`, and `password`). Provider responses and arbitrary nested objects must not be stored as credentials.

## Sync fencing and revoke/commit ordering

`startRun` reads the authorized connection under a row-level shared lock and persists that connection's generation in the run. Immediately before every adapter call—including each retry after backoff—the engine calls `assertRunCurrent`; it passes the caller's `AbortSignal` to adapters that support cancellation and checks it again before committing a page. A revoke/refresh observation prevents a later provider attempt. The database remains authoritative: each `commitPage` transaction locks the connection row, verifies `authorized`, the run's captured generation, and refresh lifecycle state, then atomically writes normalized records/history and advances the checkpoint. A stale generation cannot commit.

Revocation takes an exclusive row lock on the same connection, increments the generation, clears the credential reference and envelope, and cancels any active refresh lease in one transaction. The lock ordering is deliberate:

1. If a page transaction obtains the shared connection lock first, that page's records and checkpoint commit atomically before revoke can proceed; revoke then invalidates the connection.
2. If revoke obtains the exclusive lock first, a waiting page transaction observes the revoked status/new generation and fails without changing records or checkpoint.

Run creation, page commits, refresh lease changes, revoke, and run finishing acquire the connection lock before a run/lease row lock, avoiding a reverse lock-order cycle. The pre-request database check and the later page-commit fence are separate: a revoke may race with a request after the check. A request already sent to a marketplace cannot be undone. Cancellation only works when the adapter/provider transport honors the supplied signal; no cross-process remote cancellation guarantee is made.

## Refresh capabilities and durable lease state machine

Refresh coordination is per full connection scope and persisted in `meridian.integration_credential_refresh_leases`; it is not an in-memory mutex. The lease has an attempt ID, owner ID, captured generation, state, and expiry. Ownership, expiry, authorization status, and generation are checked before provider work and again before persistence. The callback receives an attempt ID, but `idempotencyKey` is populated only when the caller explicitly declares `idempotency: "attempt_id"`. No provider idempotency or recovery behavior is inferred from a provider name or token shape.

The provider must explicitly pass `ProviderRefreshCapabilities` describing token rotation (`unknown`, `non_rotating`, or `rotating`), idempotency (`unsupported` or `attempt_id`), and the current uncertain-outcome policy (`reauthorize`). This vault does not implement automatic provider recovery or automatic retry of an uncertain refresh, even when an attempt ID is provided.

| State/transition | Durable behavior |
| --- | --- |
| `safe_failure` or no lease → `leased` | Acquire a new attempt under the connection lock; store owner, generation, capability declaration, and bounded lease expiry. A concurrent worker fails with a safe in-progress classification. |
| `leased` → `provider_started` | Recheck authorized status, generation, owner, attempt ID, state, and unexpired lease immediately before invoking the provider callback. |
| Expired `leased` → `safe_failure` | The provider callback was not started. Clear owner/expiry; the current credential remains usable. |
| `provider_started` → `succeeded` | Only the still-current owner, attempt, generation, and unexpired lease may persist. One transaction inserts the encrypted replacement, switches credential revision/generation, removes the previous live envelope, and marks the lease successful. |
| `provider_started` → `safe_failure` | Allowed only for the explicit `CredentialRefreshOutcomeError("not_sent")` result. The callback confirms no provider request was sent, so the old credential remains available. |
| `provider_started` → `recovery_required` | Invalid grant, unknown provider outcome, malformed refresh result, expired in-flight lease, generation exhaustion, or refresh-persistence failure is fail-closed: mark `reauth_required`, advance the generation, delete the live envelope, and release the lease. If writing that recovery state itself fails, the durable `provider_started` state remains a fence; credential reads and sync commits stay blocked, and later expiry recovery retries the fail-closed transition. |
| Active lease + revoke → `cancelled` | Revoke wins under the connection lock, advances generation, deletes the envelope, and cancels the lease. A late worker cannot restore credentials. |
| `recovery_required` + fresh authorization → `reauthorized` | A new server-validated authorization at the current generation stores a new envelope and releases the recovery fence. Old worker results remain stale. |

A process crash before `provider_started` can safely expire the lease. A crash after `provider_started` is ambiguous: the provider may have rotated a one-time refresh token even if the application never received or persisted the response. Once that lease expires, the vault requires reauthorization rather than reusing the old token. An expired or ownership-stale worker cannot persist after recovery. A database compare-and-swap cannot reverse provider-side token rotation.

## Reauthorization, revocation, and provider limits

A provider-confirmed `not_sent` failure is the only refresh failure that preserves the old token. Invalid grants, uncertain network outcomes, lost responses, invalid callback output, key/persistence failures after provider work, and expired `provider_started` leases require reauthorization. No automatic replay is attempted. A provider-specific recovery lookup or idempotency contract would need a separately reviewed implementation before this vault can safely resume an ambiguous attempt.

The lifecycle operations are local only. `revoke` removes the local encrypted envelope and fences future syncs; it does not contact the marketplace or guarantee remote token invalidation. Remote requests already accepted by a provider cannot be rolled back, and no exactly-once provider request guarantee is made. If provider cancellation is not supported, an in-flight request may complete remotely even though its page commit is rejected locally.

The v14 migration downgrades legacy `authorized` rows to `reauth_required`; those rows had no vault-backed secret. A future OAuth route must read `authorizationGeneration` on the server, bind it into opaque state, and pass the same generation to `authorize` on callback; do not accept it as trusted request-body authorization. Failed encryption, persistence, state, or scope checks do not make a connection authorized. Reauthorization and local revocation remove the live database envelope.

## Key management, access, and secret handling

Key bytes are not stored in PostgreSQL. `IntegrationCredentialKeyProvider` is the boundary for a deployment secret manager or KMS. The included `EnvironmentIntegrationCredentialKeyProvider` is a bootstrap adapter that reads:

- `MERIDIAN_INTEGRATION_CREDENTIAL_KEYRING`: JSON object mapping key IDs to canonical Base64-encoded 32-byte keys.
- `MERIDIAN_INTEGRATION_CREDENTIAL_ACTIVE_KEY_ID`: the key ID used for new envelopes.

The environment provider is a bootstrap/test option only; it is not suitable for the requested production key architecture. Do not put production key bytes in `.env`, application configuration, or PostgreSQL. A production provider, secret-manager access policy, backup key-retention policy, and operational key-rotation job remain unimplemented. `rotateEncryptionKey(scope)` re-encrypts one connection under the active external key and removes its prior live envelope in one database transaction; there is not yet a batch rotation runner. This local code path is not proof of real KMS rotation or recovery.

The user-authorized evaluation candidate is AWS KMS + AWS Secrets Manager, primary `eu-central-1`, with `eu-west-1` only if requirements and cost support it. No AWS account, role, policy, region behavior, price, or recovery capability has been verified or provisioned. The evaluation plan is [here](sprint-3.3-key-management-evaluation-plan.md). The current key-provider contract returns a raw 32-byte key; the envelope-encryption design may require a new data-key contract and schema field. Do not fake an AWS adapter or claim that Secrets Manager storage alone proves the required KMS envelope design.

User-facing credential operations must go through `WorkspaceIntegrationCredentialService` with the workspace identity returned by the server-side session reader (`readSession`), never a workspace or identity from request JSON. `integrationDatabaseForSession` sets a transaction-local workspace from that identity; the sync-store session factory and credential service use it. Migration v16 enables and forces RLS on the seven integration tables. `meridian.workspace_id` is a custom PostgreSQL GUC that the database role can set; an arbitrary-SQL caller could spoof another workspace. This is defense in depth against missing scope predicates in trusted server code, not a defense against SQL injection, a compromised app role, or an elevated role. No current `app/api` caller instantiates the integration store/vault/service, so request-to-session wiring remains unverified. RLS does not replace session authorization; the raw vault and `withCredentials` callback are server-only primitives, not client APIs. The native PostgreSQL 17 restricted-role behavior test passed in authorized CI runs [49103733704](https://github.com/thesyntax1/MERIDIAN/actions/runs/49103733704) and [49104569195](https://github.com/thesyntax1/MERIDIAN/actions/runs/49104569195) (implementation SHA `41657d41eef702a0b08a49e4a6458828cddfaa8e`; second run was docs-only). Both full workflows later failed at the synthetic pilot-rehearsal step. This is a disposable-role PASS only; production role suitability remains NOT VERIFIED.

Vault and adapter errors contain stable, value-free codes. Do not log credential objects, provider request headers, raw provider error bodies, callback errors, or environment key values. The sync engine reports safe failure classifications rather than forwarding provider exceptions. Node strings and runtime/crypto copies cannot be reliably zeroized; the implementation clears owned buffers and mutable credential copies on a best-effort basis.

## Deletion limits and rollback

Tests verify that rotation leaves one active envelope and that local reauthorization/revocation removes live credential rows and clears the connection reference. This proves transactional application-level deletion, **not physical erasure** from PostgreSQL WAL, snapshots, replicas, or backups. Production must protect backups and WAL independently and define retention/purge procedures; cryptographic erasure from retained backups is not implemented by this vault.

Schema v16 adds forced RLS policies. The guarded integration rollback removes v16 through v12 only when **all** integration tables, credentials, leases, runs, checkpoints, records, and history are empty. The v16 rollback sets `row_security=off` and must fail closed if the executing role cannot see all rows; populated state requires a forward fix, not destructive rollback. Pause app/worker access and take an approved backup before any authorized rollback.

## Verification

`server/integration-credentials.test.ts` covers encryption, workspace scope, key/token rotation, revoke fencing, safe and uncertain refresh outcomes, cross-instance single-flight, lease ownership/expiry, stale-worker rejection, persistence failure, and reauthorization. `server/integrations.test.ts` covers cancellation/fencing between pages and at page commit. `server/integrations-migrations.test.ts` includes PGlite migration coverage plus tests gated on native PostgreSQL 17 for transactional ordering, generation fencing, lease concurrency/expiry/ownership, refresh persistence failure, and rollback. `server/integrations-rls.test.ts` checks policy metadata in PGlite and the non-owner/non-`BYPASSRLS` behavior in the disposable PostgreSQL 17 service. The native restricted-role test passed inside `npm test` in Actions run [49103733704](https://github.com/thesyntax1/MERIDIAN/actions/runs/49103733704) on source SHA `41657d41eef702a0b08a49e4a6458828cddfaa8e`; the overall workflow later failed in its synthetic pilot-rehearsal step. This CI result is not production role verification. Local PGlite and memory-key tests are not real KMS or recovery evidence.
