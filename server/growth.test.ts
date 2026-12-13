import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { growthSamplePacks } from "../lib/growth/sample";
import { growthParams, type GrowthTool } from "../lib/growth/query";
import type { LedgerFile } from "../lib/ledger/model";
import { registerAccount, type SessionIdentity } from "./auth";
import { embeddedDatabase, type Database } from "./database";
import { postgresTestDatabase } from "./postgres-test-database";
import { costCommand, readGrowth } from "./ledger/growth";
import { commitLedger, ledgerHead, ledgerRows, previewLedger } from "./ledger/store";

const today = "2026-11-18";
const scope = { version: 2, from: "2026-11-05", to: today, channel: "all" } as const;
const fixture = { scope, document: "QA-COST-2026", rows: [
  { id: "T-G-710-1", channel: "Trendyol", date: "2026-11-14", amount: "114,00" },
  { id: "W-G-902-1", channel: "Web mağazası", date: "2026-11-10", amount: "126.00" },
] };
const setup = (db: Database) => registerAccount(db, { name: "Büyüme doğrulama alanı", email: `growth-${randomUUID()}@example.test`, password: "test-only-cost-workflow-password" });
async function add(db: Database, identity: SessionIdentity, files: readonly LedgerFile[]) {
  return commitLedger(db, identity, { files, ...(await previewLedger(db, identity, { files })) });
}
const query = (view: GrowthTool, v = scope.version as number, format = "json") => {
  const q = growthParams(view, { scope: { ...scope, version: v } }); q.set("view", view); q.set("format", format); return q;
};
async function exercise(db: Database) {
  const a = (await setup(db)).identity, b = (await setup(db)).identity;
  const empty = await readGrowth(db, a, new URLSearchParams("view=costs"));
  assert.ok(empty.format === "json" && empty.view.kind === "costs");
  assert.equal(empty.view.scope.version, 0); assert.equal(empty.view.counts.all, 0);
  await assert.rejects(readGrowth(db, a, query("baskets")), { status: 404 });
  for (const identity of [a, b]) for (const pack of growthSamplePacks) await add(db, identity, pack);
  const pinned = await readGrowth(db, a, query("portfolio", 2, "csv"));
  assert.ok(pinned.format === "csv"); assert.match(pinned.csv, new RegExp(`workspace=${a.workspace.id}`));
  const request = { ...fixture, action: "preview" };
  const size = (await ledgerRows(db, a, 2)).length;
  const preview = await costCommand(db, a, request, today);
  assert.ok(preview.action === "preview");
  assert.equal(preview.plan.sum, 24000); assert.equal(preview.plan.after.result, 443170); assert.equal(await ledgerHead(db, a), 2);
  assert.equal((await ledgerRows(db, a, 2)).length, size);
  const same = await costCommand(db, a, { ...request, rows: [...fixture.rows].reverse() }, today);
  assert.deepEqual(same, preview);
  const approve = { ...fixture, action: "commit", fingerprint: preview.plan.fingerprint, consent: true };
  await assert.rejects(costCommand(db, a, { ...approve, document: "OTHER-DOC" }, today), { status: 409 });
  await assert.rejects(costCommand(db, b, approve, today), { status: 409 });
  await assert.rejects(costCommand(db, a, { ...approve, consent: false }, today), { status: 400 });
  await assert.rejects(costCommand(db, a, { ...approve, rows: [{ ...fixture.rows[0], id: "NO-SUCH-SALE" }] }, today), { status: 404 });
  const before = await readGrowth(db, a, query("baskets"));
  const results = await Promise.allSettled([costCommand(db, a, approve, today), costCommand(db, a, approve, today)]);
  const successes = results.flatMap((r) => r.status === "fulfilled" ? [r.value] : []);
  assert.deepEqual(successes, [{ action: "commit", saved: { version: 3, file: "maliyet-QA-COST-2026-v3.csv", count: 2 } }]);
  assert.equal(await ledgerHead(db, a), 3);
  const newRows = (await ledgerRows(db, a, 3)).filter((r) => r.version === 3);
  assert.ok(newRows.every((r) => r.event.kind === "charge" && r.event.category === "cogs" && r.event.cash === "external" && r.origin.file === "maliyet-QA-COST-2026-v3.csv"));
  assert.equal(newRows.length, 2);
  const current = await readGrowth(db, a, query("costs", 3));
  assert.ok(current.format === "json" && current.view.kind === "costs");
  assert.deepEqual(current.view.counts, { all: 40, costed: 39, missing: 0, after: 1 });
  const after = await readGrowth(db, a, query("portfolio", 3));
  assert.ok(after.format === "json" && after.view.kind === "portfolio");
  assert.equal(after.view.summary.total, 443170);
  assert.deepEqual(await readGrowth(db, a, query("portfolio", 2, "csv")), pinned);
  const unchanged = await readGrowth(db, a, query("baskets", 3));
  assert.ok(before.format === "json" && before.view.kind === "baskets" && unchanged.format === "json" && unchanged.view.kind === "baskets");
  assert.deepEqual(unchanged.view.items, before.view.items);
  await assert.rejects(costCommand(db, a, approve, today), { status: 409 });

  const otherPreview = await costCommand(db, b, request, today); assert.ok(otherPreview.action === "preview");
  await add(db, b, [{ kind: "charge", name: "early-different-receipt.csv", csv: "event_id,date,channel,sale_id,category,amount,cash_source\nDATA-COST,2026-11-14,Trendyol,T-G-710-1,cogs,100.00,external\n" }]);
  await assert.rejects(costCommand(db, b, { ...approve, fingerprint: otherPreview.plan.fingerprint }, today), { status: 409 });
  assert.equal(await ledgerHead(db, b), 3);
  const bRows = (await ledgerRows(db, b, 3)).filter((r) => r.version === 3);
  assert.deepEqual(bRows.map((r) => r.event.id), ["DATA-COST"]);
  const badScope = query("portfolio"); badScope.set("workspace", b.workspace.id);
  await assert.rejects(readGrowth(db, a, badScope), { status: 400 });
}

test("authoritative cost preview and same-head approval are exclusive, immutable and scoped in PGlite", async () => {
  const db = await embeddedDatabase();
  try { await exercise(db); } finally { await db.close(); }
});

test("native PostgreSQL serializes approvals with ordinary imports and preserves old growth reports", { skip: !process.env.MERIDIAN_TEST_DATABASE_URL }, async () => {
  const db = await postgresTestDatabase(process.env.MERIDIAN_TEST_DATABASE_URL!);
  try { await exercise(db); } finally { await db.close(); }
});
