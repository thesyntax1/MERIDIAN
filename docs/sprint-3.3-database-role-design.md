# Sprint 3.3 — Production PostgreSQL Role Separation Design

**Status:** Review-ready design proposal only. It is **not implemented, provisioned, or verified in production**. No production credentials were accessed and no database was changed.

## Current source finding

`getDatabase()` currently passes `DATABASE_URL` to `postgresDatabase()`. That function runs the schema migrations and then returns the same pool for application queries. The guarded integration rollback also opens `DATABASE_URL` through the migration-capable path. The repository therefore does not yet separate the production migration principal from the application runtime principal.

## Required principal model

| Principal | Login/use | Ownership and privileges |
|---|---|---|
| `meridian_schema_owner` | `NOLOGIN`; used only as the effective role for approved DDL | Owns the `meridian` schema and its application objects. Must not be a superuser or have `BYPASSRLS`. Not used by the application or deployment shell as a direct login. |
| `meridian_migrator` | Separate deployment migration job, using short-lived deployment identity where supported | Non-superuser, `NOBYPASSRLS`, no createdb/createrole/replication. May `SET ROLE meridian_schema_owner` only for the explicit migration command. It is not present in the running application environment. |
| `meridian_runtime` | Application pool via `DATABASE_URL` | Non-owner of the schema and every `meridian` relation; `NOSUPERUSER`, `NOBYPASSRLS`, `NOCREATEDB`, `NOCREATEROLE`, `NOREPLICATION`, and no membership that permits `SET ROLE` to the owner or migrator. Receives only the table, sequence, and function privileges required by the application; no schema `CREATE` or DDL. |

The runtime role remains subject to the forced workspace policies on integration persistence/vault tables. Its transaction-local workspace GUC is derived only from a server-side authenticated session. Because a PostgreSQL role can set a custom GUC, these policies remain defense in depth against missing predicates in trusted application code, not protection against arbitrary SQL injection or a compromised runtime credential.

## Required application/deployment boundary

1. Make `getDatabase()` open only the runtime connection. It must not create schemas or apply migrations. At startup it should perform a value-free, fail-closed readiness check for the expected schema version and runtime-role posture.
2. Add an explicit migration entry point that reads a distinct `MERIDIAN_MIGRATION_DATABASE_URL`, applies ordered migrations in a transaction, and verifies the effective migration role before DDL. The migration URL must never be read by the web application.
3. Change guarded rollback tooling to use the same migration-only connection path. It must not run forward migrations implicitly before rollback.
4. Provision owner/runtime grants and default privileges through reviewed deployment infrastructure. Grant runtime DML only where required, sequence privileges only where required, and no `CREATE` on the `meridian` schema. Do not give runtime membership in the owner or migrator role.
5. A deployment must fail closed on a runtime-role posture mismatch; diagnostics may report only a stable reason, never a connection URL, role password, or credential.

## Disposable PostgreSQL 17 verification required before deployment

In a fresh PostgreSQL 17 CI database, create distinct owner, migration, and runtime roles. Apply the complete migration set only through the migration identity, then connect through the runtime identity and verify all of the following:

- `rolsuper = false` and `rolbypassrls = false` for the runtime role;
- the runtime role owns neither the `meridian` schema nor any table, partition, sequence, or function in it;
- the runtime role cannot `SET ROLE` to the owner or migrator, create schema objects, or perform DDL;
- the runtime role has only the required application DML privileges;
- integration-table reads and writes remain tenant-bound under the v16 forced policies, including no-context behavior and cross-tenant write denial;
- the explicit migration command is the only path that applies or rolls back migrations.

The existing `server/integrations-rls.test.ts` has a **disposable PG17 restricted-role test** that creates a non-owner role with `NOSUPERUSER NOBYPASSRLS`, checks its flags and ownership, and exercises RLS across the seven integration tables. The passing CI run is evidence for that synthetic role/test only; it does not verify a deployed `meridian_runtime` role or establish the missing migration/runtime URL split.

## Production evidence and stop conditions

Production verification requires an explicitly authorized deployment and a read-only inspection of the actual runtime role, schema owner, relation owners, role attributes, memberships, and effective grants. No production credential, role, migration, or database inspection is authorized by this design. Until the source split is implemented and reviewed, the disposable PG17 test passes, and an authorized deployment proves the live runtime principal is not an owner, superuser, or `BYPASSRLS`, keep the production database-role gate **NOT VERIFIED** and Sprint 3.3 **BLOCKED — no production GO**.
