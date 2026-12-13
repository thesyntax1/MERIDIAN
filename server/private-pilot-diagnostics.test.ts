import assert from "node:assert/strict";
import { test } from "node:test";
import { guardCatalog } from "../scripts/private-pilot-lifecycle";
import { safeStderrDetail } from "../scripts/private-pilot-runtime";
import { migrations } from "./schema";

test("private-pilot catalog guard pins the complete reviewed migration-version inventory", () => {
  const versions = migrations.map(({ version }) => version).join(",");
  assert.ok(guardCatalog("pilot_before").includes(
    `FROM meridian.schema_versions) IS DISTINCT FROM ARRAY[${versions}] OR`));
});

test("private-pilot diagnostics retain bounded SQL errors without secrets or row values", () => {
  const password = "pilot-password-never-log-this";
  const token = "eyJhbGciOiJub25lIn0.eyJzdWIiOiJzeW50aGV0aWMifQ.signature-never-log-this";
  const connection = `postgresql://meridian_pilot:${password}@127.0.0.1:54321/pilot_before?sslmode=disable`;
  const email = "alpha@meridian-pilot.invalid";
  const workspace = "35450997-655d-4ea6-95c4-a6a48f8970a1";
  const raw = `ERROR: rejected access_token=${token} password=${password} email=${email} workspace=${workspace}\n` +
    `DETAIL: row contains ${password} ${token}\nSTATEMENT: SELECT '${connection}'`;
  const detail = safeStderrDetail(raw, { PGPASSWORD: password, DATABASE_URL: connection });

  assert.match(detail, /^ERROR:/);
  assert.ok(detail.length <= 320, "diagnostics must remain bounded");
  for (const value of [password, token, email, workspace]) {
    assert.equal(detail.includes(value), false, `diagnostic leaked ${value}`);
  }
  assert.equal(detail.includes("DETAIL:"), false, "row details must not be retained");
  assert.equal(detail.includes("STATEMENT:"), false, "SQL text must not be retained");
  const connectionDetail = safeStderrDetail(`ERROR: query failed at ${connection}`, { DATABASE_URL: connection });
  assert.equal(connectionDetail, "ERROR: query failed at [redacted]");
});

test("private-pilot database connection and authentication errors are value-free", () => {
  assert.equal(safeStderrDetail(
    'psql: error: connection to server at "db.internal" (10.20.30.40), port 5432 failed: Connection refused', {}),
  "Database connection failed.");
  assert.equal(safeStderrDetail('FATAL: password authentication failed for user "meridian_pilot"', {}),
    "Database authentication failed.");
  assert.equal(safeStderrDetail("DETAIL: Failing row contains ('secret')", {}), "");
});
