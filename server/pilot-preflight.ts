import type { IncomingHttpHeaders } from "node:http";
import { get } from "node:https";
import { version } from "../package.json";
import { isCurrentPilotSchema, loopbackHost, pilotDatabaseTarget, readPilotDatabase, type PilotDatabaseFacts, type PilotDatabaseTarget } from "./pilot-preflight-db";
import { schemaVersion } from "./schema";

export const pilotPreflightRules = "MERIDIAN-PILOT-PREFLIGHT-1";
export type PilotAccessMode = "closed" | "invite-only";
export type PilotPreflightOptions = { expect: PilotAccessMode; verifyDeployment: boolean };
type Env = Readonly<Record<string, string | undefined>>;
type Check = { id: string; state: "pass" | "fail" | "not_run"; detail: string };
type Reply = { status: number; headers: IncomingHttpHeaders; body: unknown };
const endpoints = {
  invite_gate: "/api/customer/session", signup_gate: "/api/workspace", ledger_guard: "/api/customer/ledger",
  desk_guard: "/api/customer/command", runway_guard: "/api/customer/cash-runway",
} as const;
type Endpoint = keyof typeof endpoints;
const endpointIds = Object.keys(endpoints) as Endpoint[];
type Probes = { http: (origin: URL, path: string) => Promise<Reply>; database: (target: PilotDatabaseTarget) => Promise<PilotDatabaseFacts> };
const check = (id: string, ok: boolean, pass: string, fail: string): Check => ({ id, state: ok ? "pass" : "fail", detail: ok ? pass : fail });
const skip = (id: string, detail: string): Check => ({ id, state: "not_run", detail });

// The operator preflight is intentionally stricter than the app's existing access gate.
function exactHttpsOrigin(raw: string | undefined): URL | null {
  if (!raw || raw.length > 512) return null;
  try {
    const url = new URL(raw), name = url.hostname;
    return url.protocol === "https:" && url.origin === raw && !name.endsWith(".") && name !== "e2b.app" && !name.endsWith(".e2b.app") ? url : null;
  } catch { return null; }
}

export function inspectPilotConfig(env: Env, expect: PilotAccessMode) {
  const origin = exactHttpsOrigin(env.MERIDIAN_ORIGIN), database = pilotDatabaseTarget(env.DATABASE_URL);
  const nonPreview = env.MERIDIAN_PREVIEW_SITE === undefined || env.MERIDIAN_PREVIEW_SITE === "0";
  const unsafePgDefaults = ["PGHOST", "PGPORT", "PGOPTIONS", "PGREPLICATION", "PGSSLNEGOTIATION"].some((key) => !!env[key]);
  const checks = [
    check("https_origin", !!origin, "Exact HTTPS origin outside the Arena preview.", "Set MERIDIAN_ORIGIN to the exact approved HTTPS origin, without a path or trailing slash."),
    check("production_flags", env.NODE_ENV === "production" && nonPreview && env.MERIDIAN_DB_MODE !== "embedded",
      "Production, not preview or embedded mode.", "Use NODE_ENV=production, no preview flag, and no embedded database."),
    check("signup_config", env.MERIDIAN_ALLOW_SIGNUP === "0", "Public signup explicitly disabled.", "Set MERIDIAN_ALLOW_SIGNUP=0."),
    check("intake_config", env.MERIDIAN_CUSTOMER_UPLOADS === (expect === "closed" ? "0" : "1"), `Intake configuration matches ${expect}.`, "The configured intake flag does not match the requested mode."),
    check("postgres_config", !!database && !unsafePgDefaults, "Single explicit PostgreSQL target with the required TLS mode.",
      "Use a single explicit PostgreSQL URI with verify-full (or disable on literal loopback only); remove PG routing/replication overrides."),
    check("tls_verification", env.NODE_TLS_REJECT_UNAUTHORIZED !== "0", "TLS validation not disabled in the supplied environment.", "Remove NODE_TLS_REJECT_UNAUTHORIZED=0; do not bypass certificate validation."),
  ];
  return { origin, database, checks };
}

/** Fixed anonymous GETs, no cookies, redirect following, credential headers, or response logging. */
export const probePilotHttps: Probes["http"] = (origin, path) => new Promise((resolve, reject) => {
  const url = new URL(path, origin);
  if (url.origin !== origin.origin || url.protocol !== "https:" || url.username || url.password || !Object.values(endpoints).some((supported) => supported === path)) {
    reject(new Error("Unsupported deployment probe.")); return;
  }
  const req = get(url, { agent: false, rejectUnauthorized: true, minVersion: "TLSv1.2", signal: AbortSignal.timeout(5_000),
    headers: { accept: "application/json", "accept-encoding": "identity", "cache-control": "no-cache" } }, (res) => {
    let bytes = 0;
    const chunks: Buffer[] = [];
    res.on("data", (chunk: Buffer) => {
      bytes += chunk.length;
      if (bytes > 16_384) { req.destroy(new Error("Deployment probe response too large.")); return; }
      chunks.push(chunk);
    });
    res.on("error", reject);
    res.on("end", () => {
      let body: unknown = null;
      try { body = JSON.parse(Buffer.concat(chunks).toString("utf8")); } catch { /* Fail the response contract below. */ }
      resolve({ status: res.statusCode ?? 0, headers: res.headers, body });
    });
  });
  req.on("error", reject);
});

function exactBody(body: unknown, keys: string[]): body is Record<string, unknown> {
  return typeof body === "object" && body !== null && !Array.isArray(body) &&
    Object.keys(body).length === keys.length && keys.every((key) => Object.hasOwn(body, key));
}

