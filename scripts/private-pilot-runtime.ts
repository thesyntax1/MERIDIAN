import { execFile, spawn } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { once } from "node:events";
import { constants } from "node:fs";
import { access, appendFile, chmod, cp, mkdir, readFile, stat, unlink, writeFile } from "node:fs/promises";
import { request as httpRequest, type IncomingHttpHeaders } from "node:http";
import { createServer as httpsServer, request as httpsRequest } from "node:https";
import { createServer } from "node:net";
import { join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { isDeepStrictEqual, promisify } from "node:util";
import { accessUuid, customerAccessRule, type AccountAccessTarget } from "../server/customer-access";
import type { PilotAccessMode } from "../server/pilot-preflight";
import { schemaVersion } from "../server/schema";
import { PilotBlocked, PilotFailure, requirePilot } from "./private-pilot-guard";
import { rehearseLifecycle, verifyReplayedScope } from "./private-pilot-lifecycle";

const exec = promisify(execFile);
const host = "127.0.0.1", role = "meridian_pilot";
const next = "node_modules/next/dist/bin/next";
const pgTools = ["initdb", "postgres", "pg_ctl", "createdb", "psql", "pg_dump", "pg_restore"] as const;
const sources = ["app", "components", "fixtures", "lib", "public", "scripts", "server", "next.config.ts", "package.json", "package-lock.json", "tsconfig.json"];

// Do not carry .env, DATABASE_URL, PG*, npm hooks, public-host flags, or the operator's home into the rehearsal.
const baseEnv = (): NodeJS.ProcessEnv => ({ PATH: process.env.PATH ?? "", LANG: "C", LC_ALL: "C", NODE_ENV: "production" });
const safeDiagnosticEnvKey = /(?:PASSWORD|PASSWD|TOKEN|SECRET|API[_-]?KEY|DATABASE_URL|CONNECTION|CREDENTIAL|AUTHORIZATION|COOKIE|(?:^|_)URL$)/i;
const maxDiagnosticLength = 320;
export function safeStderrDetail(stderr: unknown, env: Readonly<Record<string, string | undefined>>) {
  if (typeof stderr !== "string" || !stderr.trim()) return "";
  let text = stderr.replace(/\u001b\[[0-?]*[ -/]*[@-~]/g, "");
  for (const [name, value] of Object.entries(env)) {
    if (value && (safeDiagnosticEnvKey.test(name) || /^(?:HOME|TMPDIR|TMP|TEMP)$/i.test(name))) {
      text = text.split(value).join("[redacted]");
    }
  }
  const candidate = text.split(/\r?\n/).map((line) => line.trim()).find((line) =>
    /^(?:ERROR|FATAL|PANIC):\s*/i.test(line) ||
    /^(?:psql|postgres|pg_ctl|initdb|createdb|pg_dump|pg_restore):\s*(?:error|fatal|panic):\s*/i.test(line) ||
    /^pg_ctl:\s+could not (?:start|stop) server\b/i.test(line));
  if (!candidate) return "";
  if (/\b(?:password authentication failed|authentication failed|no password supplied|SASL authentication failed)\b/i.test(candidate)) {
    return "Database authentication failed.";
  }
  if (/\b(?:connection to server|could not connect|connection refused|connection timed out|network is unreachable|server closed the connection|could not translate host name|postgres(?:ql)?:\/\/)/i.test(candidate) ||
    (/^psql:\s*error:/i.test(candidate) && /\b(?:host|port|socket|ssl|network)\b/i.test(candidate)) ||
    (/\bconnection\b/i.test(candidate) && /\b(?:host|server|port|address|socket|network|ssl|timeout)\b/i.test(candidate))) {
    return "Database connection failed.";
  }
  const detail = candidate
    .replace(/\b(?:postgres(?:ql)?|mysql|redis|mongodb(?:\+srv)?):\/\/[^\s"'<>]+/gi, "[connection redacted]")
    .replace(/\b(?:https?|wss?):\/\/[^\s"'<>]+/gi, "[URL redacted]")
    .replace(/\bBearer\s+[A-Za-z0-9._~+/-]+=*/gi, "Bearer [redacted]")
    .replace(/\b([\w-]*(?:password|passwd|pwd|token|secret|api[_-]?key|credential|authorization|cookie))\b\s*(?:=|:)\s*(?:"[^"]*"|'[^']*'|[^\s,;]+)/gi, (_match, name: string) => `${name}=[redacted]`)
    .replace(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi, "[email redacted]")
    .replace(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi, "[identifier redacted]")
    .replace(/\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\b/g, "[token redacted]")
    .replace(/\b(?:\d{1,3}\.){3}\d{1,3}\b/g, "[address redacted]")
    .replace(/\bport\s+\d+\b/gi, "port [redacted]")
    .replace(/"[^"\r\n]*"/g, '"[redacted]"')
    .replace(/'[^'\r\n]*'/g, "'[redacted]'")
    .replace(/\b[A-Za-z0-9_-]{32,}\b/g, "[value redacted]")
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return detail.slice(0, maxDiagnosticLength);
}
async function command(label: string, file: string, args: string[], options: { env: NodeJS.ProcessEnv; cwd?: string; signal?: AbortSignal; timeout?: number }, expectedExit = 0) {
  try {
    const { stdout } = await exec(file, args, { timeout: 45_000, maxBuffer: 2_000_000, ...options });
    if (expectedExit === 0) return stdout;
  } catch (error) {
    // Never print child arguments, stdout, raw logs, invitations, or unfiltered error messages.
    const failure = error as { code?: string | number; stdout?: string; stderr?: string };
    if (failure.code === expectedExit && typeof failure.stdout === "string") return failure.stdout;
    if (failure.code === "ENOENT") throw new PilotFailure(`${label}: executable not found. See the private pilot prerequisites.`);
    const detail = safeStderrDetail(failure.stderr, options.env);
    throw new PilotFailure(`${label} failed${options.signal?.aborted ? " (interrupted)" : ""}.${detail ? ` Diagnostic: ${detail}` : ""}`);
  }
  throw new PilotFailure(`${label}: expected exit status ${expectedExit}, got 0.`);
}

export async function pilotTools(signal: AbortSignal) {
  requirePilot(process.platform === "linux" || process.platform === "darwin", "Run on Linux or macOS (Windows users can use WSL).");
  requirePilot(process.getuid?.() !== 0, "Run the pilot as a normal user, not root.");
  requirePilot(Number(process.versions.node.split(".")[0]) >= 22, "Node.js 22 or newer is required.");
  const env = baseEnv();
  let directory = process.env.MERIDIAN_PILOT_PG_BIN;
  if (!directory) {
    const found = await command("Locate PostgreSQL", "pg_config", ["--bindir"], { env, signal }).catch(() => "");
    if (found.trim()) directory = found.trim();
  }
  const pg = (name: typeof pgTools[number]) => directory ? resolve(directory, name) : name;
  await command("Check OpenSSL", "openssl", ["version"], { env, signal });
  let postgres = "";
  for (const name of pgTools) {
    const version = (await command(`Check PostgreSQL ${name}`, pg(name), ["--version"], { env, signal })).trim();
    if (name === "postgres") postgres = version;
  }
  requirePilot(Number(/^postgres \(PostgreSQL\) (\d+)/.exec(postgres)?.[1]) >= 16, "PostgreSQL 16 or newer is required for the private pilot.");
  return { pg, postgres };
}

type ArchiveCut = "before" | "after";
type Postgres = Readonly<{ kind: "source" | ArchiveCut | "retained" | "recovery"; port: number; password: string; database: string;
  url: string; migrationUrl: string; runtimeUrl: string; stop: () => Promise<void> }>;
export type SyntheticSuspensionDecision = Readonly<AccountAccessTarget & { sourceSelectionSha256: string }>;
type Reply = { status: number; headers: IncomingHttpHeaders; text: string };
type Request = { payload?: object; cookie?: string; workspace?: string; origin?: string };
type SyntheticAccessWitness = { suspended: boolean; sessions: number; ledgerHead: number; ledgerEvents: number; evidenceSha256: string; accountSha256: string };
export type PilotApp = {
  request: (path: string, options?: Request) => Promise<Reply>;
  invite: (email: string, name: string) => Promise<string>;
  readSyntheticAccessWitness: (workspace: string) => Promise<SyntheticAccessWitness>;
  suspendSyntheticAccount: (workspace: string, otherWorkspace: string) => Promise<SyntheticSuspensionDecision>;
  stop: () => Promise<void>;
};

type Cleanup = (stop: () => Promise<void>) => void;
async function freePort() {
  const lease = createServer().listen(0, host);
  await once(lease, "listening");
  const address = lease.address();
  await new Promise<void>((done, fail) => lease.close((err) => err ? fail(err) : done()));
  requirePilot(address && typeof address === "object", "Could not lease a loopback port.");
  return address.port;
}
const elapsedMs = (start: number) => Math.round(performance.now() - start);
const sha256 = (value: string | Buffer) => createHash("sha256").update(value).digest("hex");
// A canonical fixture record. These bytes are not a signature, approval, or real recovery procedure.
const removalRecord = ({ workspaceId, accountId }: AccountAccessTarget, archiveSha256: string) =>
  JSON.stringify({ rule: "MERIDIAN-SYNTHETIC-REMOVAL-1", schemaVersion, workspaceId, accountId, archiveSha256 }) + "\n";

export async function privatePilotRuntime(root: string, work: string, tools: Awaited<ReturnType<typeof pilotTools>>, signal: AbortSignal, defer: Cleanup) {
  const app = join(work, "app"), home = join(work, "home");
  await mkdir(app); await mkdir(home);
  const env = { ...baseEnv(), HOME: home, TMPDIR: work, NEXT_TELEMETRY_DISABLED: "1" };
  const run = (label: string, file: string, args: string[], extra: Record<string, string> = {}, expectedExit = 0) =>
    command(label, file, args, { env: { ...env, ...extra }, cwd: app, signal }, expectedExit);
  requirePilot(await access(join(root, next), constants.R_OK).then(() => true, () => false), "Run npm ci before the private pilot rehearsal.");
  for (const name of [...sources, "node_modules"]) {
    signal.throwIfAborted();
    await cp(join(root, name), join(app, name), { recursive: true, verbatimSymlinks: true, mode: constants.COPYFILE_FICLONE });
  }
  const keyPath = join(work, "loopback.key"), certPath = join(work, "loopback.pem"), config = join(work, "openssl.cnf");
  await writeFile(config, `[req]\nprompt=no\ndistinguished_name=subject\nx509_extensions=endpoint\n[subject]\nCN=Meridian synthetic pilot\n[endpoint]\nsubjectAltName=IP:${host}\nextendedKeyUsage=serverAuth\n`, { mode: 0o600 });
  await run("Create temporary loopback certificate", "openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "1", "-config", config, "-keyout", keyPath, "-out", certPath]);
  await chmod(keyPath, 0o600);
  const [key, cert] = await Promise.all([readFile(keyPath), readFile(certPath)]);
  const pgArgs = (pg: Postgres) => ["--host", host, "--port", String(pg.port), "--username", role, "--no-password"];
  const pgEnv = (pg: Postgres) => ({ PGPASSWORD: pg.password, PGSSLMODE: "disable", PGCONNECT_TIMEOUT: "5" });
  const clusters = new Map<Postgres["kind"], Postgres>();
  const archives = new Map<ArchiveCut, { bytes: number; dumpMs: number; sha256: string }>();
  const restored = new WeakMap<Postgres, { cut: ArchiveCut; sha256: string }>();
  const reconciled = new WeakSet<Postgres>(), serving = new WeakSet<Postgres>();
  let disposal: "not_started" | "offline" | "verified" = "not_started";
  let removalReplay: "pending" | "applying" | "verified" = "pending";
  // Stand-in for an independently reviewed operations record. Never read it from either archive.
  let recordedSuspension: { decision: SyntheticSuspensionDecision; witness: SyntheticAccessWitness } | undefined;
  async function cluster(name: Postgres["kind"]): Promise<Postgres> {
    requirePilot(!clusters.has(name), "Each rehearsal cluster must be created only once.");
    const data = join(work, `pg-${name}`), pwFile = join(work, `${name}.pw`);
    const password = randomBytes(24).toString("hex");
    const migrationPassword = randomBytes(32).toString("base64url");
    const runtimePassword = randomBytes(32).toString("base64url");
    const db = `pilot_${name}`;
    await writeFile(pwFile, `${password}\n`, { mode: 0o600, flag: "wx" });
    await run(`Initialize ${name} PostgreSQL`, tools.pg("initdb"), ["--pgdata", data, "--username", role, "--pwfile", pwFile, "--auth=scram-sha-256", "--encoding=UTF8", "--no-locale"]);
    await unlink(pwFile);
    const port = await freePort();
    await appendFile(join(data, "postgresql.conf"), `\nlisten_addresses = '${host}'\nport = ${port}\nunix_socket_directories = ''\n`);
    const url = `postgresql://${role}:${password}@${host}:${port}/${db}?sslmode=disable`;
    const migrationUrl = new URL(url); migrationUrl.username = "meridian_migrator"; migrationUrl.password = migrationPassword;
    const runtimeUrl = new URL(url); runtimeUrl.username = "meridian_runtime"; runtimeUrl.password = runtimePassword;
    const pg: Postgres = Object.freeze({ kind: name, port, password, database: db, url,
      migrationUrl: migrationUrl.toString(), runtimeUrl: runtimeUrl.toString(), stop: async () => {
      // Only ever stop a server from the unique data directory created above.
      try { await access(join(data, "postmaster.pid")); }
      catch (err) { if ((err as NodeJS.ErrnoException).code === "ENOENT") return; throw err; }
      await command(`Stop ${name} PostgreSQL`, tools.pg("pg_ctl"), ["stop", "-D", data, "-m", "fast", "-w", "-t", "15"], { env, cwd: app, timeout: 20_000 });
    } });
    defer(pg.stop);
    await run(`Start ${name} PostgreSQL`, tools.pg("pg_ctl"), ["start", "-D", data, "-l", join(work, `pg-${name}.log`), "-w", "-t", "25"]);
    await run(`Create ${name} database`, tools.pg("createdb"), [...pgArgs(pg), "--template=template0", db], pgEnv(pg));
    const roleFile = join(work, `${name}-database-roles.sql`);
    await writeFile(roleFile, `CREATE ROLE meridian_schema_owner NOLOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOREPLICATION NOINHERIT;
CREATE ROLE meridian_migrator LOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOREPLICATION NOINHERIT PASSWORD '${migrationPassword}';
CREATE ROLE meridian_runtime LOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOREPLICATION NOINHERIT PASSWORD '${runtimePassword}';
GRANT meridian_schema_owner TO meridian_migrator WITH INHERIT FALSE, SET TRUE;
GRANT CONNECT ON DATABASE ${db} TO meridian_migrator, meridian_runtime;
GRANT CREATE ON DATABASE ${db} TO meridian_schema_owner;
CREATE SCHEMA meridian AUTHORIZATION meridian_schema_owner;
GRANT USAGE ON SCHEMA meridian TO meridian_runtime;\n`, { mode: 0o600, flag: "wx" });
    try { await psql(pg, `Provision ${name} migration and runtime roles`, ["--single-transaction", "--file", roleFile]); }
    finally { await unlink(roleFile); }
    await run(`Migrate ${name} with the migration identity`, process.execPath,
      [join(app, "node_modules/tsx/dist/cli.mjs"), "scripts/migrate-database.ts"], { MERIDIAN_MIGRATION_DATABASE_URL: pg.migrationUrl });
    clusters.set(name, pg);
    return pg;
  }
  const psql = (pg: Postgres, label: string, args: string[]) => run(label, tools.pg("psql"),
    [...pgArgs(pg), "--dbname", pg.database, "-X", "-qAt", "--set=ON_ERROR_STOP=1", ...args], pgEnv(pg));
  const lifecycleSql = (pg: Postgres) => (label: string, sql: string) => psql(pg, label, ["--command", sql]);
  // Only the rehearsal's own cluster is inspected. The operator command never reads the ledger.
  async function readSyntheticAccessWitness(pg: Postgres, workspaceId: string, accountId?: string): Promise<SyntheticAccessWitness> {
    requirePilot(accessUuid(workspaceId) && (accountId === undefined || accessUuid(accountId)), "The synthetic access witness needs an exact scope.");
    const account = accountId === undefined ? "" : ` AND a.id = '${accountId}'::uuid`;
    const raw = await psql(pg, "Read synthetic suspension and ledger witness", ["--command", `
      BEGIN READ ONLY;
      SELECT json_build_object('suspended', a.access_suspended_at IS NOT NULL,
        'sessions', (SELECT count(*) FROM meridian.sessions WHERE account_id = a.id),
        'ledgerHead', imports.head, 'ledgerEvents', events.total,
        'accountSha256', encode(sha256(convert_to((to_jsonb(a) - 'access_suspended_at')::text, 'UTF8')), 'hex'),
        'evidenceSha256', encode(sha256(convert_to(jsonb_build_array(imports.proof, events.proof)::text, 'UTF8')), 'hex'))
      FROM meridian.accounts a
      CROSS JOIN LATERAL (SELECT COALESCE(max(i.version), 0) AS head, jsonb_agg(to_jsonb(i) ORDER BY i.version) AS proof
        FROM meridian.ledger_imports i WHERE i.workspace_id = a.workspace_id) imports
      CROSS JOIN LATERAL (SELECT count(*) AS total, jsonb_agg(to_jsonb(e) ORDER BY e.kind, e.channel, e.event_id) AS proof
        FROM meridian.ledger_events e WHERE e.workspace_id = a.workspace_id) events
      WHERE a.workspace_id = '${workspaceId}'::uuid${account};
      ROLLBACK;`]);
    requirePilot(raw.trim().split("\n").length === 1 && raw.trim().startsWith("{"), "Missing or duplicate synthetic account witness.");
    return JSON.parse(raw) as SyntheticAccessWitness;
  }
  async function scopedAccessCli(pg: Postgres, appEnv: Record<string, string>, { workspaceId, accountId }: AccountAccessTarget) {
    const operator = "meridian_pilot_access", password = randomBytes(24).toString("hex");
    const roleFile = join(work, "synthetic-access-role.sql");
    await writeFile(roleFile, `CREATE ROLE ${operator} LOGIN PASSWORD '${password}';
GRANT USAGE ON SCHEMA meridian TO ${operator};
GRANT SELECT ON meridian.schema_versions TO ${operator};
GRANT SELECT (id, workspace_id, access_suspended_at), UPDATE (access_suspended_at) ON meridian.accounts TO ${operator};
GRANT SELECT (account_id, expires_at), DELETE ON meridian.sessions TO ${operator};\n`, { mode: 0o600, flag: "wx" });
    try { await psql(pg, "Provision the limited synthetic operator", ["--single-transaction", "--file", roleFile]); }
    finally { await unlink(roleFile); }
    const restricted = await psql(pg, "Check synthetic operator grants", ["--command", `SELECT NOT (
      has_column_privilege('${operator}', 'meridian.accounts', 'password_hash', 'SELECT') OR
      has_table_privilege('${operator}', 'meridian.accounts', 'DELETE') OR
      has_table_privilege('${operator}', 'meridian.ledger_events', 'SELECT, INSERT, UPDATE, DELETE') OR
      has_table_privilege('${operator}', 'meridian.ledger_imports', 'SELECT, INSERT, UPDATE, DELETE'));`]);
    requirePilot(restricted.trim() === "t", "The synthetic operator must not read password hashes or access financial rows.");
    const operatorUrl = `postgresql://${operator}:${password}@${host}:${pg.port}/${pg.database}?sslmode=disable`;
    return async (args: readonly string[], { selectedWorkspace = workspaceId, owner = false, exit = 0 } = {}) => {
      const raw = await run("Check the scoped synthetic account", process.execPath,
        [join(app, "node_modules/tsx/dist/cli.mjs"), "scripts/customer-access.ts", ...args], {
          ...appEnv, DATABASE_URL: owner ? pg.url : operatorUrl, MERIDIAN_ACCESS_WORKSPACE_ID: selectedWorkspace, MERIDIAN_ACCESS_ACCOUNT_ID: accountId,
        }, exit);
      const result = JSON.parse(raw) as Record<string, unknown>;
      requirePilot(result.rule === customerAccessRule && result.authorizesIntake === false &&
        ![workspaceId, selectedWorkspace, accountId, password, pg.password, appEnv.MERIDIAN_ORIGIN].some((value) => raw.includes(value)),
        "The account access command did not return a redacted report.");
      return result;
    };
  }
  type AccessCli = Awaited<ReturnType<typeof scopedAccessCli>>;
  async function inspectActiveAccount(access: AccessCli, expectedSessions: number) {
    const inspected = await access(["inspect"]), pin = inspected.selectionSha256;
    requirePilot(inspected.status === "inspected" && inspected.suspended === false && inspected.activeSessions === expectedSessions &&
      typeof pin === "string" && /^[a-f0-9]{64}$/.test(pin), "The exact synthetic account did not match its expected active state.");
    return pin;
  }
  async function applySuspension(access: AccessCli, pin: string, expectedSessions: number) {
    const confirm = ["suspend", "--confirm", pin];
    const applied = await access(confirm);
    requirePilot(applied.status === "suspended" && applied.removedSessions === expectedSessions, "Suspension did not remove exactly the target sessions.");
    const replay = await access(confirm);
    requirePilot(replay.status === "already_suspended" && replay.removedSessions === 0, "Suspension replay was not idempotent.");
    const verified = await access(["inspect"]);
    requirePilot(verified.status === "inspected" && verified.suspended === true && verified.activeSessions === 0 && verified.selectionSha256 === pin,
      "Post-operation inspection did not confirm the exact suspension.");
  }
  async function suspendSyntheticAccount(pg: Postgres, appEnv: Record<string, string>, workspaceId: string, otherWorkspaceId: string) {
    requirePilot(pg === clusters.get("source") && archives.has("before") && !recordedSuspension &&
      accessUuid(workspaceId) && accessUuid(otherWorkspaceId) && otherWorkspaceId !== workspaceId,
      "Suspension needs the pre-suspension archive and two distinct source workspaces.");
    const accountId = (await psql(pg, "Locate the synthetic account", ["--command",
      `SELECT id FROM meridian.accounts WHERE workspace_id = '${workspaceId}'::uuid`])).trim();
    requirePilot(accessUuid(accountId), "Could not locate exactly one synthetic account.");
    const witness = await readSyntheticAccessWitness(pg, workspaceId, accountId);
    const access = await scopedAccessCli(pg, appEnv, { workspaceId, accountId });
    const pin = await inspectActiveAccount(access, 2);
    const crossed = { selectedWorkspace: otherWorkspaceId, exit: 1 };
    for (const [operation, options, code] of [
      [["inspect"], crossed, "account_scope_mismatch"], [["suspend", "--confirm", pin], crossed, "confirmation_mismatch"],
      [["inspect"], { owner: true, exit: 1 }, "database_not_ready"],
    ] as const) {
      const denied = await access(operation, options);
      requirePilot(denied.status === "blocked" && denied.code === code, "The account access command did not reject an unsafe selection or role.");
    }
    await applySuspension(access, pin, 2);
    const decision = Object.freeze({ workspaceId, accountId, sourceSelectionSha256: pin });
    recordedSuspension = { decision, witness };
    return decision;
  }
  async function reapplyOlderSuspension(pg: Postgres, decision?: SyntheticSuspensionDecision) {
    requirePilot(pg === clusters.get("before") && restored.has(pg) && !reconciled.has(pg), "Reapplication requires the quarantined pre-suspension restore.");
    if (!decision || !recordedSuspension) throw new PilotBlocked("missing_decision", "The independently retained suspension decision is missing.");
    if (!isDeepStrictEqual(decision, recordedSuspension.decision)) {
      throw new PilotBlocked("decision_mismatch", "The submitted suspension decision does not match the recorded source decision.");
    }
    const { workspaceId, accountId } = decision;
    const before = await readSyntheticAccessWitness(pg, workspaceId, accountId);
    requirePilot(isDeepStrictEqual(before, { ...recordedSuspension.witness, suspended: false, sessions: 0 }),
      "The older archive must have the same ledger but still lack the suspension and contain no sessions for this account.");
    // The CLI needs a syntactically valid HTTPS origin, but makes no HTTP request. No web listener exists here.
    const offlineEnv = { MERIDIAN_ORIGIN: `https://${host}`, MERIDIAN_ALLOW_SIGNUP: "0", MERIDIAN_CUSTOMER_UPLOADS: "0", MERIDIAN_PREVIEW_SITE: "0" };
    const access = await scopedAccessCli(pg, offlineEnv, decision);
    const pin = await inspectActiveAccount(access, 0);
    const stale = await access(["suspend", "--confirm", decision.sourceSelectionSha256], { exit: 1 });
    requirePilot(stale.status === "blocked" && stale.code === "confirmation_mismatch", "The source selection must not confirm a restored target.");
    await applySuspension(access, pin, 0);
    requirePilot(isDeepStrictEqual(await readSyntheticAccessWitness(pg, workspaceId, accountId), { ...before, suspended: true }),
      "The offline reapplication must set the suspension without changing the restored financial witnesses.");
    await verifyGrantPresence(pg, "restored");
    reconciled.add(pg);
  }
  async function privateApp(pg: Postgres, mode: PilotAccessMode = "invite-only"): Promise<PilotApp> {
    requirePilot(clusters.get(pg.kind) === pg && (pg.kind === "source" || restored.has(pg)), "Only a verified rehearsal cluster can start the web stack.");
    if (pg.kind === "before" && !reconciled.has(pg)) {
      throw new PilotBlocked("quarantined", "The pre-suspension restore must remain offline until the exact suspension is reapplied.");
    }
    if (pg.kind === "retained" || (pg.kind === "before" && disposal === "offline")) {
      throw new PilotBlocked("quarantined", "Only an offline connection is allowed to this synthetic lifecycle copy.");
    }
    if (pg.kind === "recovery") {
      if (removalReplay !== "verified" || !recordedSuspension) {
        throw new PilotBlocked("quarantined", "Recovery remains offline until the separately recorded removal has been reapplied and verified.");
      }
      // Do not trust the state flag alone; recheck current rows before opening either listener.
      await verifyReplayedScope(lifecycleSql(pg), recordedSuspension.decision, "before_https");
    }
    requirePilot(!serving.has(pg), "Stop the rehearsal web stack before replacing it.");
    serving.add(pg);
    let port: number | undefined;
    // TLS terminates only on the loopback socket. No caller-controlled upstream or forwarded host.
    const front = httpsServer({ key, cert, minVersion: "TLSv1.2" }, (req, res) => {
      const address = front.address();
      if (!port || !address || typeof address === "string") { res.writeHead(503).end(); return; }
      const expected = `${host}:${address.port}`;
      if (req.headers.host !== expected) { res.writeHead(421).end(); return; }
      const upstream = httpRequest({ hostname: host, port, path: req.url, method: req.method, headers: {
        ...req.headers, host: expected, "x-forwarded-host": expected, "x-forwarded-proto": "https", "x-forwarded-port": String(address.port), "x-forwarded-for": host,
      } }, (response) => { res.writeHead(response.statusCode ?? 502, response.headers); response.pipe(res); });
      upstream.on("error", () => { if (!res.headersSent) res.writeHead(502); res.end(); });
      res.on("close", () => upstream.destroy()); req.pipe(upstream);
    });
    front.listen(0, host);
    await once(front, "listening");
    let frontClosed = false;
    async function stopFront() {
      if (frontClosed) return;
      await new Promise<void>((done) => { front.close(() => done()); front.closeAllConnections(); });
      frontClosed = true;
    }
    defer(stopFront);
    const address = front.address();
    requirePilot(address && typeof address === "object", "Could not open the private loopback endpoint.");
    port = await freePort(); // Lease only after the HTTPS server's port is occupied.
    const origin = `https://${host}:${address.port}`;
    const appEnv = { DATABASE_URL: pg.runtimeUrl, MERIDIAN_ORIGIN: origin, MERIDIAN_ALLOW_SIGNUP: "0",
      MERIDIAN_CUSTOMER_UPLOADS: mode === "closed" ? "0" : "1", MERIDIAN_PREVIEW_SITE: "0" };
    const child = spawn(process.execPath, [join(app, next), "start", "-H", host, "-p", String(port)], { env: { ...env, ...appEnv }, cwd: app, stdio: "ignore" });
    let ended = false;
    const exit = new Promise<void>((done) => {
      const finish = () => { ended = true; done(); };
      child.once("exit", finish); child.once("error", finish);
    });
    let stopped = false;
    async function stop() {
      if (stopped) return;
      await stopFront();
      if (!ended) {
        child.kill("SIGTERM");
        if (!await Promise.race([exit.then(() => true), delay(4_000, false, { ref: false })])) child.kill("SIGKILL");
        requirePilot(await Promise.race([exit.then(() => true), delay(4_000, false, { ref: false })]), "Could not stop the isolated Next.js process.");
      }
      stopped = true;
      serving.delete(pg);
    }
    defer(stop);
    const request = (path: string, options: Request = {}): Promise<Reply> => new Promise((done, fail) => {
      const url = new URL(path, origin), { payload, cookie, workspace } = options;
      requirePilot(url.origin === origin, "The pilot only makes requests to its own loopback endpoint.");
      const data = payload ? JSON.stringify(payload) : undefined;
      const req = httpsRequest(url, { method: payload ? "POST" : "GET", ca: cert, rejectUnauthorized: true, agent: false,
        signal: AbortSignal.any([signal, AbortSignal.timeout(10_000)]), headers: {
          ...(data && { "content-type": "application/json", "content-length": Buffer.byteLength(data), origin: options.origin ?? origin, "sec-fetch-site": "same-origin" }),
          ...(cookie && { cookie }), ...(workspace && { "x-meridian-workspace": workspace }),
        } }, (response) => {
        let size = 0; const chunks: Buffer[] = [];
        response.on("data", (chunk: Buffer) => {
          size += chunk.byteLength;
          if (size > 2_000_000) req.destroy(new PilotFailure("Unexpectedly large response in the synthetic rehearsal."));
          else chunks.push(chunk);
        });
        response.on("error", fail);
        response.on("end", () => done({ status: response.statusCode ?? 0, headers: response.headers, text: Buffer.concat(chunks).toString("utf8") }));
      });
      req.on("error", fail); req.end(data);
    });
    const until = performance.now() + 30_000;
    while (!ended && performance.now() < until) {
      signal.throwIfAborted();
      const ready = await request("/api/customer/session").catch(() => null);
      if (ready?.status === 200) return { request, stop,
        readSyntheticAccessWitness: (workspace) => readSyntheticAccessWitness(pg, workspace),
        suspendSyntheticAccount: (workspace, other) => suspendSyntheticAccount(pg, appEnv, workspace, other), invite: async (email, name) => {
        const text = await run("Issue synthetic invitation", process.execPath, [join(app, "node_modules/tsx/dist/cli.mjs"), "scripts/customer-invite.ts", "issue", email, name], appEnv);
        const code = /Private invitation code: ([A-Za-z0-9_-]{43})\r?\n/.exec(text)?.[1];
        requirePilot(code, "The invitation tool did not return a one-use code.");
        return code;
      } };
      await delay(120, undefined, { signal });
    }
    throw new PilotFailure("The isolated HTTPS application did not become ready.");
  }
  async function build() {
    const deadline = AbortSignal.any([signal, AbortSignal.timeout(240_000)]);
    deadline.throwIfAborted();
    // A killed Next build can leave workers writing to .next after its leader exits. Own the process group.
    const child = spawn(process.execPath, [join(app, next), "build"], { cwd: app, env, detached: true, stdio: "ignore" });
    function killGroup() {
      if (!child.pid) return;
      try { process.kill(-child.pid, "SIGKILL"); }
      catch (error) { if ((error as NodeJS.ErrnoException).code !== "ESRCH") throw error; }
    }
    const result = new Promise<{ code: number | null; reason: string }>((done) => {
      child.once("exit", (code, termination) => done({ code, reason: termination ?? `exit ${code}` }));
      child.once("error", () => done({ code: null, reason: "could not start" }));
    });
    deadline.addEventListener("abort", killGroup, { once: true });
    if (deadline.aborted) killGroup();
    const { code, reason } = await result;
    deadline.removeEventListener("abort", killGroup);
    if (code !== 0 || deadline.aborted) {
      killGroup();
      throw new PilotFailure(`Build the isolated Next.js application failed (${reason}). Run npm run check for source diagnostics.`);
    }
  }
  async function verifyGrantPresence(pg: Postgres, mode: "source" | "restored") {
    const live = mode === "source";
    const grants = await psql(pg, "Check synthetic session and invitation rows", ["--command", `
      BEGIN READ ONLY;
      SELECT EXISTS (SELECT 1 FROM meridian.sessions ${live ? "WHERE expires_at > now()" : ""}),
        EXISTS (SELECT 1 FROM meridian.customer_invites ${live ? "WHERE used_at IS NULL AND revoked_at IS NULL AND expires_at > now()" : ""});
      ROLLBACK;`]);
    requirePilot(grants.trim() === (live ? "t|t" : "f|f"), live ?
      "Both source archives must have a live session and a usable invitation as witnesses." :
      "Recovery remains offline: the restored session and invitation tables must both be empty.");
  }
  const archivePath = (cut: ArchiveCut) => join(work, `synthetic-pilot-${cut}.dump`);
  const sha256File = async (path: string) => sha256(await readFile(path));
  const removalRecordPath = join(work, "synthetic-removal-record.json");
  let removalRecordSha256: string | undefined;
  // A small real report returned to a synthetic account, stored independently of all PostgreSQL copies.
  const exportPath = join(work, "synthetic-returned-evidence.csv");
  let returnedCsvSha256: string | undefined;
  async function keepReturnedCsv(pg: Postgres, csv: string) {
    requirePilot(pg === clusters.get("source") && !archives.has("before") && !returnedCsvSha256 && csv.length > 0,
      "Keep the synthetic evidence CSV once before creating the older archive.");
    await writeFile(exportPath, csv, { mode: 0o600, flag: "wx" });
    returnedCsvSha256 = sha256(csv);
  }
  async function backup(pg: Postgres, cut: ArchiveCut) {
    requirePilot(pg === clusters.get("source") && !archives.has(cut) && (cut === "after") === !!recordedSuspension,
      "A synthetic archive must be taken once at the requested side of the suspension.");
    await verifyGrantPresence(pg, "source");
    const archive = archivePath(cut), start = performance.now();
    // Keep the tables and durable evidence, but do not carry session or invitation grants into recovery.
    await run("Create synthetic PostgreSQL archive", tools.pg("pg_dump"), [...pgArgs(pg), "--format=custom", "--no-owner", "--no-privileges", "--lock-wait-timeout=5000",
      "--exclude-table-data=meridian.sessions", "--exclude-table-data=meridian.customer_invites", "--file", archive, pg.database], pgEnv(pg));
    await chmod(archive, 0o600);
    const { size } = await stat(archive);
    requirePilot(size > 0, "PostgreSQL produced an empty archive.");
    archives.set(cut, { bytes: size, dumpMs: elapsedMs(start), sha256: await sha256File(archive) });
  }
  async function restore(pg: Postgres) {
    const { kind } = pg;
    requirePilot(kind !== "source" && clusters.get(kind) === pg && !restored.has(pg) && recordedSuspension,
      "Restore needs a fresh synthetic recovery cluster and the recorded suspension.");
    requirePilot(kind !== "retained" && kind !== "recovery" || disposal === "verified", "A post-removal restore requires a verified synthetic removal.");
    const cut = kind === "retained" ? "before" : kind === "recovery" ? "after" : kind;
    const path = archivePath(cut), backupTiming = archives.get(cut);
    requirePilot(backupTiming && await sha256File(path).catch(() => null) === backupTiming.sha256, "The expected synthetic archive is missing or changed.");
    const start = performance.now();
    await psql(pg, "Clear the pre-migrated application schema before synthetic restore", ["--command", "DROP SCHEMA IF EXISTS meridian CASCADE"]);
    await psql(pg, "Create the synthetic restore schema under the schema owner", ["--command",
      "CREATE SCHEMA meridian AUTHORIZATION meridian_schema_owner"]);
    await run("Restore into the new PostgreSQL database", tools.pg("pg_restore"), [...pgArgs(pg), "--dbname", pg.database,
      "--role", "meridian_schema_owner", "--schema=meridian", "--single-transaction", "--exit-on-error",
      "--no-owner", "--no-privileges", path], pgEnv(pg));
    await run("Reapply runtime privileges after synthetic restore", process.execPath,
      [join(app, "node_modules/tsx/dist/cli.mjs"), "scripts/migrate-database.ts"], { MERIDIAN_MIGRATION_DATABASE_URL: pg.migrationUrl });
    const restoreMs = elapsedMs(start);
    await verifyGrantPresence(pg, "restored");
    if (cut === "after") {
      const { decision: { workspaceId, accountId }, witness } = recordedSuspension;
      requirePilot(isDeepStrictEqual(await readSyntheticAccessWitness(pg, workspaceId, accountId), { ...witness, suspended: true, sessions: 0 }),
        "Recovery remains offline: the post-suspension archive must already retain the exact suspension and financial witness.");
    }
    restored.set(pg, { cut, sha256: backupTiming.sha256 });
    return { bytes: backupTiming.bytes, dumpMs: backupTiming.dumpMs, restoreMs };
  }
  async function removeSyntheticWorkspace(pg: Postgres, decision: SyntheticSuspensionDecision) {
    requirePilot(pg === clusters.get("before") && restored.has(pg) && reconciled.has(pg) && recordedSuspension && disposal === "not_started",
      "Only the reconciled disposable copy of the older cut can be used for the lifecycle check.");
    if (serving.has(pg)) throw new PilotBlocked("lifecycle_app_running", "Stop both web listeners before exercising the offline lifecycle.");
    if (!isDeepStrictEqual(decision, recordedSuspension.decision)) {
      throw new PilotBlocked("lifecycle_scope_mismatch", "The lifecycle selection does not match the exact synthetic subject.");
    }
    disposal = "offline";
    const { workspaceId, accountId } = decision;
    requirePilot(isDeepStrictEqual(await readSyntheticAccessWitness(pg, workspaceId, accountId),
      { ...recordedSuspension.witness, suspended: true, sessions: 0 }), "The suspended synthetic subject has changed since reconciliation.");
    const archive = archives.get("after");
    requirePilot(archive, "The exact eligible archive must be known before recording a removal.");
    const fixture = await readFile(join(app, "fixtures/finance/private-pilot-lifecycle.sql"), "utf8");
    const removal = await rehearseLifecycle(lifecycleSql(pg), decision, { kind: "seeded", fixture });
    // Keep the verified scope outside both dumps and never infer removal from a restored suspension marker.
    const record = removalRecord(decision, archive.sha256);
    await writeFile(removalRecordPath, record, { mode: 0o600, flag: "wx" });
    removalRecordSha256 = sha256(record);
    disposal = "verified";
    return removal;
  }
  async function verifyRetainedCopy(pg: Postgres) {
    requirePilot(pg === clusters.get("retained") && restored.has(pg) && recordedSuspension && disposal === "verified",
      "The retained archive witness requires a separate offline restore after removal.");
    const { decision: { workspaceId, accountId }, witness } = recordedSuspension;
    const older = await readSyntheticAccessWitness(pg, workspaceId, accountId);
    requirePilot(isDeepStrictEqual(older, { ...witness, suspended: false, sessions: 0 }),
      "The same older archive must still contain the account and ledger as they stood before suspension.");
    requirePilot(returnedCsvSha256 && await sha256File(exportPath).catch(() => null) === returnedCsvSha256,
      "The separately kept synthetic evidence CSV is missing or changed.");
    return { olderArchiveUnchanged: true, accountAndPasswordHashRetained: true, ledgerHead: older.ledgerHead, ledgerEvents: older.ledgerEvents,
      suspensionRetained: false, sessionsAndInvitesExcluded: true, returnedCsvUnchanged: true };
  }
  async function inspectRemovalReplay(pg: Postgres, scope: AccountAccessTarget) {
    const cut = restored.get(pg);
    requirePilot(pg === clusters.get("recovery") && cut && recordedSuspension && removalReplay === "pending" && !serving.has(pg),
      "Only a fresh offline recovery copy can be inspected for a removal replay.");
    const record = await readFile(removalRecordPath, "utf8").catch(() => null);
    if (record === null) throw new PilotBlocked("missing_removal_record", "Recovery is missing the independently retained synthetic removal record.");
    if (!accessUuid(scope.workspaceId) || !accessUuid(scope.accountId) || cut.cut !== "after" ||
      sha256(record) !== removalRecordSha256 || record !== removalRecord(scope, cut.sha256)) {
      throw new PilotBlocked("removal_record_mismatch", "The removal record does not match this archive and exact subject selection.");
    }
    await verifyGrantPresence(pg, "restored");
    const subject = await readSyntheticAccessWitness(pg, scope.workspaceId, scope.accountId);
    requirePilot(isDeepStrictEqual(subject, { ...recordedSuspension.witness, suspended: true, sessions: 0 }),
      "The offline target must still contain the exact archived account and financial witness.");
    // Ephemeral selection pin bound to this runner-created target; never reuse the account-suspension pin.
    return sha256(JSON.stringify(["MERIDIAN-SYNTHETIC-REMOVAL-TARGET-1", removalRecordSha256, pg.database, pg.port]));
  }
  async function replaySyntheticRemoval(pg: Postgres, scope: AccountAccessTarget, confirmation: string) {
    const pin = await inspectRemovalReplay(pg, scope);
    if (confirmation !== pin) throw new PilotBlocked("removal_confirmation_mismatch", "Removal replay needs a fresh confirmation for this offline target.");
    requirePilot(removalReplay === "pending", "Only one synthetic removal replay may run.");
    removalReplay = "applying";
    const result = await rehearseLifecycle(lifecycleSql(pg), scope, { kind: "archive_replay" });
    await verifyGrantPresence(pg, "restored");
    removalReplay = "verified";
    return result;
  }
  async function verifyRecoveryAfterAccessChecks(pg: Postgres) {
    requirePilot(pg === clusters.get("recovery") && removalReplay === "verified" && recordedSuspension && !serving.has(pg),
      "Final recovery verification requires the stopped, reconciled synthetic copy.");
    const freshRejectedLoginBuckets = await verifyReplayedScope(lifecycleSql(pg), recordedSuspension.decision, "after_rejected_logins");
    return { freshRejectedLoginBuckets };
  }
  return { build, cluster, privateApp, backup, restore, reapplyOlderSuspension, keepReturnedCsv, removeSyntheticWorkspace, verifyRetainedCopy,
    inspectRemovalReplay, replaySyntheticRemoval, verifyRecoveryAfterAccessChecks };
}
