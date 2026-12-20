# Sprint 3.3 — PostgreSQL Role Separation and Verification

**Status:** The migration/runtime role split and corrected private-pilot restore rehearsal passed full CI run [49120190345](https://github.com/thesyntax1/MERIDIAN/actions/runs/49120190345) on SHA `5703fd03f2f1ff7895229f96f7bc6c9ca5b946ad`. The run included the disposable PostgreSQL 17 role/RLS acceptance test and the full synthetic recovery/removal/financial-return rehearsal. Earlier restore failures in runs `49118676810` and `49119465338` are retained in the ledger; the corrected workflow passed. This is CI-only evidence: no production roles were provisioned, inspected, or changed. Sprint 3.3 remains **BLOCKED — no production GO**.

**SEC-01/SEC-02 follow-up:** The code changes are committed and pushed in `00a336954b9ebb3faa6379d3f85d64cdfbefe209`. After the initial run was blocked by account billing, the full workflow passed in [run 50618197308](https://github.com/thesyntax1/MERIDIAN/actions/runs/50618197308) on documentation-only descendant `00cc339de8c5b44fca380eb015af2ad577354075`; the disposable PostgreSQL 17 role/RLS test and native integration-store regressions ran successfully. Production role posture remains **NOT VERIFIED**; see [the security-gate ledger](sprint-3.3-security-gate.md).

## Source review and implemented boundary

The former path opened `DATABASE_URL` through a database helper that initialized the schema before returning the same pool to application queries. The guarded integration rollback also used that migration-capable path. The branch now separates those responsibilities:

1. `getDatabase()` opens `DATABASE_URL` only through the runtime pool. PostgreSQL runtime startup is read-only: it checks the authenticated identity, role flags and memberships, schema/object ownership, effective and granted table/sequence/function ACLs, runtime DDL posture, and the complete expected schema history. It does not create schemas or apply migrations. Readiness failures are value-free and fail closed.
2. `scripts/migrate-database.ts` is the explicit forward-migration command. It reads only `MERIDIAN_MIGRATION_DATABASE_URL`; `postgresMigrationDatabase()` validates the migrator login, then runs each migration transaction under `SET LOCAL ROLE meridian_schema_owner`. The ordered migration batch uses an advisory transaction lock and verifies the final schema-owner inventory and runtime grants.
3. The guarded rollback now uses the same migration-only role path without first running forward migrations. The v16 rollback locks every protected table, disables RLS transactionally so the owner can inspect all rows, and fails closed unless the protected integration tables are empty.
4. The synthetic private-pilot rehearsal creates distinct schema-owner, migrator, and runtime principals and starts the application with the runtime URL. It drops only the target `meridian` schema, recreates it under `meridian_schema_owner`, and runs the schema-filtered restore under that role; the explicit migration command reapplies runtime grants before the runtime starts. Earlier CI failures exposed owner-reassignment and missing-schema restore issues. The corrected path passed with the full rehearsal in CI run [49120190345](https://github.com/thesyntax1/MERIDIAN/actions/runs/49120190345) on SHA `5703fd03f2f1ff7895229f96f7bc6c9ca5b946ad`; this remains synthetic CI evidence, not production recovery evidence.

The web process must never receive the migration URL. Production still requires authorized infrastructure to provision these principals, ownership, connection secrets, and grants; this source implementation does not establish a production role or deployment configuration.

## Required principal model

| Principal | Login/use | Ownership and privileges |
|---|---|---|
| `meridian_schema_owner` | `NOLOGIN`; effective role only inside an approved migration/rollback transaction | Owns the `meridian` schema and its relations, sequences, functions, and types. `NOSUPERUSER`, `NOBYPASSRLS`, and is not a member of another role. Its only member is `meridian_migrator`, through one edge with `INHERIT FALSE`, `SET TRUE`, and no `ADMIN OPTION`. The deployment grants only the database `CREATE` needed to create the application schema. |
| `meridian_migrator` | Separate migration command/job; its URL is not passed to the web process | Non-superuser, `NOBYPASSRLS`, `NOCREATEDB`, `NOCREATEROLE`, `NOREPLICATION`, `NOINHERIT`; its only membership is `meridian_schema_owner` through the edge above, and no other role may be a member of `meridian_migrator`. It owns no application objects or database. |
| `meridian_runtime` | Application pool via `DATABASE_URL` | Non-owner of the schema and all application objects; non-superuser, `NOBYPASSRLS`, `NOCREATEDB`, `NOCREATEROLE`, `NOREPLICATION`, `NOINHERIT`, and no role memberships in either direction (it is not a member of another role, and no other role is a member of runtime). Has schema `USAGE` but no schema/database `CREATE`; receives table DML and identity-sequence `USAGE`/`SELECT` only. The migration command grants `schema_versions` read-only access and no function `EXECUTE` by default. |

The integration tables retain their v16 forced workspace policies. Application workspace context is set transaction-locally only by the session-bound database wrapper from a server-side authenticated identity. A custom PostgreSQL GUC remains spoofable by arbitrary SQL; RLS here is defense in depth against missing predicates in trusted application code, not a SQL-injection boundary.

## Disposable PostgreSQL 17 verification required before any deployment

The `verify` workflow uses a fresh `postgres:17-alpine` service and a fixture restricted to the GitHub Actions loopback database `meridian_test`. The fixture creates distinct owner, migrator, and runtime roles with fresh random passwords, writes role URLs only to the workflow environment, and refuses an unexpected host, database, server version, existing schema, or existing role. Native legacy integration tests use a test-only administrator URL and helper; the role-separation acceptance test does not use that helper.

The role test creates an isolated database, applies migrations only through `postgresMigrationDatabase()` and `applyPostgresMigrations()`, then sets `DATABASE_URL` to the isolated runtime URL and calls the real `getDatabase()` application path with a one-connection pool. It checks:

- the migration-only connection does not migrate on open, authenticates as `meridian_migrator`, uses `meridian_schema_owner` only as the effective migration role, and rejects direct database `CREATE` on the migrator;
- runtime startup fails closed on extra table/function grants, on any direct or indirect role membership granted to `meridian_runtime`, and new schema-owner functions do not acquire `PUBLIC` or runtime `EXECUTE` by default;
- runtime, migrator, and owner attributes, memberships in both directions, schema/database privileges, and schema/object ownership;
- the shared fail-closed membership check used by runtime and migration startup permits only `meridian_migrator` → `meridian_schema_owner` with `INHERIT FALSE`, `SET TRUE`, and no `ADMIN OPTION`; a role-graph regression matrix checks direct extra-login membership, a `NOLOGIN` intermediary path, and unsafe membership options without altering the fixture's shared roles;
- the runtime cannot `SET ROLE` to the owner or migrator, create objects in `meridian`, own schema objects, truncate/alter protected relations, or execute schema functions;
- the exact runtime table and identity-sequence privileges, including read-only access to `schema_versions`;
- no-context RLS behavior and workspace-A/workspace-B isolation across all seven protected integration tables, plus denial of a cross-workspace insert and hidden cross-workspace update/delete;
- pooled connection reuse with a fixed `pg_backend_pid()` and transaction-local workspace context cleared after each A/B tenant switch.

CI requires all three URLs and runs the schema migration before the test suite. The `native-postgres-required` test checks PostgreSQL 17 and the runtime/migrator identities; the RLS role test is not allowed to pass by being silently skipped in that job. Local test runs without a disposable PostgreSQL 17 target skip the native case and are not evidence for restricted-role behavior.

## Evidence boundaries and stop conditions

The earlier schema-v16/RLS catalog guard and foreign-key inventory remain **PASS** at their stated scope. The disposable PostgreSQL 17 migration/runtime role and RLS acceptance test, plus the corrected synthetic private-pilot recovery/removal/financial-return rehearsal, passed full CI run [49120190345](https://github.com/thesyntax1/MERIDIAN/actions/runs/49120190345) on SHA `5703fd03f2f1ff7895229f96f7bc6c9ca5b946ad`. This is **CI-only** evidence; it does not validate a production database or real provider recovery. The prior rehearsal and schema-v16 correction history remains recorded in [the Sprint 3.3 security-gate ledger](sprint-3.3-security-gate.md); historical failing runs are not erased or reclassified.

The actual production runtime role/ACL, AWS access and cost, OAuth callback/session binding, key rotation/recovery/restore operations, and independent human review remain **NOT VERIFIED**. The required reviewer profile is an independent PostgreSQL and application-security engineer, but no person has been named or assigned; see the [review handoff packet](sprint-3.3-independent-security-review.md). No production credential, shared/production database, customer data, KMS key, or marketplace connection is authorized by this design. Keep the overall gate **BLOCKED — no production GO** until all separate production evidence and review requirements are met.
