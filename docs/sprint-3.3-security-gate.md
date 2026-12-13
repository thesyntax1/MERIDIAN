# Sprint 3.3 — Production Security Gate Evidence Ledger

**Audit/update date:** 2026-11-18 (UTC)
**Branch:** `arena/fd493f8d-meridian`
**Base/source commit:** `565eeb270192af9987873a0a87f56cad063ffdf3`
**Security implementation commit:** `41657d41eef702a0b08a49e4a6458828cddfaa8e` (pushed to `origin/arena/fd493f8d-meridian`)
**Overall result:** **BLOCKED — no production GO.**

This is a bounded security gate, not a production authorization. No production credentials or AWS resources were accessed, and no production deployment, marketplace connection, or remote database write/migration was performed. The 13 in-scope Sprint 3.3 implementation paths are in the security implementation commit above; this ledger and supporting docs were refreshed through documentation-only follow-ups after CI. Other worktree changes were left unstaged and excluded.

The user authorized a **disposable PostgreSQL 17 CI service** for RLS/restricted-role testing, named **AWS KMS + AWS Secrets Manager** as the evaluation candidate (`eu-central-1` primary; `eu-west-1` only if recovery requirements/cost justify it), left the human reviewer unassigned, and requested that the real key-rotation/recovery/restore plan be reviewed before any drill. These choices authorize evaluation planning and CI-only tests, not AWS provisioning, production changes, or a real key operation.

## Status rules

- **PASS** means the specifically named control was exercised and its result is recorded. A PASS is limited to the test and environment stated; it is not production authorization.
- **FAIL** means an in-scope required control or verification step produced a failure, or a required source control was positively found absent.
- **NOT VERIFIED** means authorized environment, provider proof, human review, or an actual test/drill is still missing. It is not a pass or an assertion that the control works.

## Gate ledger