function assessReply(id: Endpoint, response: Reply, expect: PilotAccessMode): Check {
  const { status, headers, body } = response, enabled = expect === "invite-only";
  const header = (name: string) => typeof headers[name] === "string" ? headers[name].trim().toLowerCase() : "";
  const cache = header("cache-control").split(",").map((part) => part.trim());
  if (!cache.includes("private") || !cache.includes("no-store") || cache.some((part) => /^(public|s-maxage)(?:\s*=|$)/.test(part))) {
    return check(id, false, "", "Private, no-store response policy missing or contradicted at the edge.");
  }
  const hsts = header("strict-transport-security");
  const maxAges = hsts.split(";").map((part) => part.trim()).filter((part) => /^max-age(?:\s*=|$)/.test(part));
  const seconds = maxAges.length === 1 ? /^max-age\s*=\s*(?:([0-9]+)|"([0-9]+)")$/.exec(maxAges[0]) : null;
  const maxAge = seconds ? Number(seconds[1] ?? seconds[2]) : 0;
  if (hsts.includes(",") || !Number.isSafeInteger(maxAge) || maxAge <= 0) {
    return check(id, false, "", "Set a positive HSTS max-age on the approved HTTPS edge, including error responses.");
  }
  if (headers["set-cookie"] !== undefined || header("x-content-type-options") !== "nosniff" || header("content-type").split(";")[0].trim() !== "application/json") {
    return check(id, false, "", "Expected JSON, nosniff and no cookie on the anonymous read.");
  }
  if (id === "invite_gate") return check(id, status === 200 && exactBody(body, ["enabled", "workspace"]) && body.enabled === enabled && body.workspace === null,
    `Customer session matches ${expect} without revealing a workspace.`, "The live session gate does not match the requested mode.");
  if (id === "signup_gate") return check(id, status === 200 && exactBody(body, ["snapshot", "signupAllowed"]) && body.signupAllowed === false && body.snapshot === null,
    "Legacy public registration is closed and the snapshot is empty.", "Legacy registration is open or its anonymous snapshot changed.");
  const expected = enabled ? 401 : 503;
  // Require the app's denial, not a proxy error or a denial carrying arbitrary content.
  const denial = enabled ? "Your session or workspace changed. Sign in again before retrying." : "Private customer access is off on this deployment. Use the synthetic demo instead.";
  return check(id, status === expected && exactBody(body, ["error"]) && body.error === denial,
    `Anonymous private read returns ${expected}.`, `Expected anonymous private read to return ${expected} without data.`);
}

const databaseChecks = ["postgres_read", "postgres_role", "schema_current"] as const;
async function checkDatabase(target: PilotDatabaseTarget, probe: Probes["database"]): Promise<Check[]> {
  let facts: PilotDatabaseFacts;
  try { facts = await probe(target); }
  catch {
    return [check("postgres_read", false, "", "Could not read PostgreSQL metadata. Check connectivity, TLS and permissions on the intended database."),
      ...databaseChecks.slice(1).map((id) => skip(id, "PostgreSQL metadata could not be read."))];
  }
  return [
    check("postgres_read", facts.readOnly && facts.primary && Number.isInteger(facts.major) && facts.major >= 16 && (!target.tlsRequired || facts.tls),
      "Read-only metadata transaction on PostgreSQL 16+ primary with the required TLS.", "Need PostgreSQL 16+ primary and required verified TLS; no replica or unverified remote connection."),
    check("postgres_role", facts.restrictedRole, "No checked server-wide or elevated role memberships.", "Use a dedicated application role, not a server administrator or broad data role."),
    check("schema_current", isCurrentPilotSchema(facts.versions),
      `Exact schema history through v${schemaVersion}.`, "Schema history missing, incomplete or different from this app. Review the migration and backup before proceeding."),
  ];
}

const manual = ["written_single_store_try_scope_and_data_authority", "approved_hosting_access_and_retention", "tenant_isolation_and_access_revocation_drill",
  "same_environment_backup_restore_and_offboarding", "independent_two_observed_one_waiting_payout_acceptance"] as const;
const defaults: Probes = { http: probePilotHttps, database: readPilotDatabase };

export async function pilotPreflight(env: Env, { expect, verifyDeployment }: PilotPreflightOptions, probes: Probes = defaults) {
  const { origin, database, checks } = inspectPilotConfig(env, expect);
  const local = origin && (loopbackHost(origin.hostname) || origin.hostname === "localhost");
  const context = { rule: pilotPreflightRules, appVersion: version, expect, scope: !verifyDeployment ? "configuration" : local ? "loopback" : "deployment",
    schemaVersion, authorizesIntake: false, manualEvidenceRequired: manual } as const;
  const configOK = checks.every(({ state }) => state === "pass");
  if (!verifyDeployment || !configOK || !origin || !database) {
    const detail = configOK ? "Not requested. Configuration alone does not verify a deployment." : "Configuration blocked; no outbound probes attempted.";
    return { ...context, status: configOK ? "configuration_only" : "blocked", checks: [...checks, ...[...databaseChecks, ...endpointIds].map((id) => skip(id, detail))] } as const;
  }
  const [pg, http] = await Promise.all([checkDatabase(database, probes.database), Promise.all(endpointIds.map(async (id) => {
    try { return assessReply(id, await probes.http(origin, endpoints[id]), expect); }
    catch { return check(id, false, "", "Could not verify the HTTPS response. Check the exact origin, certificate and edge availability."); }
  }))]);
  const result = [...checks, ...pg, ...http];
  return { ...context, status: result.every(({ state }) => state === "pass") ? local ? "loopback_pass" : "technical_pass" : "blocked", checks: result } as const;
}
