import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { growthSamplePacks } from "../lib/growth/sample";
import type { LedgerFile } from "../lib/ledger/model";
import { planParams, type PlanPath, type PlanTool } from "../lib/planning/query";
import { readPlanningSample } from "../lib/planning/sample";
import { registerAccount, type SessionIdentity } from "./auth";
import { embeddedDatabase, type Database } from "./database";
import { postgresTestDatabase } from "./postgres-test-database";
import { readPlanning } from "./ledger/planning";
import { commitLedger, ledgerHead, previewLedger } from "./ledger/store";

const today = "2026-11-18", scope = { version: 2, from: "2026-11-05", to: today, channel: "all" } as const;
async function add(db: Database, identity: SessionIdentity, files: readonly LedgerFile[]) { return commitLedger(db, identity, { files, ...(await previewLedger(db, identity, { files })) }); }
const register = async (db: Database) => (await registerAccount(db, { name: "Planlama test alanı", email: `plan-${randomUUID()}@example.test`, password: "disposable-planning-password" })).identity;
function pins(tool: PlanTool, path: PlanPath, csv = false) { const p = planParams(tool, path); p.set("view", tool); if (csv) p.set("format", "csv"); return p; }
async function exercise(db: Database) {
  const a = await register(db), b = await register(db);
  for (const k of ["rhythm", "bundle", "goals"] as const) {
    const empty = await readPlanning(db, a, new URLSearchParams(`view=${k}`), today); assert.ok(empty.format === "json" && empty.view.scope.version === 0 && empty.view.lastSource === null);
  }
  for (const pack of growthSamplePacks) await add(db, a, pack);
  const rPath = { scope, day: "2026-11-05" }, bPath = { scope: { ...scope, channel: "Trendyol" as const }, pair: { a: "SKU-G01", b: "SKU-G02" } }, gPath = { scope: { ...scope, to: "2026-11-30" }, cut: today, day: "2026-11-18" };
  const plans = [["rhythm", rPath], ["bundle", bPath], ["goals", gPath]] as const;
  const exports = [];
  for (const [kind, path] of plans) {
    const r = await readPlanning(db, a, pins(kind, path), today), d = readPlanningSample(kind, planParams(kind, path));
    assert.deepEqual(r, d, "same book and dates produce same JSON in both modes");
    const csv = await readPlanning(db, a, pins(kind, path, true), today); assert.ok(csv.format === "csv");
    assert.match(csv.csv, new RegExp(`workspace=${a.workspace.id}`)); assert.ok(!csv.csv.includes("synthetic"));
    exports.push(csv);
    await assert.rejects(readPlanning(db, b, pins(kind, path), today), { status: 404 });
  }
  const wrong = pins("rhythm", rPath); wrong.set("workspace", b.workspace.id);
  await assert.rejects(readPlanning(db, a, wrong, today), { status: 400 });
  assert.equal(await ledgerHead(db, a), 2);
  await add(db, a, [{ kind: "charge", name: "plan-late-expense.csv", csv: "event_id,date,channel,sale_id,category,amount,cash_source\nG-QA-EXP,2026-11-19,Trendyol,,operating,12.50,external\n" }]);
  for (const [i, [kind, path]] of plans.entries()) assert.deepEqual(await readPlanning(db, a, pins(kind, path, true), today), exports[i]);
  const fresh = await readPlanning(db, a, pins("goals", { ...gPath, scope: { ...gPath.scope, version: 3 } }), today);
  assert.ok(fresh.format === "json" && fresh.view.kind === "goals"); assert.equal(fresh.view.basis.result, 467170); assert.equal(fresh.view.cut, today);
  assert.equal(fresh.view.days.find((d) => d.date === "2026-11-19")?.state, "planned");
  const exact = await readPlanning(db, a, pins("goals", { ...gPath, scope: { ...gPath.scope, version: 3 }, cut: "2026-11-19" }), "2026-11-19");
  assert.ok(exact.format === "json" && exact.view.kind === "goals"); assert.equal(exact.view.basis.result, 463120);
  assert.equal(await ledgerHead(db, a), 3); assert.equal(await ledgerHead(db, b), 0);
}

test("planning is read-only, version-pinned, tenant isolated and identical for the same scoped book in PGlite", async () => {
  const db = await embeddedDatabase(); try { await exercise(db); } finally { await db.close(); }
});
test("planning snapshots and immutable exports match on native PostgreSQL", { skip: !process.env.MERIDIAN_TEST_DATABASE_URL }, async () => {
  const db = await postgresTestDatabase(process.env.MERIDIAN_TEST_DATABASE_URL!); try { await exercise(db); } finally { await db.close(); }
});
