import { isDeepStrictEqual } from "node:util";
import { accessUuid, type AccountAccessTarget } from "../server/customer-access";
import { integrationRlsTables } from "../server/schema-integration-rls";
import { requirePilot } from "./private-pilot-guard";

// Test-only ownership inventory for schema 16. No discovery-based deletes or operator entrypoint.
// Integration rows are witnessed but never removed: history is append-only, credentials are
// revoked through the vault, and v15 generation/refresh state is not workspace-purgeable.
// Children precede parents; the workspace/account links cannot be removed while their evidence exists.
const workspaceTables = [
  "review_meeting_events", "review_meeting_items", "review_meetings", "close_review_events", "close_reviews",
  "decision_trial_events", "decision_trials", "cash_focus", "cash_calendars", "purchase_events", "purchase_orders",
  "stock_plans", "case_events", "command_events", "ledger_events", "ledger_imports", "imports",
] as const;
const integrationTables = [
  "integration_record_history", "integration_records", "integration_checkpoints", "integration_sync_runs", "integration_connections",
  "integration_credentials", "integration_credential_refresh_leases",
] as const;
const removeFrom = [...workspaceTables, "sessions", "customer_invites", "auth_limits", "accounts", "workspaces"] as const;
const inventoryTables = [...removeFrom, ...integrationTables, "schema_versions" as const].sort();
const fixtureEmails = ["alpha@meridian-pilot.invalid", "beta@meridian-pilot.invalid", "suspended@meridian-pilot.invalid"] as const;
const subjectEmail = fixtureEmails[2];
const textArray = (values: readonly string[]) => `ARRAY[${values.map((v) => `'${v}'`).join(", ")}]::text[]`;
const digest = (text: string) => `encode(sha256(convert_to(${text}, 'UTF8')), 'hex')`;
const configure = "SET LOCAL search_path = pg_catalog, pg_temp; SET LOCAL TIME ZONE 'UTC'; SET LOCAL lock_timeout = '2s'; SET LOCAL statement_timeout = '8s';";
// Pin the reviewed FK graph, including incoming links from outside meridian. Names, column definitions
// and constraint flags (not OIDs) are used so the same inventory can be checked in every restore.
const foreignKeys = `SELECT jsonb_agg(jsonb_build_array(s.nspname, a.relname, t.nspname, b.relname,
    c.conname, pg_get_constraintdef(c.oid), c.convalidated)
    ORDER BY s.nspname COLLATE "C", a.relname COLLATE "C", c.conname COLLATE "C")::text
  FROM pg_constraint c JOIN pg_class a ON a.oid = c.conrelid JOIN pg_namespace s ON s.oid = a.relnamespace
  JOIN pg_class b ON b.oid = c.confrelid JOIN pg_namespace t ON t.oid = b.relnamespace
  WHERE c.contype = 'f' AND (s.nspname = 'meridian' OR t.nspname = 'meridian')`;
