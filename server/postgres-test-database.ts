import type { Database, Query } from "./database";

/**
 * Admin-backed native test harness for legacy fixtures that mutate test-only schema objects.
 * It never initializes or upgrades the schema; the CI workflow applies migrations through
 * MERIDIAN_MIGRATION_DATABASE_URL before these tests run.
 */
export async function postgresTestDatabase(connectionString: string): Promise<Database> {
  const { Pool } = await import("pg");
  const pool = new Pool({ connectionString, max: 8, connectionTimeoutMillis: 5_000, statement_timeout: 12_000 });
  const query: Query = {
    query: (sql, values) => pool.query(sql, values),
    exec: (sql) => pool.query(sql),
  };
  return {
    ...query,
    async transaction<T>(work: (tx: Query) => Promise<T>) {
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        try {
          const result = await work({
            query: (sql, values) => client.query(sql, values),
            exec: (sql) => client.query(sql),
          });
          await client.query("COMMIT");
          return result;
        } catch (error) {
          await client.query("ROLLBACK").catch(() => undefined);
          throw error;
        }
      } finally {
        client.release();
      }
    },
    close: () => pool.end(),
  };
}
