# Sprint 3.3 — Production Security Gate Evidence Ledger

**Audit/update date:** 2026-11-18 (UTC)
**Branch:** `arena/fd493f8d-meridian`
**Base/source commit:** `565eeb270192af9987873a0a87f56cad063ffdf3`
**Current Sprint 3.3 code:** working-tree changes based on that commit; not yet committed or pushed.
**Overall result:** **BLOCKED — no production GO.**

This is a bounded security gate, not a production authorization. No production credentials or AWS resources were accessed, and no production deployment, marketplace connection, or remote database write/migration was performed. The worktree contains other changes; only the 13 explicitly in-scope Sprint 3.3 code/docs paths listed in the security changeset are staged. Other worktree paths were left unstaged and unchanged.

The user authorized a **disposable PostgreSQL 17 CI service** for RLS/restricted-role testing, named **AWS KMS + AWS Secrets Manager** as the evaluation candidate (`eu-central-1` primary; `eu-west-1` only if recovery requirements/cost justify it), left the human reviewer unassigned, and requested that the real key-rotation/recovery/restore plan be reviewed before any drill. These choices authorize evaluation planning and CI-only tests, not AWS provisioning, production changes, or a real key operation.

## Status rules

- **PASS** means the specifically named control was exercised and its result is recorded. A PASS is limited to the test and environment stated; it is not production authorization.
- **FAIL** means a required source control was positively found absent.
- **NOT VERIFIED** means authorized environment, provider proof, human review, or an actual test/drill is still missing. It is not a pass or an assertion that the control works.

## Gate ledger

