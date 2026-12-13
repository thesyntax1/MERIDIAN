import type { SessionIdentity } from "../auth";
import type { Database, Query } from "../database";

const workspaceUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const databaseWorkspace = new WeakMap<object, string>();

/**
 * Bind integration-table access to a workspace obtained from the server-side session reader.
 * Pass the identity returned by `readSession` / `authorized`, never a body, query, or header value.
 * Every standalone query and transaction sets the context with SET LOCAL on its own transaction,
 * so a pooled PostgreSQL connection cannot retain the previous request's tenant context.
 */
export function integrationDatabaseForSession(db: Database, identity: SessionIdentity): Database {
  const workspaceId = identity?.workspace?.id;
  if (typeof workspaceId !== "string" || !workspaceUuid.test(workspaceId) || workspaceId !== workspaceId.toLowerCase()) {
    throw new Error("Invalid integration session workspace");
  }

  const existing = databaseWorkspace.get(db as object);
  if (existing !== undefined) {
    if (existing !== workspaceId) throw new Error("Integration database is already bound to another workspace");
    return db;
  }

  const inWorkspace = <T>(work: (tx: Query) => Promise<T>) => db.transaction(async (tx) => {
    await tx.query("SELECT pg_catalog.set_config('meridian.workspace_id', $1, true)", [workspaceId]);
    return work(tx);
  });
  const scoped: Database = {
    query: <T extends Record<string, unknown> = Record<string, unknown>>(sql: string, values?: unknown[]) =>
      inWorkspace((tx) => tx.query<T>(sql, values)),
    exec: (sql: string) => inWorkspace((tx) => tx.exec(sql)),
    transaction: <T>(work: (tx: Query) => Promise<T>) => inWorkspace(work),
    close: () => db.close(),
  };
  databaseWorkspace.set(scoped as object, workspaceId);
  return scoped;
}