const schema15ForeignKeysSha256 = "1bf5008648945cde400904f823b4bf21331b3236825189f809dee1d9bc95dede";
const schemaVersions = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16] as const;
const expectedRlsTables = [...integrationRlsTables].sort();
const expectedWorkspacePolicy = "(workspace_id = (NULLIF(current_setting('meridian.workspace_id'::text, true), ''::text))::uuid)";
type LifecycleDatabase = "pilot_before" | "pilot_recovery";
export const guardCatalog = (database: LifecycleDatabase) => `DO $pilot_guard$ BEGIN
  IF current_database() IS DISTINCT FROM '${database}' OR
    EXISTS (SELECT 1 FROM pg_stat_activity WHERE datname = current_database() AND backend_type = 'client backend' AND pid <> pg_backend_pid()) OR
    (SELECT array_agg(c.relname::text ORDER BY c.relname::text COLLATE "C") FROM pg_class c
      JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'meridian' AND c.relkind IN ('r','p','f','v','m')) IS DISTINCT FROM ${textArray(inventoryTables)} OR
    (SELECT array_agg(version ORDER BY version) FROM meridian.schema_versions) IS DISTINCT FROM ARRAY[${schemaVersions.join(",")}] OR
    ${digest(`(${foreignKeys})`)} IS DISTINCT FROM '${schema15ForeignKeysSha256}' OR
    EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = 'meridian'
      AND (c.relkind IN ('p','f','v','m') OR
        c.relrowsecurity IS DISTINCT FROM (c.relname::text = ANY(${textArray(expectedRlsTables)}) ) OR
        c.relforcerowsecurity IS DISTINCT FROM (c.relname::text = ANY(${textArray(expectedRlsTables)}) ) OR
        c.relhassubclass OR c.relispartition OR c.relhasrules)) OR
    (SELECT array_agg(p.tablename::text ORDER BY p.tablename::text COLLATE "C") FROM pg_policies p
      WHERE p.schemaname = 'meridian') IS DISTINCT FROM ${textArray(expectedRlsTables)} OR
    EXISTS (SELECT 1 FROM pg_policies p WHERE p.schemaname = 'meridian' AND
      (p.policyname IS DISTINCT FROM 'meridian_workspace_isolation' OR p.permissive IS DISTINCT FROM 'PERMISSIVE' OR
        p.roles::text[] IS DISTINCT FROM ARRAY['public']::text[] OR p.cmd IS DISTINCT FROM 'ALL' OR
        p.qual IS DISTINCT FROM $expected_workspace_policy$${expectedWorkspacePolicy}$expected_workspace_policy$ OR
        p.with_check IS DISTINCT FROM $expected_workspace_policy$${expectedWorkspacePolicy}$expected_workspace_policy$)) OR
    (SELECT count(*) FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid
      JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = 'meridian' AND NOT t.tgisinternal) <> 1 OR
    NOT EXISTS (SELECT 1 FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid
      JOIN pg_namespace n ON n.oid = c.relnamespace JOIN pg_proc p ON p.oid = t.tgfoid
      JOIN pg_namespace pn ON pn.oid = p.pronamespace JOIN pg_language l ON l.oid = p.prolang
      WHERE n.nspname = 'meridian' AND c.relname = 'integration_record_history'
        AND t.tgname = 'meridian_integration_record_history_no_mutation' AND NOT t.tgisinternal
        AND t.tgtype = 27 AND t.tgenabled = 'O' AND t.tgconstraint = 0 AND t.tgqual IS NULL
        AND octet_length(t.tgargs) = 0 AND pn.nspname = 'meridian'
        AND p.proname = 'reject_integration_history_mutation' AND l.lanname = 'plpgsql'
        AND p.prosrc = E'\\nBEGIN\\n  RAISE EXCEPTION ''Integration record history is append-only'' USING ERRCODE = ''55000'';\\nEND;\\n'
        AND NOT p.prosecdef AND p.provolatile = 'v' AND p.prorettype = 'trigger'::regtype AND p.pronargs = 0)
  THEN RAISE EXCEPTION 'The disposable lifecycle needs the reviewed catalog and no other database clients'; END IF;
END $pilot_guard$;`;
const lock = `LOCK TABLE ${inventoryTables.map((name) => `meridian.${name}`).join(", ")} IN SHARE ROW EXCLUSIVE MODE;`;

function guardSubject(workspace: string, account: string) {
  return `DO $pilot_scope$ BEGIN
    IF (SELECT array_agg(email ORDER BY email COLLATE "C") FROM meridian.accounts) IS DISTINCT FROM ${textArray(fixtureEmails)} OR
      (SELECT count(*) FROM meridian.workspaces) <> 3 OR (SELECT count(DISTINCT workspace_id) FROM meridian.accounts) <> 3 OR
      NOT EXISTS (SELECT 1 FROM meridian.accounts WHERE id = ${account} AND workspace_id = ${workspace}
        AND email = '${subjectEmail}' AND access_suspended_at IS NOT NULL) OR
      (SELECT count(*) FROM meridian.auth_limits WHERE digest IN (${digest("'login-global'")}, ${digest("'signup-global'")})) <> 2
    THEN RAISE EXCEPTION 'The disposal target must be the sole suspended synthetic account in its workspace'; END IF;
  END $pilot_scope$;`;
}

