import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { analysisSamplePacks } from "../lib/analysis/sample";
import { readCsv } from "../lib/csv";
import { registerAccount, type SessionIdentity } from "./auth";
import { embeddedDatabase, type Database } from "./database";
import { postgresTestDatabase } from "./postgres-test-database";
import { readAnalysis } from "./ledger/analysis";
import { commitLedger, ledgerHead, ledgerRows, previewLedger } from "./ledger/store";
import type { LedgerFile } from "../lib/ledger/model";

const register = (db: Database) => registerAccount(db, { name: "Analiz doğrulama", email: `analysis-${randomUUID()}@example.test`, password: "temporary-analysis-tests-password" });
const make = (view: string, args: Record<string, string> = {}) => new URLSearchParams({ view, version: "2", channel: "all", from: "2026-11-12", to: "2026-11-18", ...args });
const add = async (db: Database, a: SessionIdentity, files: readonly LedgerFile[]) => commitLedger(db, a, { files, ...(await previewLedger(db, a, { files })) });

async function exercise(db: Database) {
  const a = (await register(db)).identity, other = (await register(db)).identity;
  const empty = await readAnalysis(db, a, new URLSearchParams("view=channels"));
  assert.ok(empty.format === "json" && empty.view.kind === "channels");
  assert.equal(empty.view.scope.version, 0); assert.equal(empty.view.current, null);
  await assert.rejects(readAnalysis(db, a, make("versions", { base: "1" })), { status: 404 });
  const first = await add(db, a, analysisSamplePacks[0]);
  const second = await add(db, a, analysisSamplePacks[1]);
  assert.deepEqual([first.version, second.version], [1, 2]);
  const v2 = await readAnalysis(db, a, make("versions", { base: "1" }));
  assert.ok(v2.format === "json" && v2.view.kind === "versions");
  const { receipts, known, records } = v2.view;
  assert.equal(receipts.before?.version, 1);
  assert.deepEqual(receipts.after?.files.find((f) => f.kind === "transfer"), { name: "gec-kayit-banka.csv", count: 1, kind: "transfer" });
  assert.equal(known.effect, -5500); assert.equal(records.count, 7);
  const request = make("returns", { through: "2026-11-18", sale: "HB-NEW", saleChannel: "Hepsiburada", format: "csv" });
  const saved = await readAnalysis(db, a, request);
  assert.ok(saved.format === "csv");
  assert.match(saved.csv, new RegExp(`workspace=${a.workspace.id}`));
  assert.match(saved.csv, /HR-REV/);
  assert.doesNotMatch(saved.csv, /source_mode,synthetic/);
  const q = make("channels", { day: "2026-11-18" });
  const pinned = await readAnalysis(db, a, q);
  assert.ok(pinned.format === "json" && pinned.view.kind === "channels");
  assert.equal(pinned.view.current?.result, 57560);
  const v3 = await add(db, a, [{ kind: "charge", name: "new-channel-cost.csv", csv: "event_id,date,channel,sale_id,category,amount,cash_source\nAD-NEW,2026-11-18,Web mağazası,,advertising,8.00,external\n" }]);
  assert.equal(v3.version, 3);
  assert.deepEqual(await readAnalysis(db, a, request), saved, "fixed CSV cannot drift after v3");
  const next = await readAnalysis(db, a, make("channels", { version: "3", day: "2026-11-18" }));
  assert.ok(next.format === "json" && next.view.kind === "channels");
  assert.equal(next.view.current?.result, 56760);
  const old = await readAnalysis(db, a, q);
  assert.ok(old.format === "json" && old.view.kind === "channels");
  assert.deepEqual(old.view, { ...pinned.view, head: 3 });
  const csv = await readAnalysis(db, a, make("versions", { base: "1", format: "csv", stage: "before" }));
  assert.ok(csv.format === "csv");
  const [header, ...rows] = readCsv(csv.csv);
  const rowsByName = rows.map((row) => Object.fromEntries(header.map((h,i) => [h,row[i]])));
  assert.equal(rowsByName.filter((r) => r.section === "appended_records").length, 3);
  assert.ok(rowsByName.filter((r) => r.section === "appended_records").every((r) => r.posting_stage === "before" && r.value === ""));
  await assert.rejects(readAnalysis(db, other, request), { status: 404 });
  await add(db, other, [{ kind: "sale", name: "other-register.csv", csv: "event_id,date,channel,order_id,line_id,sku,product,units,gross,seller_discount\nHB-NEW,2026-11-10,Trendyol,OTH-01,L1,SKU-O,Öteki alan,1,15.00,0.00\n" }]);
  await assert.rejects(readAnalysis(db, other, make("returns", { version: "1", through: "2026-11-18", sale: "HB-NEW", saleChannel: "Hepsiburada" })), { status: 404 });
  await assert.rejects(readAnalysis(db, a, new URLSearchParams("view=channels&view=versions")), { status: 400 });
  await assert.rejects(readAnalysis(db, a, make("returns", { through: "2026-11-18", workspace: other.workspace.id })), { status: 400 });
  const movedBank = await add(db, a, [{ kind: "transfer", name: "later-transfer.csv", csv: "event_id,date,channel,batch_id,amount\nBANK-LATER,2026-12-05,Trendyol,TY-1117-C,1.00\n" }]);
  assert.equal(movedBank.version, 4);
  for (const view of ["channels", "returns", "versions"]) {
    const current = await readAnalysis(db, a, new URLSearchParams({ view }));
    assert.ok(current.format === "json");
    assert.equal(current.view.latest, "2026-12-05");
    assert.equal(current.view.scope.to, view === "returns" ? "2026-11-18" : "2026-11-19");
  }
  assert.equal(await ledgerHead(db, a), 4);
  assert.equal((await ledgerRows(db, a, 4)).length, first.receipt!.count + second.receipt!.count + 2);
}

test("analysis uses exact private snapshots, earlier receipts and immutable exports in PGlite", async () => {
  const db = await embeddedDatabase();
  try { await exercise(db); } finally { await db.close(); }
});

test("analysis snapshots and scoped report reading also work over native PostgreSQL", { skip: !process.env.MERIDIAN_TEST_DATABASE_URL }, async () => {
  const db = await postgresTestDatabase(process.env.MERIDIAN_TEST_DATABASE_URL!);
  try { await exercise(db); } finally { await db.close(); }
});