| Gate | Status | Actual evidence / result | Environment, commit, evidence links |
|---|---|---|---|
| Existing session, same-origin write, cookie, and anonymous API boundaries | **PASS — limited code-level scope** | Executed `./node_modules/.bin/tsx --test server/http.test.ts server/customer-access.test.ts`: **19 passed, 0 failed, 2 skipped**. Covers same-origin rejection, JSON limits, secure/HttpOnly/SameSite cookie attributes, private no-store responses, and denial of anonymous requests carrying forged workspace headers. The two skipped cases require native PostgreSQL. This is not an OAuth callback test or deployed-edge probe. | Local Arena Linux x86_64, Node `v22.22.3`; relevant committed files are unchanged from base SHA `565eeb270192af9987873a0a87f56cad063ffdf3`. Evidence: [HTTP tests](https://github.com/thesyntax1/MERIDIAN/blob/565eeb270192af9987873a0a87f56cad063ffdf3/server/http.test.ts), [customer-access tests](https://github.com/thesyntax1/MERIDIAN/blob/565eeb270192af9987873a0a87f56cad063ffdf3/server/customer-access.test.ts), [E-01](#e-01-session-boundary-test-run). |
| RLS v16 migration and session-bound context, policy metadata only | **PASS — PGlite scope only** | Added schema v16 with `ENABLE` + `FORCE ROW LEVEL SECURITY` and one workspace policy on all seven integration tables. `integrationDatabaseForSession` uses the server-session identity and `set_config(..., true)` inside every query/transaction; store and credential service session factories use it. The source inventory finds no current `app/api` production caller for these classes, so request-to-session wiring is not yet evidenced. Executed `./node_modules/.bin/tsx --test server/integrations-rls.test.ts`: PGlite policy metadata test **passed**, native PostgreSQL test **skipped** locally. This does not prove actual role behavior. The workspace custom GUC can be set by the database role itself; this guards against missing predicates in trusted server code, not arbitrary SQL injection. | Local Arena Linux x86_64, Node `v22.22.3`; implementation is currently uncommitted atop base SHA `565eeb270192af9987873a0a87f56cad063ffdf3`. The final source commit SHA and CI result are pending. Evidence: [migration](../server/schema-integration-rls.ts), [session DB wrapper](../server/integrations/workspace-database.ts), [PGlite/native test](../server/integrations-rls.test.ts), [E-02](#e-02-local-rls-policy-test). |
| Restricted non-owner/non-`BYPASSRLS` PostgreSQL 17 behavior across tenants | **NOT VERIFIED — CI run pending** | Added a native PG17 test that creates an isolated database and temporary restricted role, seeds two tenants across all seven tables, checks no-context visibility for every table, tenant-A-only reads, denies a tenant-B insert while tenant A is transaction-bound, checks hidden cross-tenant UPDATE/DELETE and transaction-local context reset, and exercises the session-bound store/credential service. The local native test was skipped because this workspace has no native test target. The user authorized using the disposable CI service, but the test has not yet run there. RLS context uses a custom GUC that the app role can set; this test does not claim protection against arbitrary SQL injection or compromised app SQL credentials. | Intended environment: disposable GitHub Actions PostgreSQL 17 service only; no Supabase target. Source SHA is pending commit. Evidence: [native test implementation](../server/integrations-rls.test.ts), [E-03](#e-03-native-postgresql-test-status). |
| Production database role/ACL and cross-tenant RLS behavior | **NOT VERIFIED** | No production application role, ACL, migration role, or authorized production target was inspected or changed. Source review found that `getDatabase()` passes the production `DATABASE_URL` to `postgresDatabase()`, which initializes schema migrations and then serves app queries using the same configured database path; no separate migration URL/role is wired. Production deployment must establish whether a migration-capable table owner is acceptable under forced RLS or separate migration/runtime credentials are required. Neither design nor actual ACL is verified. The previous read-only Supabase inspection found `meridian-staging` (`wiktvlvnistwbdrghcyq`) healthy on PostgreSQL `17.12.0.002`, with empty migration history and no `meridian` schema/tables. It was not authorized for migrations and cannot prove RLS. | Remote metadata only, no DDL/DML. Local source base SHA `565eeb270192af9987873a0a87f56cad063ffdf3`. Evidence: [E-04](#e-04-supabase-read-only-baseline). |
| KMS/secret-manager provider, access architecture, cost, and recovery | **NOT VERIFIED** | User authorized evaluation of AWS KMS + AWS Secrets Manager, primary `eu-central-1`, with `eu-west-1` conditional on cost/recovery. No AWS account, short-lived workload identity, IAM policy, region behavior, pricing, backup/recovery capability, or deployment access was verified. No adapter, key, secret, or AWS resource was created. The existing provider is environment-backed and not production KMS. | Plan only; no AWS environment. Evidence: [key-management evaluation plan](sprint-3.3-key-management-evaluation-plan.md), [current key provider](https://github.com/thesyntax1/MERIDIAN/blob/565eeb270192af9987873a0a87f56cad063ffdf3/server/integrations/credential-keyring.ts), [vault limits](https://github.com/thesyntax1/MERIDIAN/blob/565eeb270192af9987873a0a87f56cad063ffdf3/docs/integration-credential-vault.md). |
| OAuth callback/state/session binding | **NOT VERIFIED** | Complete `app/api` inventory contains no OAuth authorization/callback route. Existing `WorkspaceIntegrationCredentialService` binds its credential operations to a matching session workspace, but there is no provider callback route, state storage/validation, or callback-specific test. No OAuth/PKCE model is assumed. | Source inventory at base SHA `565eeb270192af9987873a0a87f56cad063ffdf3`; no provider environment. Evidence: [API route tree](https://github.com/thesyntax1/MERIDIAN/tree/565eeb270192af9987873a0a87f56cad063ffdf3/app/api), [credential service](../server/integrations/credentials.ts). |
| Real key rotation, key recovery, and backup/restore drill | **NOT VERIFIED** | No real key or provider operation was run. Existing `MemoryKeyring`/PGlite coverage is simulated code-path behavior, not AWS rotation/recovery. The user asked for the drill plan to be reviewed first; [the plan](sprint-3.3-key-management-evaluation-plan.md) is written but not approved or executed. | No AWS account or authorized non-production provider environment. Source change commit pending. Prior Sprint 3.2 CI [run 49097070582](https://github.com/thesyntax1/MERIDIAN/actions/runs/49097070582) covered native PG17 tests and a synthetic recovery rehearsal only; it is not a KMS or real restore PASS. |
| Operational runbooks: role provisioning, rotation/recovery, restore, offboarding | **NOT VERIFIED** | Added a review-first AWS evaluation/drill plan and updated architecture notes. No provider-specific procedure has been reviewed by an operator, and no real role provisioning, rotation, recovery, restore, or offboarding drill has been run. Synthetic rehearsal documentation remains synthetic. | Repository documentation only; no provider account or operator approval. Evidence: [evaluation/drill plan](sprint-3.3-key-management-evaluation-plan.md), [vault operations](../docs/integration-credential-vault.md), [synthetic rehearsal limits](../docs/private-pilot-rehearsal.md). |
| Independent review of tenant isolation, credential-leak paths, and refresh/revoke races | **NOT VERIFIED** | User confirmed no reviewer is assigned. Agent-authored tests and CI are not independent review. No approval attestation exists. | Source change commit pending; reviewer must be a human other than the authoring agent. Evidence: this blocker and [E-05](#e-05-independent-review). |

## Evidence records

### E-01 — Session-boundary test run

- **Command:** `./node_modules/.bin/tsx --test server/http.test.ts server/customer-access.test.ts`
- **Result:** 21 tests total; 19 passed, 0 failed, 2 skipped; exit code 0.
- **Environment:** local Arena sandbox, Linux x86_64, Node `v22.22.3`; committed HTTP/session files were unchanged from base SHA `565eeb270192af9987873a0a87f56cad063ffdf3`.
- The skipped cases were native PostgreSQL. No OAuth callback was tested.

### E-02 — Local RLS policy test

- **Command:** `./node_modules/.bin/tsx --test server/integrations-rls.test.ts`
- **Result:** 2 tests total; **1 passed** (PGlite schema v16 policy metadata), 0 failed, **1 skipped** (native PostgreSQL 17 restricted-role test).
- This is test evidence for migration/policy metadata only, not a native role/isolation PASS.

### E-03 — Native PostgreSQL test status

- The native PG17 test is implemented and requires `MERIDIAN_TEST_DATABASE_URL`; the local run skipped it.
- User authorized the repository's disposable CI PostgreSQL 17 service. The source must be committed/pushed to the current branch before the workflow can exercise it. The actual run URL and tested commit SHA will be appended after it executes.
- CI success, if obtained, proves only the disposable test role/scenario. Production DB role configuration and reviewer approval remain separate.

### E-04 — Supabase read-only baseline

- Project: `meridian-staging` (`wiktvlvnistwbdrghcyq`), healthy on PostgreSQL `17.12.0.002`.
- Migration history was empty; a read-only metadata query found no `meridian` schema/namespace and no `meridian` tables.
- No migration or DDL/DML was run. The project was not approved as a test target. This is a blocker, not RLS evidence.

### E-05 — Independent review

No reviewer is assigned. A human reviewer other than the authoring agent must explicitly review tenant isolation, credential leakage, refresh/revoke races, migration/rollback behavior, and the evidence before any gate can close.

## Test suite summary (current uncommitted worktree)

- `npm test`: **612 tests total; 587 passed, 0 failed, 25 skipped**; exit code 0. Native PostgreSQL cases were skipped locally.
- `npm run check`: passed (`next typegen && tsc --noEmit`).
- Focused ESLint on changed TypeScript/scripts: passed.
- `git diff --check` and `git diff --cached --check` passed. The 13 in-scope files above are staged; no other worktree paths are staged.
- The run was on the uncommitted/staged worktree based on `565eeb270192af9987873a0a87f56cad063ffdf3`; it does not yet have a unique source commit SHA or CI result.

## Deferred next step — Trendyol, no adapter implementation

No Trendyol research, account selection, or integration work was undertaken for this Sprint 3.3 gate. After the gate is separately closed, use official Trendyol documentation to verify its actual authorization/grant model, available read-only resources, permissions, and limits; do not assume OAuth/PKCE or unsupported access. Then select one owner-authorized account and one read-only flow. Do not add credentials, a callback, or an adapter without separate explicit authorization. No age, identity, account-ownership, family/guardian, or provider-verification requirement may be bypassed.

## Connected-app handling note

A Vercel `list_projects` read returned a truncated, over-inclusive response containing encrypted environment-value fields. No values were decrypted, copied into repository files, or used as gate evidence; no secret-read or mutation call followed. The response is treated as sensitive. No Vercel setting or deployment was changed.

## Remaining blockers

1. Run the native PostgreSQL 17 restricted-role test in the already authorized disposable CI service and record the actual commit SHA/run link.
2. Have the user review the AWS evaluation/drill plan. Access, price, workload identity, regional behavior, and recovery remain unverified until an authorized non-production account/environment exists.
3. Assign a human reviewer independent of the authoring agent.
4. Obtain separate approval for any real non-production key-rotation/recovery/restore operation after the plan is reviewed. This does not authorize production work.

Until those are resolved, the overall gate remains **BLOCKED**. Do not deploy, migrate a shared/production database, enter production credentials, connect a marketplace, or report production GO.