type Table = typeof inventoryTables[number];
// The subject has one row per scoped table except the three two-revision histories. Integration
// rows are intentionally absent; the lifecycle must block rather than purge append-only history.
const subjectFixtureCounts: Partial<Record<Table, number>> = { schema_versions: 0,
  integration_connections: 0, integration_sync_runs: 0, integration_checkpoints: 0, integration_records: 0, integration_record_history: 0,
  integration_credentials: 0, integration_credential_refresh_leases: 0,
  close_review_events: 2, decision_trial_events: 2, review_meeting_events: 2 };
const integrationTableSet: ReadonlySet<string> = new Set(integrationTables);
type InventoryRow = { table_name: Table; selected_rows: number; other_rows: number; selected_proof: string; other_proof: string };
type RehearsalSql = (label: string, sql: string) => Promise<string>;
type LifecycleExercise = { kind: "seeded"; fixture: string } | { kind: "archive_replay" };
// The post-suspension archive predates the dependency fixtures and excludes sessions and invitations.
const subjectArchiveCounts: Partial<Record<Table, number>> = { workspaces: 1, accounts: 1,
  ledger_imports: 1, ledger_events: 1, auth_limits: 1 };

function lifecycleQueries(sql: RehearsalSql, scope: AccountAccessTarget, database: LifecycleDatabase) {
  requirePilot(accessUuid(scope.workspaceId) && accessUuid(scope.accountId), "The synthetic removal needs an exact account and workspace.");
  const workspace = `'${scope.workspaceId}'::uuid`, account = `'${scope.accountId}'::uuid`;
  function selected(table: Table) {
    switch (table) {
      case "workspaces": return `r.id = ${workspace}`;
      case "accounts": return `r.workspace_id = ${workspace} AND r.id = ${account}`;
      case "sessions": return `r.account_id = ${account}`;
      case "customer_invites": return `r.email = '${subjectEmail}'`;
      case "auth_limits": return `r.digest = ${digest(`'login:${subjectEmail}'`)}`;
      case "schema_versions": return "false";
      default: return `r.workspace_id = ${workspace}`;
    }
  }
  const owned = (condition: string) => `FILTER (WHERE ${condition})`;
  const rowDigest = (condition: string) => digest(`coalesce(jsonb_agg(row_value ORDER BY row_value COLLATE "C") ${owned(condition)}, '[]'::jsonb)::text`);
  const inventory = inventoryTables.map((table) => `SELECT '${table}' AS table_name,
      count(*) ${owned("is_selected")} AS selected_rows, count(*) ${owned("NOT is_selected")} AS other_rows,
      ${rowDigest("is_selected")} AS selected_proof, ${rowDigest("NOT is_selected")} AS other_proof
    FROM (SELECT (${selected(table)}) AS is_selected, to_jsonb(r)::text AS row_value FROM meridian.${table} r) AS comparison`).join("\nUNION ALL\n");
  const catalog = guardCatalog(database);
  const snapshot = async () => {
    const text = await sql("Inspect the reviewed synthetic lifecycle catalog and row witnesses", `BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;
      ${configure} ${catalog}
      SELECT json_agg(i ORDER BY i.table_name COLLATE "C") FROM (${inventory}) AS i;
      ROLLBACK;`);
    const rows = JSON.parse(text) as InventoryRow[];
    requirePilot(isDeepStrictEqual(rows.map(({ table_name }) => table_name), inventoryTables), "The lifecycle row witness inventory is incomplete.");
    return rows;
  };
  const prelude = `BEGIN; ${configure} ${lock} ${catalog} ${guardSubject(workspace, account)}`;

  function removalTransaction(finish: "ROLLBACK" | "COMMIT") {
    return `${prelude}
      CREATE TEMP TABLE pilot_lifecycle_before ON COMMIT DROP AS ${inventory};
      ${removeFrom.map((table) => `DELETE FROM meridian.${table} AS r WHERE ${selected(table)};`).join("\n")}
      DO $pilot_verify$ BEGIN
        IF EXISTS (SELECT 1 FROM (${inventory}) AS current JOIN pg_temp.pilot_lifecycle_before AS previous USING (table_name)
          WHERE current.selected_rows <> 0 OR
            (current.other_rows, current.other_proof) IS DISTINCT FROM (previous.other_rows, previous.other_proof))
        THEN RAISE EXCEPTION 'Removal cannot commit without zero scoped rows and unchanged unrelated evidence'; END IF;
      END $pilot_verify$;
      ${finish};`;
  }
  return { prelude, snapshot, removalTransaction };
}

