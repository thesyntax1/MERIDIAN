import { chmod, mkdir } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { migrations, schemaVersion } from "./schema";

export type Query = {
  query<T extends Record<string, unknown> = Record<string, unknown>>(sql: string, values?: unknown[]): Promise<{ rows: T[] }>;
  exec(sql: string): Promise<unknown>;
};
export type Database = Query & { transaction<T>(work: (tx: Query) => Promise<T>): Promise<T>; close(): Promise<void> };

// Multi-source reports should observe a single committed snapshot without blocking workspace writers.
export function readSnapshot<T>(db: Database, work: (tx: Query) => Promise<T>) {
  return db.transaction(async (tx) => {
    await tx.query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY");
    return work(tx);
  });
}

async function initialize(db: Database, shared: boolean) {
  try {
    await db.transaction(async (tx) => {
      if (shared) await tx.query("SELECT pg_advisory_xact_lock(741008193)");
      await tx.exec(`CREATE SCHEMA IF NOT EXISTS meridian;
        CREATE TABLE IF NOT EXISTS meridian.schema_versions (version integer PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now());`);
      const { rows } = await tx.query<{ version: number }>("SELECT version FROM meridian.schema_versions ORDER BY version DESC LIMIT 1");
      const current = rows[0]?.version ?? 0;
      if (current > schemaVersion) throw new Error("Unsupported Meridian schema version");
      for (const { version, sql } of migrations) {
        if (version <= current) continue;
        await tx.exec(sql);
        await tx.query("INSERT INTO meridian.schema_versions (version) VALUES ($1)", [version]);
      }
    });
    return db;
  } catch (error) { await db.close(); throw error; }
}

export async function embeddedDatabase(dataDir?: string): Promise<Database> {
  if (dataDir) {
    await mkdir(dirname(dataDir), { recursive: true, mode: 0o700 });
    await mkdir(dataDir, { recursive: true, mode: 0o700 });
    await chmod(dataDir, 0o700);
  }
  const { PGlite } = await import("@electric-sql/pglite");
  const client = new PGlite(dataDir);
  await client.waitReady;
  const db: Database = {
    query: (sql, values) => client.query(sql, values), exec: (sql) => client.exec(sql),
    transaction: (work) => client.transaction((tx) => work({ query: (sql, vals) => tx.query(sql, vals), exec: (sql) => tx.exec(sql) })),
    close: () => client.close(),
  };
  return initialize(db, false);
}

export async function postgresDatabase(connectionString: string): Promise<Database> {
  const { Pool } = await import("pg");
  const pool = new Pool({ connectionString, max: 8, connectionTimeoutMillis: 5000, statement_timeout: 12000 });
  pool.on("error", (error) => console.error("MERIDIAN: idle database connection error", error.name));
  const db: Database = {
    query: (sql, values) => pool.query(sql, values), exec: (sql) => pool.query(sql),
    async transaction(work) {
      const conn = await pool.connect();
      try {
        await conn.query("BEGIN");
        const result = await work({ query: (sql, values) => conn.query(sql, values), exec: (sql) => conn.query(sql) });
        await conn.query("COMMIT");
        return result;
      } catch (error) { await conn.query("ROLLBACK").catch(() => undefined); throw error; }
      finally { conn.release(); }
    },
    close: () => pool.end(),
  };
  return initialize(db, true);
}

export function backendAvailable() {
  return !!process.env.DATABASE_URL || process.env.MERIDIAN_DB_MODE === "embedded" || process.env.NODE_ENV === "development";
}
export function signupAllowed() {
  if (!backendAvailable()) return false;
  if (process.env.DATABASE_URL) return process.env.MERIDIAN_ALLOW_SIGNUP === "1";
  return process.env.MERIDIAN_ALLOW_SIGNUP !== "0";
}

// Hold a single embedded instance per server process, including during development refreshes.
const state = globalThis as typeof globalThis & { meridianDatabase?: Promise<Database> };
export function getDatabase() {
  if (!state.meridianDatabase) {
    if (!backendAvailable()) throw new Error("Meridian backend is not configured");
    const task = process.env.DATABASE_URL
      ? postgresDatabase(process.env.DATABASE_URL)
      : embeddedDatabase(resolve(/* turbopackIgnore: true */ process.env.MERIDIAN_DATA_DIR ?? ".local/meridian-db"));
    state.meridianDatabase = task.catch((error) => { delete state.meridianDatabase; throw error; });
  }
  return state.meridianDatabase;
}
