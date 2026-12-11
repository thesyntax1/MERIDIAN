import { readFile, stat } from "node:fs/promises";
import { isIP } from "node:net";
import { Client } from "pg";
import { migrations } from "./schema";

export const loopbackHost = (hostname: string) => hostname === "127.0.0.1" || hostname === "[::1]";
export type PilotDatabaseTarget = {
  host: string; port: number; user: string; password: string; database: string; tlsRequired: boolean; rootCAFile: string | null;
};
export type PilotDatabaseFacts = { major: number; tls: boolean; readOnly: boolean; primary: boolean; restrictedRole: boolean; versions: number[] | null };

export function isCurrentPilotSchema(versions: readonly number[] | null) {
  return versions !== null && versions.length === migrations.length && migrations.every(({ version }, i) => versions[i] === version);
}

/** Deliberately narrow: one explicit TCP PostgreSQL URI, no routing, replication or connection-option overrides. */
export function pilotDatabaseTarget(raw: string | undefined): PilotDatabaseTarget | null {
  if (!raw || raw.length > 4096 || /[\s\\]|%(?![a-f0-9]{2})/i.test(raw) || !/^postgres(?:ql)?:\/\//.test(raw)) return null;
  try {
    const url = new URL(raw), host = url.hostname.replace(/^\[|\]$/g, "");
    const hostOK = !!isIP(host) || url.hostname.split(".").every((label) => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(label));
    const keyOK = [...url.searchParams.keys()].every((key) => ["sslmode", "sslrootcert"].includes(key) && url.searchParams.getAll(key).length === 1);
    const tls = url.searchParams.get("sslmode"), rootCAFile = url.searchParams.get("sslrootcert");
    const user = decodeURIComponent(url.username), password = decodeURIComponent(url.password);
    const port = Number(url.port || 5432), database = url.pathname.slice(1);
    // No implicit PG credentials or database name. These values are never included in the report.
    if (!hostOK || !keyOK || url.hash || !user || !password || /[\x00-\x1f\x7f]/.test(user + password) ||
      !/^[A-Za-z0-9_][A-Za-z0-9_.-]{0,62}$/.test(database) || port < 1 ||
      (tls !== "verify-full" && !(tls === "disable" && loopbackHost(url.hostname))) ||
      (rootCAFile !== null && (tls !== "verify-full" || !rootCAFile.startsWith("/") || /[\x00-\x1f\x7f]/.test(rootCAFile)))) return null;
    return { host, port, user, password, database, tlsRequired: tls === "verify-full", rootCAFile };
  } catch { return null; }
}

async function readRootCA(path: string) {
  const file = await stat(path);
  if (!file.isFile() || file.size === 0 || file.size > 1_048_576) throw new Error("Invalid PostgreSQL CA file.");
  return readFile(path, { signal: AbortSignal.timeout(2_000) });
}

/** A connection for operator tools, not the app initializer. No automatic schema writes. */
export async function pilotDatabaseClient({ host, port, user, password, database, tlsRequired, rootCAFile }: PilotDatabaseTarget,
  applicationName: "meridian-pilot-preflight" | "meridian-customer-access") {
  const ca = rootCAFile ? await readRootCA(rootCAFile) : undefined;
  const client = new Client({ host, port, user, password, database, sslnegotiation: "postgres",
    ssl: tlsRequired ? { rejectUnauthorized: true, minVersion: "TLSv1.2", ca } : false,
    options: "-c search_path=pg_catalog -c default_transaction_read_only=on", client_encoding: "UTF8", application_name: applicationName,
    connectionTimeoutMillis: 4_000, statement_timeout: 4_000, query_timeout: 5_000, lock_timeout: 1_500 });
  client.on("error", () => { /* Report failures without connection details. */ });
  return client;
}

export async function pilotDatabaseFacts(client: Pick<Client, "query">): Promise<PilotDatabaseFacts> {
  const { rows: [facts] } = await client.query<Omit<PilotDatabaseFacts, "versions"> & { schemaPresent: boolean }>(`
    SELECT (pg_catalog.current_setting('server_version_num')::int / 10000) AS major,
      pg_catalog.current_setting('transaction_read_only') = 'on' AS "readOnly",
      NOT pg_catalog.pg_is_in_recovery() AS "primary",
      COALESCE((SELECT ssl FROM pg_catalog.pg_stat_ssl WHERE pid = pg_catalog.pg_backend_pid()), false) AS tls,
      NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE
        (rolsuper OR rolcreaterole OR rolcreatedb OR rolreplication OR rolbypassrls OR rolname IN
        ('pg_read_all_data','pg_write_all_data','pg_read_server_files','pg_write_server_files','pg_execute_server_program','pg_signal_backend'))
        AND pg_catalog.pg_has_role(oid, 'MEMBER')) AS "restrictedRole",
      EXISTS (SELECT 1 FROM pg_catalog.pg_class WHERE oid = pg_catalog.to_regclass('meridian.schema_versions')
        AND relkind = 'r' AND relpersistence = 'p') AS "schemaPresent"`);
  if (!facts) throw new Error("Database facts unavailable.");
  const versions = facts.schemaPresent ? await client.query<{ version: number }>(
    "SELECT version FROM meridian.schema_versions ORDER BY version LIMIT $1", [migrations.length + 1]
  ).then(({ rows }) => rows.map(({ version }) => version)) : null;
  return { major: facts.major, tls: facts.tls, readOnly: facts.readOnly, primary: facts.primary, restrictedRole: facts.restrictedRole, versions };
}

/** Never call the app's getDatabase/postgresDatabase: those deliberately initialize/migrate. */
export async function readPilotDatabase(target: PilotDatabaseTarget): Promise<PilotDatabaseFacts> {
  const client = await pilotDatabaseClient(target, "meridian-pilot-preflight");
  try {
    await client.connect();
    await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
    const facts = await pilotDatabaseFacts(client);
    if (!facts.readOnly) throw new Error("Expected a read-only metadata transaction.");
    await client.query("ROLLBACK");
    return facts;
  } finally {
    // Closing the connection also rolls back a transaction interrupted by a timeout or failed query.
    await client.end().catch(() => undefined);
  }
}
