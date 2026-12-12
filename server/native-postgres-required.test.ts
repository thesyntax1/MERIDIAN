import assert from "node:assert/strict";
import { test } from "node:test";

const connectionString = process.env.MERIDIAN_TEST_DATABASE_URL;
const required = process.env.CI === "true" || process.env.MERIDIAN_REQUIRE_NATIVE_PG === "1";

if (required && !connectionString) {
  throw new Error("Native PostgreSQL tests are required here, but MERIDIAN_TEST_DATABASE_URL is unset");
}

if (connectionString) {
  test("MERIDIAN_TEST_DATABASE_URL is reachable PostgreSQL 17", { timeout: 15_000 }, async () => {
    const { Client } = await import("pg");
    const client = new Client({ connectionString, connectionTimeoutMillis: 5_000, statement_timeout: 5_000 });
    try {
      await client.connect();
      const { rows } = await client.query<{ server_version_num: string }>(
        "SELECT current_setting('server_version_num') AS server_version_num",
      );
      const versionNumber = Number(rows[0]?.server_version_num);
      assert.ok(Number.isInteger(versionNumber), "PostgreSQL did not return a numeric server_version_num");
      assert.equal(Math.floor(versionNumber / 10_000), 17, "MERIDIAN_TEST_DATABASE_URL must target PostgreSQL 17");
    } finally {
      await client.end();
    }
  });
}
