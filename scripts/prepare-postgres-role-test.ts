import { randomBytes } from "node:crypto";
import { appendFile } from "node:fs/promises";
import { Client } from "pg";

const adminRole = "meridian";
const schemaOwnerRole = "meridian_schema_owner";
const migrationRole = "meridian_migrator";
const runtimeRole = "meridian_runtime";
const databaseName = "meridian_test";

async function main() {
  if (process.env.GITHUB_ACTIONS !== "true" || !process.env.GITHUB_ENV) {
    throw new Error("This role fixture is restricted to the disposable GitHub Actions database");
  }
  const adminUrl = process.env.MERIDIAN_TEST_ADMIN_DATABASE_URL;
  if (!adminUrl) throw new Error("The isolated PostgreSQL administrator URL is required");
  const target = new URL(adminUrl);
  if (!/^postgres(?:ql)?:$/.test(target.protocol) || !["127.0.0.1", "localhost"].includes(target.hostname)
    || target.port !== "5432" || target.pathname !== `/${databaseName}` || decodeURIComponent(target.username) !== adminRole) {
    throw new Error("The role fixture target is not the expected loopback PostgreSQL test database");
  }

  const migrationPassword = randomBytes(32).toString("base64url");
  const runtimePassword = randomBytes(32).toString("base64url");
  const client = new Client({ connectionString: adminUrl, connectionTimeoutMillis: 5_000, statement_timeout: 12_000 });
  try {
    await client.connect();
    const { rows: [facts] } = await client.query<{ major: number; schema_exists: boolean; roles_exist: boolean }>(`
      SELECT current_setting('server_version_num')::integer / 10000 AS major,
        pg_catalog.to_regnamespace('meridian') IS NOT NULL AS schema_exists,
        EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = ANY($1::text[])) AS roles_exist`,
    [[schemaOwnerRole, migrationRole, runtimeRole]]);
    if (facts?.major !== 17 || facts.schema_exists || facts.roles_exist) {
      throw new Error("The role fixture requires a fresh disposable PostgreSQL 17 database");
    }

    await client.query("BEGIN");
    try {
      await client.query(`CREATE ROLE ${schemaOwnerRole} NOLOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOREPLICATION NOINHERIT`);
      await client.query(`CREATE ROLE ${migrationRole} LOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOREPLICATION NOINHERIT PASSWORD '${migrationPassword}'`);
      await client.query(`CREATE ROLE ${runtimeRole} LOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOREPLICATION NOINHERIT PASSWORD '${runtimePassword}'`);
      await client.query(`GRANT ${schemaOwnerRole} TO ${migrationRole} WITH INHERIT FALSE, SET TRUE`);
      await client.query(`GRANT CONNECT ON DATABASE ${databaseName} TO ${migrationRole}, ${runtimeRole}`);
      await client.query(`GRANT CREATE ON DATABASE ${databaseName} TO ${schemaOwnerRole}`);
      await client.query(`CREATE SCHEMA meridian AUTHORIZATION ${schemaOwnerRole}`);
      await client.query(`GRANT USAGE ON SCHEMA meridian TO ${runtimeRole}`);
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw error;
    }

    const migrationUrl = new URL(adminUrl);
    migrationUrl.username = migrationRole;
    migrationUrl.password = migrationPassword;
    const runtimeUrl = new URL(adminUrl);
    runtimeUrl.username = runtimeRole;
    runtimeUrl.password = runtimePassword;
    await appendFile(process.env.GITHUB_ENV, [
      `MERIDIAN_MIGRATION_DATABASE_URL=${migrationUrl.toString()}`,
      `MERIDIAN_TEST_DATABASE_URL=${adminUrl}`,
      `MERIDIAN_TEST_RUNTIME_DATABASE_URL=${runtimeUrl.toString()}`,
      "",
    ].join("\n"), { mode: 0o600 });
  } finally {
    await client.end().catch(() => undefined);
  }
}

main().then(() => {
  console.info("Prepared the disposable PostgreSQL 17 role fixture.");
}).catch(() => {
  console.error("Could not prepare the disposable PostgreSQL role fixture; no connection details were logged.");
  process.exitCode = 1;
});
