import { hash } from "./auth";
import type { Query } from "./database";
import { inspectPilotConfig } from "./pilot-preflight";
import { isCurrentPilotSchema, pilotDatabaseClient, pilotDatabaseFacts } from "./pilot-preflight-db";
import { schemaVersion } from "./schema";

export const customerAccessRule = "MERIDIAN-CUSTOMER-ACCESS-1";
export type AccountAccessTarget = { workspaceId: string; accountId: string };
export type CustomerAccessAction = { action: "inspect" } | { action: "suspend"; confirmation: string };
const base = { rule: customerAccessRule, authorizesIntake: false } as const;
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
export const accessUuid = (value: unknown): value is string => typeof value === "string" && value.length === 36 && uuid.test(value);

export async function inspectAccountAccess(db: Pick<Query, "query">, { workspaceId, accountId }: AccountAccessTarget) {
  const { rows: [row] } = await db.query<{ suspended: boolean; activeSessions: number }>(`
    SELECT a.access_suspended_at IS NOT NULL AS suspended,
      (SELECT count(*)::int FROM meridian.sessions s WHERE s.account_id = a.id AND s.expires_at > now()) AS "activeSessions"
    FROM meridian.accounts a WHERE a.workspace_id = $1 AND a.id = $2`, [workspaceId, accountId]);
  return row ?? null;
}

/** Run only in a transaction. Login takes this same row lock before creating any session. */
export async function suspendAccountAccess(tx: Pick<Query, "query">, { workspaceId, accountId }: AccountAccessTarget) {
  const { rows: [row] } = await tx.query<{ suspended: boolean }>(`SELECT access_suspended_at IS NOT NULL AS suspended
    FROM meridian.accounts WHERE workspace_id = $1 AND id = $2 FOR UPDATE`, [workspaceId, accountId]);
  if (!row) return null;
  if (!row.suspended) await tx.query("UPDATE meridian.accounts SET access_suspended_at = now() WHERE workspace_id = $1 AND id = $2", [workspaceId, accountId]);
  const { rows: [result] } = await tx.query<{ removedSessions: number }>(`WITH removed AS (
    DELETE FROM meridian.sessions WHERE account_id = $1 RETURNING 1
  ) SELECT count(*)::int AS "removedSessions" FROM removed`, [accountId]);
  return { status: row.suspended ? "already_suspended" as const : "suspended" as const, removedSessions: result.removedSessions };
}

const blocked = (code: string) => ({ ...base, status: "blocked" as const, code });

/** Operator-only connection. Never initializes a database or uses a browser session to authorize a write. */
export async function runCustomerAccess(env: Readonly<Record<string, string | undefined>>, operation: CustomerAccessAction) {
  const workspaceId = env.MERIDIAN_ACCESS_WORKSPACE_ID, accountId = env.MERIDIAN_ACCESS_ACCOUNT_ID;
  if (!accessUuid(workspaceId) || !accessUuid(accountId)) return blocked("invalid_account_scope");
  const expect = env.MERIDIAN_CUSTOMER_UPLOADS === "1" ? "invite-only" : "closed";
  const { database: target, checks } = inspectPilotConfig(env, expect);
  if (!target || checks.some(({ state }) => state !== "pass")) return blocked("unsafe_pilot_configuration");
  const { host, port, database, user, tlsRequired, rootCAFile } = target;
  // The pin detects a changed selection, not the operator's approval or authority. Never include the password.
  const selectionSha256 = hash(JSON.stringify([customerAccessRule, schemaVersion, env.MERIDIAN_ORIGIN,
    host, port, database, user, tlsRequired, rootCAFile, workspaceId, accountId]));
  const inspection = operation.action === "inspect";
  if (!inspection && operation.confirmation !== selectionSha256) return blocked("confirmation_mismatch");
  const scope = { workspaceId, accountId };
  let client: Awaited<ReturnType<typeof pilotDatabaseClient>> | undefined;
  let committing = false;
  try {
    client = await pilotDatabaseClient(target, "meridian-customer-access");
    await client.connect();
    await client.query(inspection ? "BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY" : "BEGIN ISOLATION LEVEL READ COMMITTED READ WRITE");
    const facts = await pilotDatabaseFacts(client);
    if (facts.readOnly !== inspection || !facts.primary || !Number.isInteger(facts.major) || facts.major < 16 ||
      (tlsRequired && !facts.tls) || !facts.restrictedRole || !isCurrentPilotSchema(facts.versions)) return blocked("database_not_ready");
    if (inspection) {
      const current = await inspectAccountAccess(client, scope);
      if (!current) return blocked("account_scope_mismatch");
      await client.query("ROLLBACK");
      return { ...base, status: "inspected" as const, ...current, selectionSha256 };
    }
    const result = await suspendAccountAccess(client, scope);
    if (!result) return blocked("account_scope_mismatch");
    committing = true;
    const { command } = await client.query("COMMIT");
    if (command !== "COMMIT") return blocked("commit_unconfirmed");
    return { ...base, ...result };
  } catch {
    // Disconnect during COMMIT does not prove rollback; inspect the same authorized scope before retrying.
    return blocked(committing ? "commit_unconfirmed" : "database_operation_failed");
  } finally {
    // Disconnect also aborts a transaction that did not commit. Never log query or connection errors.
    await client?.end().catch(() => undefined);
  }
}
