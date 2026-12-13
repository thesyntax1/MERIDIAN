import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { controlParams, controlTools, type ControlPath, type ControlTool } from "../lib/control/query";
import { controlSamplePacks, readControlSample } from "../lib/control/sample";
import { readCsv } from "../lib/csv";
import type { LedgerFile } from "../lib/ledger/model";
import { registerAccount, type SessionIdentity } from "./auth";
import { embeddedDatabase, type Database } from "./database";
import { postgresTestDatabase } from "./postgres-test-database";
import { readControl } from "./ledger/control";
import { commitLedger, ledgerHead, previewLedger } from "./ledger/store";

const today = "2026-11-18", scope = { version: 2, from: "2026-11-12", to: today, channel: "all" } as const;
async function add(db: Database, identity: SessionIdentity, files: readonly LedgerFile[]) { return commitLedger(db, identity, { files, ...(await previewLedger(db, identity, { files })) }); }
const account = async (db: Database) => (await registerAccount(db, { name: "Kontrol test alanı", email: `control-${randomUUID()}@example.test`, password: "disposable-control-password" })).identity;
function query(tool: ControlTool, path: ControlPath, csv = false) { const q = controlParams(tool, path); q.set("view", tool); if (csv) q.set("format", "csv"); return q; }
async function exercise(db: Database) {
  const a = await account(db), b = await account(db);
  for (const k of controlTools) {
    const result = await readControl(db, a, new URLSearchParams({ view: k }), today);
    assert.ok(result.format === "json" && result.view.scope.version === 0 && result.view.items.count === 0 && result.view.latest === null);
  }
  for (const pack of controlSamplePacks) await add(db, a, pack);
  const c: ControlPath = { scope, batch: { id: "K-1113", channel: "Hepsiburada" }, openPage: 2 }, e: ControlPath = { scope, category: "advertising" }, s = { scope, sku: { sku: "SKU-C01", channel: "Trendyol" } } as const;
  const paths = [["close", c], ["expenses", e], ["bridge", s], ["pulse", s]] as const satisfies readonly (readonly [ControlTool, ControlPath])[];
  const saved = [];
  for (const [tool, path] of paths) {
    const report = await readControl(db, a, query(tool, path), today);
    assert.deepEqual(report, readControlSample(tool, controlParams(tool, path)));
    const exp = await readControl(db, a, query(tool, path, true), today); assert.ok(exp.format === "csv");
    assert.match(exp.csv, new RegExp(`workspace=${a.workspace.id}`)); assert.ok(!exp.csv.includes("synthetic"));
    saved.push(exp);
    await assert.rejects(readControl(db, b, query(tool, path), today), { status: 404 });
  }
  assert.equal(await ledgerHead(db, a), 2);
  const bad = query("close", c); bad.set("workspace", b.workspace.id);
  await assert.rejects(readControl(db, a, bad, today), { status: 400 });
  bad.delete("workspace"); bad.append("view", "close"); await assert.rejects(readControl(db, a, bad, today), { status: 400 });
  await assert.rejects(readControl(db, a, query("pulse", { ...s, through: "2026-11-19" }), today), { status: 400 });
  await add(db, a, [{ kind: "charge", name: "ek-kontrol-test.csv", csv: ["event_id,date,channel,sale_id,category,amount,cash_source", "OPS-NEW,2026-11-18,Trendyol,,operating,12.50,external",
    ...Array.from({ length: 11 }, (_, i) => `PROOF-${i},2026-11-13,Trendyol,T-C-12,cogs,0.00,external`), ""].join("\n") }]);
  for (const [i, [tool, path]] of paths.entries()) assert.deepEqual(await readControl(db, a, query(tool, path, true), today), saved[i]);
  const fresh = await readControl(db, a, query("close", { scope: { ...scope, version: 3 } }), today);
  assert.ok(fresh.format === "json" && fresh.view.kind === "close"); assert.equal(fresh.view.profit.result, 294850); assert.equal(fresh.view.bankInPeriod, 333000);
  const p3 = { ...s, scope: { ...scope, version: 3 }, proofPage: 2 };
  const second = await readControl(db, a, query("pulse", p3), today);
  assert.ok(second.format === "json" && second.view.kind === "pulse"); assert.equal(second.view.proof.page, 2); assert.equal(second.view.proof.items.length, 9); assert.equal(second.view.selected?.delta, 2500);
  const full = await readControl(db, a, query("pulse", p3, true), today); assert.ok(full.format === "csv");
  assert.deepEqual(full, await readControl(db, a, query("pulse", { ...p3, proofPage: 1 }, true), today));
  const [h, ...rows] = readCsv(full.csv); assert.equal(rows.filter((r) => r[h.indexOf("section")] === "evidence").length, 19);
  assert.equal(await ledgerHead(db, a), 3); assert.equal(await ledgerHead(db, b), 0);
}

test("control keeps sample parity, workspace isolation and immutable full evidence on PGlite", async () => {
  const db = await embeddedDatabase(); try { await exercise(db); } finally { await db.close(); }
});
test("control is read-only with the same version and evidence semantics on native PostgreSQL", { skip: !process.env.MERIDIAN_TEST_DATABASE_URL }, async () => {
  const db = await postgresTestDatabase(process.env.MERIDIAN_TEST_DATABASE_URL!); try { await exercise(db); } finally { await db.close(); }
});
