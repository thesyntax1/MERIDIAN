# Sprint 3.3 — Production Security Gate Evidence Ledger

**Audit/update date:** 2026-11-18 (UTC)
**Branch:** `arena/fd493f8d-meridian`
**Base/source commit:** `565eeb270192af9987873a0a87f56cad063ffdf3`
**Security implementation commit:** `41657d41eef702a0b08a49e4a6458828cddfaa8e` (pushed to `origin/arena/fd493f8d-meridian`)
**Private-pilot guard fix commit:** `912c2d63deeafa5b0653295d80847ff3e49e7bdb`
**Post-fix code SHA:** `c983cec2382d4781497e5f5efd4de46cae533c56`
**Post-fix full workflow run:** [49110617008](https://github.com/thesyntax1/MERIDIAN/actions/runs/49110617008) — success
**Overall result:** **BLOCKED — no production GO.**

**Current implementation update (working tree after `c4ad6bff4a57aaf6cac5c86f924f7ecb2f5dee75`):** Separate runtime/migration PostgreSQL paths, distinct owner/migrator/runtime role provisioning, a real `getDatabase()` PG17 role/RLS/pool-reuse test, and mandatory CI setup are now implemented. Local typecheck, lint, build, and the non-native test suite pass. The new native PG17 role test and the modified private-pilot rehearsal have **not yet run** on this implementation; CI verification remains required. Their results must be added before treating any new restricted-role or rehearsal path as PASS.

This is a bounded security gate, not a production authorization. No production credentials or AWS resources were accessed, and no production deployment, marketplace connection, or remote database write/migration was performed. Earlier CI evidence below belongs to its recorded source SHAs. The historical private-pilot schema-v16 guard correction and its CI evidence remain intact; the current implementation is a separate, pending verification step. Other pre-existing worktree changes are unrelated and are not part of this gate.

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
| Restricted non-owner/non-`BYPASSRLS` PostgreSQL 17 behavior across tenants | **PASS — historical disposable CI only; current role-split test pending** | The earlier restricted-role test ran with a disposable `postgres:17-alpine` service and passed on source SHAs `41657d41eef702a0b08a49e4a6458828cddfaa8e`, `46ce77269e595188cb7ecfa6264e1be68c593005`, and `c983cec2382d4781497e5f5efd4de46cae533c56` in run `49110617008`. This remains CI-only evidence for the earlier test role/path; it is not verification of the new `meridian_schema_owner`/`meridian_migrator`/`meridian_runtime` split. The new mandatory test applies migrations through the migrator, calls `getDatabase()` as the runtime role, verifies role flags/ownership/grants, and checks all-seven-table isolation and one-connection context reset. It has not yet run on this implementation. No Supabase target was used. Evidence: [current native test](../server/integrations-rls.test.ts), [E-03](#e-03-native-postgresql-test-result), [E-07](#e-07-role-separation-local-validation-pending-native-ci). |
| Full GitHub Actions verification workflow | **PASS — post-fix code verification** | Earlier runs `49103733704`, `49104569195`, and `49105239996` failed at the final rehearsal. After the schema-v16 catalog correction, run `49110617008` on code SHA `c983cec2382d4781497e5f5efd4de46cae533c56` completed successfully: native target preflight, `npm test`, sample controls, typecheck, production build, whitespace check, PostgreSQL tool preparation, and `Rehearse private-pilot recovery, scoped removal and scoped financial return` all passed. The rehearsal's own `postgres --version` output was `postgres (PostgreSQL) 18.7 (Ubuntu 18.7-1.pgdg26.04+5)`. The RLS/restricted-role test used the separate PostgreSQL 17 service; the rehearsal itself used 18.7 tools. The exact stderr from the older failing run remains unavailable because log downloads return EOF. This workflow PASS is not a production security-gate PASS. | Post-fix run [49110617008](https://github.com/thesyntax1/MERIDIAN/actions/runs/49110617008); prior failures remain linked in [E-06](#e-06-full-workflow-status). |
| Production database role/ACL and cross-tenant RLS behavior | **NOT VERIFIED** | The source branch now separates `DATABASE_URL` runtime from `MERIDIAN_MIGRATION_DATABASE_URL` migration connections and adds a mandatory disposable PG17 role test; the current native test is still pending CI. No production application role, ACL, migration role, or authorized production target was inspected or changed, so production posture remains unverified regardless of the source or CI result. The earlier read-only Supabase inspection found `meridian-staging` (`wiktvlvnistwbdrghcyq`) healthy on PostgreSQL `17.12.0.002`, with empty migration history and no `meridian` schema/tables. It was not authorized for migrations and cannot prove RLS. | No production target used; no DDL/DML. Evidence: [role design](sprint-3.3-database-role-design.md), [E-04](#e-04-supabase-read-only-baseline), [E-07](#e-07-role-separation-local-validation-pending-native-ci). |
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
- **Actions runs:** [49103733704](https://github.com/thesyntax1/MERIDIAN/actions/runs/49103733704) on the implementation commit, [49104569195](https://github.com/thesyntax1/MERIDIAN/actions/runs/49104569195) on docs-only commit `46ce77269e595188cb7ecfa6264e1be68c593005`, and [49110617008](https://github.com/thesyntax1/MERIDIAN/actions/runs/49110617008) on current SHA `c983cec2382d4781497e5f5efd4de46cae533c56`; all used the workflow's disposable `postgres:17-alpine` service and `MERIDIAN_TEST_DATABASE_URL`.
- GitHub Actions reports the native-target preflight and `npm test` step as successful in all three runs. The RLS test is included by the committed `npm test` script and is skipped only when `MERIDIAN_TEST_DATABASE_URL` is absent; the workflow set that URL and the preflight passed. Thus the isolated native restricted-role scenario ran and passed within each `npm test` step.
- The test creates a separate database and a `NOSUPERUSER NOBYPASSRLS` non-owner role, grants only schema usage and DML on the seven integration tables, then checks role flags, tenant A-only reads, no-context reads on all seven tables, cross-tenant insert denial under tenant A context, hidden foreign UPDATE/DELETE, context reset, and session-bound store/credential-service behavior.
- Raw Actions logs could not be fetched (`gh run view --log-failed` returned EOF); pass evidence is the successful test steps plus the configured non-skipping environment and test implementation. This proves only the disposable CI role/scenario. Production DB role configuration, SQL-injection resistance, and independent review remain separate.

### E-04 — Supabase read-only baseline

- Project: `meridian-staging` (`wiktvlvnistwbdrghcyq`), healthy on PostgreSQL `17.12.0.002`.
- Migration history was empty; a read-only metadata query found no `meridian` schema/namespace and no `meridian` tables.
- No migration or DDL/DML was run. The project was not approved as a test target. This is a blocker, not RLS evidence.

### E-05 — Independent review

No reviewer is assigned. A human reviewer other than the authoring agent must explicitly review tenant isolation, credential leakage, refresh/revoke races, migration/rollback behavior, and the evidence before any gate can close.

### E-06 — Initial rehearsal failures and post-fix full workflow PASS

- **Initial failing runs:** [49103733704](https://github.com/thesyntax1/MERIDIAN/actions/runs/49103733704) on source SHA `41657d41eef702a0b08a49e4a6458828cddfaa8e`, [49104569195](https://github.com/thesyntax1/MERIDIAN/actions/runs/49104569195) on docs-only SHA `46ce77269e595188cb7ecfa6264e1be68c593005`, and [49105239996](https://github.com/thesyntax1/MERIDIAN/actions/runs/49105239996) on SHA `e1ca5bffe893a30203872ad2e95bf5b25c11cf1c`. Each failed at the final private-pilot rehearsal after the earlier test/build steps passed.
- The user-provided failing phase was `offline synthetic lifecycle: Seed the reviewed synthetic lifecycle catalog failed`. The exact old PostgreSQL stderr remains unavailable because GitHub log downloads returned EOF. Source review identified two stale catalog assumptions in the seed prelude: the version list stopped at 15 although `server/schema.ts` defines v16, and the catalog guard rejected all RLS although v16 enables and forces an exact workspace policy on seven integration tables.
- Fix commit `912c2d63deeafa5b0653295d80847ff3e49e7bdb` pins schema versions 1–16 and validates the exact v16 RLS table/policy inventory. The regression test checks the pinned version array against the migration source. The reviewed FK hash `1bf5008648945cde400904f823b4bf21331b3236825189f809dee1d9bc95dede` was not changed; PGlite replay produced the same v15 and v16 hash, and the native rehearsal's catalog guard passed.
- **Post-fix PASS:** [49110617008](https://github.com/thesyntax1/MERIDIAN/actions/runs/49110617008) on current SHA `c983cec2382d4781497e5f5efd4de46cae533c56` reports every committed workflow step successful, including `npm test` and the full `Rehearse private-pilot recovery, scoped removal and scoped financial return` step. That rehearsal executes the synthetic seed, rollback comparison, scoped removal, and unrelated-row preservation assertions.
- The rehearsal's own `postgres --version` output was `postgres (PostgreSQL) 18.7 (Ubuntu 18.7-1.pgdg26.04+5)`. The separate RLS/restricted-role test used the disposable PostgreSQL 17 service and asserts server major 17. The workflow PASS is not a production security-gate PASS, AWS recovery result, or production database-role verification.

### E-07 — Role-separation local validation; native CI pending

- **Source basis:** working tree based on `c4ad6bff4a57aaf6cac5c86f924f7ecb2f5dee75`; the new implementation was not yet committed when these local commands ran.
- `npm run check`: passed (`next typegen && tsc --noEmit`).
- `npm test`: **615 tests total; 590 passed, 0 failed, 25 skipped**. The PostgreSQL 17 role-separation test and all native PostgreSQL cases were skipped because no local `psql`/`initdb` or PostgreSQL test URLs were available. This is not native role/RLS evidence.
- `npm run lint`: passed with **0 errors and 14 React-hook warnings** in existing UI components; no changed database-role/test file warnings.
- `npm run build`: passed. `git diff --check`: passed.
- Runtime readiness now checks effective DML plus exact ACL entries for tables, identity sequences, and functions; it rejects direct migrator database `CREATE`, and uses global schema-owner function defaults that do not expose `EXECUTE` to `PUBLIC`. The native acceptance test deliberately adds unsafe migrator/runtime grants and verifies startup rejection before restoring the approved posture.
- The workflow now provisions separate admin, migrator, and runtime URLs on disposable PostgreSQL 17, explicitly migrates through the migrator, verifies all identities are available, and runs the actual application-pool RLS/pooling test. The current implementation still awaits that hosted CI run and the modified synthetic rehearsal run.
- **Status:** local source checks **PASS**; restricted-role/RLS and rehearsal verification for this implementation **NOT VERIFIED — CI only**.

## Test suite summary (fix commit `912c2d63deeafa5b0653295d80847ff3e49e7bdb`; latest historical verification SHA `c983cec2382d4781497e5f5efd4de46cae533c56`)

- Local `npm test`: **615 tests total; 590 passed, 0 failed, 25 skipped**; exit code 0. Native PostgreSQL cases were skipped locally because no local server/client tools or test URL were available.
- Local `npm run check`: passed (`next typegen && tsc --noEmit`). The focused diagnostics/catalog test passed **3/3**; targeted ESLint on the changed TypeScript files passed.
- Local `npm run pilot:rehearse` stopped at preflight because `initdb` was unavailable; it did not seed locally. The CI rehearsal in run [49110617008](https://github.com/thesyntax1/MERIDIAN/actions/runs/49110617008) ran with native PostgreSQL tools and passed.
- CI run `49110617008` passed the required native-target preflight, `npm test`, sample checks, typecheck, production build, whitespace check, tool preparation, and the complete synthetic rehearsal. The RLS/restricted-role test used the PG17 service; the rehearsal's own server tool was PostgreSQL 18.7.
- `git diff --check` passed. Targeted changes were committed and pushed; broad pre-existing worktree modifications remain unstaged and were not included.

## Deferred next step — Trendyol, no adapter implementation

No Trendyol research, account selection, or integration work was undertaken for this Sprint 3.3 gate. After the gate is separately closed, use official Trendyol documentation to verify its actual authorization/grant model, available read-only resources, permissions, and limits; do not assume OAuth/PKCE or unsupported access. Then select one owner-authorized account and one read-only flow. Do not add credentials, a callback, or an adapter without separate explicit authorization. No age, identity, account-ownership, family/guardian, or provider-verification requirement may be bypassed.

## Connected-app handling note

A Vercel `list_projects` read returned a truncated, over-inclusive response containing encrypted environment-value fields. No values were decrypted, copied into repository files, or used as gate evidence; no secret-read or mutation call followed. The response is treated as sensitive. No Vercel setting or deployment was changed.

## Remaining blockers

1. Run the current source implementation through the mandatory disposable PostgreSQL 17 CI path and confirm the actual `getDatabase()` runtime pool, migration identity, ownership/grants, tenant isolation, and pooled-context reset pass. The source split is implemented; this new CI evidence is pending. Even after that CI pass, the deployed production runtime role/ACL remains **NOT VERIFIED** until a separately authorized deployment proves its live posture.
2. Have the user review the AWS evaluation/drill plan. Access, price, workload identity, regional behavior, and recovery remain unverified until an authorized non-production account/environment exists.
3. Assign a human reviewer independent of the authoring agent.
4. Obtain separate approval for any real non-production key-rotation/recovery/restore operation after the plan is reviewed. This does not authorize production work.
5. Verify OAuth callback/state/session binding when an authorized callback flow exists; no production caller or callback route is currently evidenced.

Until those are resolved, the overall gate remains **BLOCKED**. Do not deploy, migrate a shared/production database, enter production credentials, connect a marketplace, or report production GO.
