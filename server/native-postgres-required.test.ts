import assert from "node:assert/strict";
import { test } from "node:test";

const adminUrl = process.env.MERIDIAN_TEST_DATABASE_URL;
const runtimeUrl = process.env.MERIDIAN_TEST_RUNTIME_DATABASE_URL;
const migrationUrl = process.env.MERIDIAN_MIGRATION_DATABASE_URL;
const required = process.env.CI === "true" || process.env.MERIDIAN_REQUIRE_NATIVE_PG === "1";

if (required && !(adminUrl && runtimeUrl && migrationUrl)) {
  throw new Error("Native PostgreSQL role tests require separate administrator, migrator, and runtime URLs");
}

async function assertPostgres17(connectionString: string, expectedRole?: string) {
  const { Client } = await import("pg");
  const client = new Client({ connectionString, connectionTimeoutMillis: 5_000, statement_timeout: 5_000 });
  try {
    await client.connect();
    const { rows: [facts] } = await client.query<{ server_version_num: string; role: string }>(
      "SELECT current_setting('server_version_num') AS server_version_num, current_user::text AS role",
    );
    const versionNumber = Number(facts?.server_version_num);
    assert.ok(Number.isInteger(versionNumber), "PostgreSQL did not return a numeric server_version_num");
    assert.equal(Math.floor(versionNumber / 10_000), 17, "Native PostgreSQL test URLs must target PostgreSQL 17");
    if (expectedRole) assert.equal(facts.role, expectedRole, "The native role fixture must use its dedicated identity");
  } finally {
    await client.end();
  }
}

if (adminUrl) {
  test("MERIDIAN_TEST_DATABASE_URL is reachable PostgreSQL 17", { timeout: 15_000 }, () => assertPostgres17(adminUrl));
}
if (runtimeUrl) {
  test("MERIDIAN_TEST_RUNTIME_DATABASE_URL is the PostgreSQL 17 application runtime role", { timeout: 15_000 },
    () => assertPostgres17(runtimeUrl, "meridian_runtime"));
}
if (migrationUrl) {
  test("MERIDIAN_MIGRATION_DATABASE_URL is the PostgreSQL 17 migrator identity", { timeout: 15_000 },
    () => assertPostgres17(migrationUrl, "meridian_migrator"));
}
