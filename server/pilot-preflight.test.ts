import assert from "node:assert/strict";
import { test } from "node:test";
import { pilotDatabaseTarget, type PilotDatabaseFacts } from "./pilot-preflight-db";
import { pilotPreflight, probePilotHttps, type PilotAccessMode } from "./pilot-preflight";
import { migrations } from "./schema";

const env = { NODE_ENV: "production", MERIDIAN_ORIGIN: "https://approved-pilot.invalid", MERIDIAN_ALLOW_SIGNUP: "0", MERIDIAN_CUSTOMER_UPLOADS: "0",
  DATABASE_URL: "postgresql://pilot:synthetic-secret@db.invalid:5432/meridian?sslmode=verify-full" };
const anonymous = { "cache-control": "no-store, private", "strict-transport-security": "max-age=31536000", "x-content-type-options": "nosniff", "content-type": "application/json" };
const closedDenial = "Private customer access is off on this deployment. Use the synthetic demo instead.";
const facts = { major: 17, tls: true, readOnly: true, primary: true, restrictedRole: true, versions: migrations.map(({ version }) => version) } satisfies PilotDatabaseFacts;
const verify = { expect: "closed", verifyDeployment: true } as const;
function fixture(mode: PilotAccessMode) {
  const routes: string[] = [];
  const enabled = mode === "invite-only";
  const http = async (_origin: URL, path: string) => {
    routes.push(path);
    if (path === "/api/customer/session") return { status: 200, headers: anonymous, body: { enabled, workspace: null } };
    if (path === "/api/workspace") return { status: 200, headers: anonymous, body: { signupAllowed: false, snapshot: null } };
    return { status: enabled ? 401 : 503, headers: anonymous, body: { error: enabled ? "Your session or workspace changed. Sign in again before retrying." : closedDenial } };
  };
  return { routes, http, database: async () => facts };
}

test("configuration-only never sends probes even with a complete production environment", async () => {
  let probes = 0;
  const unexpected = async (): Promise<never> => { probes++; throw new Error("should not connect"); };
  const report = await pilotPreflight(env, { ...verify, verifyDeployment: false }, { http: unexpected, database: unexpected });
  assert.equal(report.status, "configuration_only");
  assert.equal(report.authorizesIntake, false);
  assert.equal(report.checks.filter(({ state }) => state === "not_run").length, 8);
  assert.equal(probes, 0);
});

test("malformed, preview and unsafe configuration fail closed before DB and HTTPS reads", async () => {
  const { http, database } = fixture("closed");
  let probes = 0;
  for (const patch of [{ MERIDIAN_ORIGIN: "https://3018-fixture.e2b.app" }, { MERIDIAN_ORIGIN: "https://fixture.e2b.app." },
    { MERIDIAN_ORIGIN: env.MERIDIAN_ORIGIN + "/" }, { MERIDIAN_ORIGIN: "http://approved-pilot.invalid" },
    { MERIDIAN_ORIGIN: "https://user:origin-secret@approved-pilot.invalid" }, { MERIDIAN_ALLOW_SIGNUP: undefined }, { MERIDIAN_ALLOW_SIGNUP: "1" },
    { MERIDIAN_PREVIEW_SITE: "1" }, { MERIDIAN_DB_MODE: "embedded" }, { NODE_ENV: "development" }, { MERIDIAN_CUSTOMER_UPLOADS: "1" },
    { DATABASE_URL: undefined }, { PGPORT: "5433" }, { PGOPTIONS: "-c search_path=other" }, { NODE_TLS_REJECT_UNAUTHORIZED: "0" }]) {
    const report = await pilotPreflight({ ...env, ...patch }, verify, { http: (...args) => { probes++; return http(...args); }, database: () => { probes++; return database(); } });
    assert.equal(report.status, "blocked");
    assert.doesNotMatch(JSON.stringify(report), /synthetic-secret|origin-secret|approved-pilot\.invalid|5433|search_path/);
  }
  assert.equal(probes, 0);
});

test("connection string accepts verified PostgreSQL or literal loopback but not fallback routing or TLS downgrade", () => {
  const loopback = pilotDatabaseTarget("postgres://pilot:p%40ss@[::1]/pilot?sslmode=disable");
  assert.deepEqual(loopback, { host: "::1", port: 5432, user: "pilot", password: "p@ss", database: "pilot", tlsRequired: false, rootCAFile: null });
  for (const raw of [env.DATABASE_URL, "postgres://pilot:p%40ss@127.0.0.1:6432/pilot?sslmode=disable",
    "postgresql://pilot:test@[::1]/pilot?sslmode=disable", `${env.DATABASE_URL}&sslrootcert=%2Ftrust%2Froot.pem`]) assert.ok(pilotDatabaseTarget(raw));
  for (const patch of [env.DATABASE_URL.replace("verify-full", "disable"), env.DATABASE_URL.replace("verify-full", "require"),
    env.DATABASE_URL.replace("verify-full", "no-verify"), env.DATABASE_URL.replace("/meridian", "/"), env.DATABASE_URL.replace(":synthetic-secret", ""),
    env.DATABASE_URL + "&host=elsewhere.invalid", env.DATABASE_URL + "&sslmode=disable", env.DATABASE_URL + "&replication=1",
    env.DATABASE_URL + "&sslrootcert=./inherited.pem", env.DATABASE_URL.replace("synthetic-secret", "%oops"), "sqlite:///some.db", "postgresql://pilot:p@localhost/meridian?sslmode=disable"]) assert.equal(pilotDatabaseTarget(patch), null);
});