/** Accepts only the runner's SQL adapter for its offline, disposable target. */
export async function rehearseLifecycle(sql: RehearsalSql, scope: AccountAccessTarget, exercise: LifecycleExercise) {
  const seeded = exercise.kind === "seeded";
  const { prelude, snapshot, removalTransaction } = lifecycleQueries(sql, scope, seeded ? "pilot_before" : "pilot_recovery");
  if (seeded) await sql("Seed the reviewed synthetic lifecycle catalog", `${prelude}\n${exercise.fixture}\nCOMMIT;`);
  const before = await snapshot();
  requirePilot(before.every((row) => seeded ?
    row.selected_rows === (subjectFixtureCounts[row.table_name] ?? 1) && (row.other_rows > 0 || integrationTableSet.has(row.table_name)) :
    row.selected_rows === (subjectArchiveCounts[row.table_name] ?? 0)),
  "The exact subject and table scope must match the reviewed synthetic fixture or archive cut.");
  await sql("Rehearse the synthetic removal with rollback", removalTransaction("ROLLBACK"));
  requirePilot(isDeepStrictEqual(await snapshot(), before), "Rollback must preserve the exact subject and unrelated rows.");
  await sql("Apply the verified synthetic removal to the disposable copy", removalTransaction("COMMIT"));
  const after = await snapshot();
  const unaffected = (rows: InventoryRow[]) => rows.map(({ table_name, other_rows, other_proof }) => ({ table_name, other_rows, other_proof }));
  requirePilot(after.every(({ selected_rows }) => selected_rows === 0) && isDeepStrictEqual(unaffected(after), unaffected(before)),
    "Only the selected synthetic workspace's records should be absent after the commit.");
  return { classifiedTables: before.length, removedFromTables: before.filter(({ selected_rows }) => selected_rows > 0).length,
    removedRows: before.reduce((total, row) => total + row.selected_rows, 0), remainingScopedRows: 0, rollbackVerified: true };
}

export async function verifyReplayedScope(sql: RehearsalSql, scope: AccountAccessTarget, phase: "before_https" | "after_rejected_logins") {
  const rows = await lifecycleQueries(sql, scope, "pilot_recovery").snapshot();
  // New denied logins can write one fresh email-scoped limiter bucket; they cannot restore workspace data.
  const freshBuckets = phase === "after_rejected_logins" ? 1 : 0;
  requirePilot(rows.every((row) => row.selected_rows === (row.table_name === "auth_limits" ? freshBuckets : 0)),
    phase === "before_https" ? "Recovery remains offline: records in the removed scope are still present." :
      "Only the fresh rejected-login bucket may exist for the removed workspace after the HTTPS checks.");
  return freshBuckets;
}