| Gate | Status | Actual evidence / result | Environment, commit, evidence links |
|---|---|---|---|
| Existing session, same-origin write, cookie, and anonymous API boundaries | **PASS — limited code-level scope** | Executed `./node_modules/.bin/tsx --test server/http.test.ts server/customer-access.test.ts`: **19 passed, 0 failed, 2 skipped**. Covers same-origin rejection, JSON limits, secure/HttpOnly/SameSite cookie attributes, private no-store responses, and denial of anonymous requests carrying forged workspace headers. The two skipped cases require native PostgreSQL. This is not an OAuth callback test or deployed-edge probe. | Local Arena Linux x86_64, Node `v22.22.3`; relevant committed files are unchanged from base SHA `565eeb270192af9987873a0a87f56cad063ffdf3`. Evidence: [HTTP tests](https://github.com/thesyntax1/MERIDIAN/blob/565eeb270192af9987873a0a87f56cad063ffdf3/server/http.test.ts), [customer-access tests](https://github.com/thesyntax1/MERIDIAN/blob/565eeb270192af9987873a0a87f56cad063ffdf3/server/customer-access.test.ts), [E-01](#e-01-session-boundary-test-run). |
| RLS v16 migration and session-bound context, policy metadata only | **PASS — PGlite scope only** | Added schema v16 with `ENABLE` + `FORCE ROW LEVEL SECURITY` and one workspace policy on all seven integration tables. `integrationDatabaseForSession` uses the server-session identity and `set_config(..., true)` inside every query/transaction; store and credential service session factories use it. The source inventory finds no current `app/api` production caller for these classes, so request-to-session wiring is not yet evidenced. Executed `./node_modules/.bin/tsx --test server/integrations-rls.test.ts`: PGlite policy metadata test **passed**, native PostgreSQL test **skipped** locally. This does not prove actual role behavior. The workspace custom GUC can be set by the database role itself; this guards against missing predicates in trusted server code, not arbitrary SQL injection. | Local Arena Linux x86_64, Node `v22.22.3`; source commit `41657d41eef702a0b08a49e4a6458828cddfaa8e` is pushed. The PGlite result is limited to policy metadata; the separate native PG17 test result is recorded below. Evidence: [migration](../server/schema-integration-rls.ts), [session DB wrapper](../server/integrations/workspace-database.ts), [PGlite/native test](../server/integrations-rls.test.ts), [E-02](#e-02-local-rls-policy-test). |
| Restricted non-owner/non-`BYPASSRLS` PostgreSQL 17 behavior across tenants | **PASS — disposable CI only** | The native test ran in two push workflows using the configured PG17 service and required `MERIDIAN_TEST_DATABASE_URL` preflight: `npm test` passed on implementation SHA `41657d41eef702a0b08a49e4a6458828cddfaa8e` and again on docs-only SHA `46ce77269e595188cb7ecfa6264e1be68c593005` (code unchanged). The RLS test skips only when that URL is absent. It creates an isolated DB and restricted role, seeds two tenants across all seven tables, checks no-context visibility for every table, tenant-A-only reads, denies a tenant-B insert while tenant A is bound, checks hidden cross-tenant UPDATE/DELETE and transaction-local context reset, and exercises the session-bound store/credential service. This does not establish production role suitability. The app role can set the custom GUC; this test does not claim protection against arbitrary SQL injection or compromised app SQL credentials. | Disposable GitHub Actions PostgreSQL 17 service; runs [49103733704](https://github.com/thesyntax1/MERIDIAN/actions/runs/49103733704) and [49104569195](https://github.com/thesyntax1/MERIDIAN/actions/runs/49104569195); no Supabase target. Evidence: [native test implementation](../server/integrations-rls.test.ts), [E-03](#e-03-native-postgresql-test-result). |
| Full GitHub Actions verification workflow | **FAIL — later rehearsal step (reproduced)** | Runs `49103733704` and `49104569195` both ended with failure. On each, the PG17 preflight, `npm test` (including native RLS test), sample controls, `npm run check`, production build, patch whitespace check, and PostgreSQL tool preparation all passed. `Rehearse private-pilot recovery, scoped removal and scoped financial return` failed in both. Logs could not be retrieved because the GitHub log-download endpoint returned EOF; cause is unverified and not attributed to RLS. Neither is a full green workflow. | [Run 49103733704](https://github.com/thesyntax1/MERIDIAN/actions/runs/49103733704), source SHA `41657d41eef702a0b08a49e4a6458828cddfaa8e`; [run 49104569195](https://github.com/thesyntax1/MERIDIAN/actions/runs/49104569195), docs-only SHA `46ce77269e595188cb7ecfa6264e1be68c593005`; [E-06](#e-06-full-workflow-status). |
| Production database role/ACL and cross-tenant RLS behavior | **NOT VERIFIED** | No production application role, ACL, migration role, or authorized production target was inspected or changed. Source review found that `getDatabase()` passes the production `DATABASE_URL` to `postgresDatabase()`, which initializes schema migrations and then serves app queries using the same configured database path; no separate migration URL/role is wired. Production deployment must establish whether a migration-capable table owner is acceptable under forced RLS or separate migration/runtime credentials are required. Neither design nor actual ACL is verified. The previous read-only Supabase inspection found `meridian-staging` (`wiktvlvnistwbdrghcyq`) healthy on PostgreSQL `17.12.0.002`, with empty migration history and no `meridian` schema/tables. It was not authorized for migrations and cannot prove RLS. | Remote metadata only, no DDL/DML. Local source base SHA `565eeb270192af9987873a0a87f56cad063ffdf3`. Evidence: [E-04](#e-04-supabase-read-only-baseline). |
| KMS/secret-manager provider, access architecture, cost, and recovery | **NOT VERIFIED** | User authorized evaluation of AWS KMS + AWS Secrets Manager, primary `eu-central-1`, with `eu-west-1` conditional on cost/recovery. No AWS account, short-lived workload identity, IAM policy, region behavior, pricing, backup/recovery capability, or deployment access was verified. No adapter, key, secret, or AWS resource was created. The existing provider is environment-backed and not production KMS. | Plan only; no AWS environment. Evidence: [key-management evaluation plan](sprint-3.3-key-management-evaluation-plan.md), [current key provider](https://github.com/thesyntax1/MERIDIAN/blob/565eeb270192af9987873a0a87f56cad063ffdf3/server/integrations/credential-keyring.ts), [vault limits](https://github.com/thesyntax1/MERIDIAN/blob/565eeb270192af9987873a0a87f56cad063ffdf3/docs/integration-credential-vault.md). |
| OAuth callback/state/session binding | **NOT VERIFIED** | Complete `app/api` inventory contains no OAuth authorization/callback route. Existing `WorkspaceIntegrationCredentialService` binds its credential operations to a matching session workspace, but there is no provider callback route, state storage/validation, or callback-specific test. No OAuth/PKCE model is assumed. | Source inventory at base SHA `565eeb270192af9987873a0a87f56cad063ffdf3`; no provider environment. Evidence: [API route tree](https://github.com/thesyntax1/MERIDIAN/tree/565eeb270192af9987873a0a87f56cad063ffdf3/app/api), [credential service](../server/integrations/credentials.ts). |
| Real key rotation, key recovery, and backup/restore drill | **NOT VERIFIED** | No real AWS key/provider operation was run. Existing `MemoryKeyring`/PGlite coverage is simulated code-path behavior, not AWS rotation/recovery. The user asked for the AWS-specific drill plan to be reviewed first; [the plan](sprint-3.3-key-management-evaluation-plan.md) is written but not approved or executed. CI run `49103733704` also ran the existing synthetic pilot backup/restore rehearsal on fixture data, but it failed at its final step and is not KMS recovery or production restore evidence. | No AWS account or authorized non-production provider environment. Security source SHA `41657d41eef702a0b08a49e4a6458828cddfaa8e`. Prior Sprint 3.2 CI [run 49097070582](https://github.com/thesyntax1/MERIDIAN/actions/runs/49097070582) likewise contained only a synthetic rehearsal; neither CI run is a KMS or real restore PASS. |
| Operational runbooks: role provisioning, rotation/recovery, restore, offboarding | **NOT VERIFIED** | Added a review-first AWS evaluation/drill plan and updated architecture notes. No provider-specific procedure has been reviewed by an operator, and no real provider-role provisioning, key rotation/recovery, or offboarding drill has been run. The workflow did execute the existing synthetic pilot backup/restore rehearsal on fixture data; that is not an operator-approved AWS or production runbook drill. | Repository documentation only; no provider account or operator approval. Evidence: [evaluation/drill plan](sprint-3.3-key-management-evaluation-plan.md), [vault operations](../docs/integration-credential-vault.md), [synthetic rehearsal limits](../docs/private-pilot-rehearsal.md), [Actions run 49103733704](https://github.com/thesyntax1/MERIDIAN/actions/runs/49103733704). |
| Independent review of tenant isolation, credential-leak paths, and refresh/revoke races | **NOT VERIFIED** | User confirmed no reviewer is assigned. Agent-authored tests and CI are not independent review. No approval attestation exists. | Security source SHA `41657d41eef702a0b08a49e4a6458828cddfaa8e`; reviewer must be a human other than the authoring agent. Evidence: this blocker and [E-05](#e-05-independent-review). |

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

### E-03 — Disposable native PostgreSQL 17 restricted-role test (PASS, CI scope only)

- **Implementation SHA:** `41657d41eef702a0b08a49e4a6458828cddfaa8e`.
- **Actions runs:** [49103733704](https://github.com/thesyntax1/MERIDIAN/actions/runs/49103733704) on the implementation commit and [49104569195](https://github.com/thesyntax1/MERIDIAN/actions/runs/49104569195) on docs-only commit `46ce77269e595188cb7ecfa6264e1be68c593005`; both used the workflow's disposable `postgres:17-alpine` service and `MERIDIAN_TEST_DATABASE_URL`.
- GitHub Actions reports the native-target preflight and `npm test` step as successful in both runs. The RLS test is included by the committed `npm test` script and is skipped only when `MERIDIAN_TEST_DATABASE_URL` is absent; the workflow set that URL and the preflight passed. Thus the isolated native restricted-role scenario ran and passed within each `npm test` step.
- The test creates a separate database and a `NOSUPERUSER NOBYPASSRLS` non-owner role, grants only schema usage and DML on the seven integration tables, then checks role flags, tenant A-only reads, no-context reads on all seven tables, cross-tenant insert denial under tenant A context, hidden foreign UPDATE/DELETE, context reset, and session-bound store/credential-service behavior.
- Raw Actions logs could not be fetched (`gh run view --log-failed` returned EOF); pass evidence is the successful test steps plus the configured non-skipping environment and test implementation. This proves only the disposable CI role/scenario. Production DB role configuration, SQL-injection resistance, and independent review remain separate.

### E-04 — Supabase read-only baseline

- Project: `meridian-staging` (`wiktvlvnistwbdrghcyq`), healthy on PostgreSQL `17.12.0.002`.
- Migration history was empty; a read-only metadata query found no `meridian` schema/namespace and no `meridian` tables.
- No migration or DDL/DML was run. The project was not approved as a test target. This is a blocker, not RLS evidence.

### E-05 — Independent review

No reviewer is assigned. A human reviewer other than the authoring agent must explicitly review tenant isolation, credential leakage, refresh/revoke races, migration/rollback behavior, and the evidence before any gate can close.

### E-06 — Full workflow status (FAIL, reproduced)

- **Runs:** [49103733704](https://github.com/thesyntax1/MERIDIAN/actions/runs/49103733704) on source SHA `41657d41eef702a0b08a49e4a6458828cddfaa8e`, and [49104569195](https://github.com/thesyntax1/MERIDIAN/actions/runs/49104569195) on docs-only SHA `46ce77269e595188cb7ecfa6264e1be68c593005`.
- Both runs ended **failure**. GitHub's job-step metadata reports PG17 initialization, native target preflight, `npm test`, repository sample checks, typecheck, build, patch whitespace check, and PG tool preparation as successful.
- In both runs, the final `Rehearse private-pilot recovery, scoped removal and scoped financial return` step failed. The Actions log download returned EOF, so the specific cause is unknown. Do not attribute this failure to RLS or report either overall workflow as green.
- The rehearsal uses synthetic fixture data in a test-only flow. It is not AWS key rotation, production recovery, or evidence that the AWS plan was reviewed or approved.

## Test suite summary (source commit `41657d41eef702a0b08a49e4a6458828cddfaa8e`)

- Local `npm test`: **612 tests total; 587 passed, 0 failed, 25 skipped**; exit code 0. Native PostgreSQL cases were skipped locally because no local target was configured.
- Local `npm run check`: passed (`next typegen && tsc --noEmit`).
- Targeted ESLint on changed TypeScript/scripts: passed.
- `git diff --check` and `git diff --cached --check` passed before commit; the GitHub workflow's patch whitespace check also passed on this SHA.
- CI runs [49103733704](https://github.com/thesyntax1/MERIDIAN/actions/runs/49103733704) and [49104569195](https://github.com/thesyntax1/MERIDIAN/actions/runs/49104569195): PG17 preflight and `npm test` passed, enabling the restricted-role test; build/typecheck passed. Both full workflows failed later at the existing synthetic pilot-rehearsal step, so neither is green.
- The 13 in-scope files were committed and pushed. Other broad worktree changes remain unstaged and were not included.

## Deferred next step — Trendyol, no adapter implementation

No Trendyol research, account selection, or integration work was undertaken for this Sprint 3.3 gate. After the gate is separately closed, use official Trendyol documentation to verify its actual authorization/grant model, available read-only resources, permissions, and limits; do not assume OAuth/PKCE or unsupported access. Then select one owner-authorized account and one read-only flow. Do not add credentials, a callback, or an adapter without separate explicit authorization. No age, identity, account-ownership, family/guardian, or provider-verification requirement may be bypassed.

## Connected-app handling note

A Vercel `list_projects` read returned a truncated, over-inclusive response containing encrypted environment-value fields. No values were decrypted, copied into repository files, or used as gate evidence; no secret-read or mutation call followed. The response is treated as sensitive. No Vercel setting or deployment was changed.

## Remaining blockers

1. Diagnose the repeated final synthetic private-pilot rehearsal failure in Actions runs `49103733704` and `49104569195`, then obtain a full green verification run or document an independently reviewed reason it is not a gate requirement. The failure cause is unknown because log downloads returned EOF.
2. Have the user review the AWS evaluation/drill plan. Access, price, workload identity, regional behavior, and recovery remain unverified until an authorized non-production account/environment exists.
3. Assign a human reviewer independent of the authoring agent.
4. Obtain separate approval for any real non-production key-rotation/recovery/restore operation after the plan is reviewed. This does not authorize production work.
5. Verify the production DB migration/runtime role design and OAuth callback/session binding when an authorized production deployment and actual callback flow exist.

Until those are resolved, the overall gate remains **BLOCKED**. Do not deploy, migrate a shared/production database, enter production credentials, connect a marketplace, or report production GO.