test("both access modes read only fixed anonymous endpoints and never imply permission", async () => {
  for (const expect of ["closed", "invite-only"] as const) {
    const probes = fixture(expect);
    const report = await pilotPreflight({ ...env, MERIDIAN_CUSTOMER_UPLOADS: expect === "closed" ? "0" : "1" }, { expect, verifyDeployment: true }, probes);
    assert.equal(report.status, "technical_pass");
    assert.deepEqual(probes.routes, ["/api/customer/session", "/api/workspace", "/api/customer/ledger", "/api/customer/command", "/api/customer/cash-runway"]);
    assert.ok(report.checks.every(({ state }) => state === "pass"));
    assert.equal(report.authorizesIntake, false);
    assert.ok(report.manualEvidenceRequired.includes("independent_two_observed_one_waiting_payout_acceptance"));
  }
  const testOnly = await pilotPreflight({ ...env, MERIDIAN_ORIGIN: "https://127.0.0.1:4000" }, verify, fixture("closed"));
  assert.equal(testOnly.status, "loopback_pass");
  assert.equal(testOnly.scope, "loopback");
});

test("unexpected headers, redirects or anonymous response shapes block with no leaked values", async () => {
  const base = fixture("closed");
  for (const mismatch of [
    { status: 301, headers: { ...anonymous, location: "https://unexpected.invalid" }, body: { error: "raw-private-value" } },
    { status: 503, headers: { ...anonymous, "cache-control": "private, no-store, s-maxage = 30" }, body: { error: "raw-private-value" } },
    { status: 503, headers: { ...anonymous, "strict-transport-security": "max-age=0" }, body: { error: "raw-private-value" } },
    { status: 503, headers: { ...anonymous, "set-cookie": ["meridian_session=raw-private-value"] }, body: { error: "raw-private-value" } },
    { status: 503, headers: { ...anonymous, "strict-transport-security": "max-age=31536000; includeSubDomains, max-age=0" }, body: { error: closedDenial } },
    { status: 503, headers: anonymous, body: { error: "raw-private-value" } },
    { status: 200, headers: anonymous, body: { snapshots: ["raw-private-value"] } },
  ]) {
    const report = await pilotPreflight(env, verify, { ...base, http: (origin, path) => path.endsWith("/ledger") ? Promise.resolve(mismatch) : base.http(origin, path) });
    assert.equal(report.status, "blocked");
    assert.equal(report.checks.find(({ id }) => id === "ledger_guard")?.state, "fail");
    assert.doesNotMatch(JSON.stringify(report), /raw-private-value|unexpected\.invalid/);
  }
  const changed = await pilotPreflight(env, verify, fixture("invite-only"));
  assert.equal(changed.status, "blocked", "env says closed but the target is open");
  await assert.rejects(probePilotHttps(new URL(env.MERIDIAN_ORIGIN), "https://unrelated.invalid"), /Unsupported deployment probe/);
  await assert.rejects(probePilotHttps(new URL(env.MERIDIAN_ORIGIN), "/not-a-probe"), /Unsupported deployment probe/);
  const credentialURL = new URL(env.MERIDIAN_ORIGIN);
  credentialURL.username = "synthetic-user";
  credentialURL.password = "synthetic-secret";
  await assert.rejects(probePilotHttps(credentialURL, "/api/customer/session"), /Unsupported deployment probe/);
});

test("role elevation, non-primary, TLS mismatch and schema drift block; no internal error is echoed", async () => {
  const base = fixture("closed");
  for (const [patch, id] of [[{ restrictedRole: false }, "postgres_role"], [{ primary: false }, "postgres_read"], [{ major: 15 }, "postgres_read"],
    [{ tls: false }, "postgres_read"], [{ readOnly: false }, "postgres_read"], [{ versions: null }, "schema_current"],
    [{ versions: facts.versions.slice(1) }, "schema_current"], [{ versions: facts.versions.slice(0, -1) }, "schema_current"],
    [{ versions: [...facts.versions, 99] }, "schema_current"]] as const) {
    const report = await pilotPreflight(env, verify, { ...base, database: async () => ({ ...facts, ...patch, versions: "versions" in patch && patch.versions ? [...patch.versions] : "versions" in patch ? null : facts.versions }) });
    assert.equal(report.status, "blocked");
    assert.equal(report.checks.find((r) => r.id === id)?.state, "fail");
  }
  const report = await pilotPreflight(env, verify, { ...base, database: async () => { throw new Error(env.DATABASE_URL); } });
  assert.equal(report.status, "blocked");
  assert.equal(report.checks.find(({ id }) => id === "schema_current")?.state, "not_run");
  assert.doesNotMatch(JSON.stringify(report), /synthetic-secret|db\.invalid/);
});
