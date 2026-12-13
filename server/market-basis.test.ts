import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { basisParams, linkedExamplePin, marketPin } from "../lib/expansion/basis-location";
import { growthSamplePacks } from "../lib/growth/sample";
import type { LedgerFile } from "../lib/ledger/model";
import { registerAccount, type SessionIdentity } from "./auth";
import { embeddedDatabase, type Database } from "./database";
import { postgresTestDatabase } from "./postgres-test-database";
import { readMarketBasis } from "./ledger/market-basis";
import { commitLedger, ledgerHead, ledgerRows, previewLedger } from "./ledger/store";

const today = "2026-11-20";
const register = async (db: Database) => (await registerAccount(db, { name: "Maliyet köprüsü testi", email: `market-${randomUUID()}@example.test`, password: "disposable-market-tests-password" })).identity;
const add = async (db: Database, who: SessionIdentity, files: readonly LedgerFile[]) => commitLedger(db, who, { files, ...(await previewLedger(db, who, { files })) });

async function exercise(db: Database) {
  const a = await register(db), b = await register(db), pin = basisParams(linkedExamplePin);
  await assert.rejects(readMarketBasis(db, a, pin, today), { status: 404 });
  for (const pack of growthSamplePacks) await add(db, a, pack);
  for (const pack of growthSamplePacks) await add(db, b, pack.map((f) => ({ ...f, name: `b-${f.name}`,
    csv: f.csv.replaceAll("Kamp Termosu", "Diğer Termos").replaceAll(",cogs,210.00,", ",cogs,250.00,") })));
  const [ra, rb] = await Promise.all([readMarketBasis(db, a, pin, today), readMarketBasis(db, b, pin, today)]);
  assert.deepEqual([ra.head, ra.total, ra.unit, ra.lines, ra.product], [2, 168_000, 21_000, 8, "Kamp Termosu"]);
  assert.deepEqual([rb.head, rb.total, rb.unit, rb.lines, rb.product], [2, 200_000, 25_000, 8, "Diğer Termos"]);
  assert.ok(ra.proof.every(({ file, version }) => file === "ornek-portfoy-giderleri.csv" && version === 1));
  assert.ok(rb.proof.every(({ file }) => file.startsWith("b-")));
  const raw = JSON.stringify(ra); for (const key of ["orderId", "gross", "refund", "commission", a.workspace.id, b.workspace.id]) assert.ok(!raw.includes(key));
  const future = new URLSearchParams(pin); future.set("to", "2026-11-21");
  await assert.rejects(readMarketBasis(db, a, future, today), { status: 400 });
  const rawQuery = new URLSearchParams(pin); rawQuery.append("workspace", b.workspace.id);
  await assert.rejects(readMarketBasis(db, a, rawQuery, today), { status: 400 });
  const prior = await ledgerRows(db, a, 2);
  await add(db, a, [{ kind: "charge", name: "fiyat-duzeltmesi.csv", csv: "event_id,date,channel,sale_id,category,amount,cash_source\nEX-V3,2026-11-18,Trendyol,T-G-701-1,cogs,8.00,external\n" }]);
  const preserved = await readMarketBasis(db, a, pin, today);
  assert.deepEqual(preserved, { ...ra, head: 3 });
  const next = await readMarketBasis(db, a, basisParams(marketPin("portfolio", { ...linkedExamplePin.scope, version: 3 }, linkedExamplePin.sku)!), today);
  assert.deepEqual([next.total, next.unit, next.proofCount], [168_800, 21_100, 9]);
  assert.equal(next.proof.length, 8);
  assert.ok(next.proof.some(({ id, version }) => id === "EX-V3" && version === 3));
  assert.equal(await ledgerHead(db, a), 3); assert.equal(await ledgerHead(db, b), 2);
  assert.deepEqual(await ledgerRows(db, a, 2), prior);
}

test("market basis uses only the authenticated ledger and exact version, with no writes (PGlite)", async () => {
  const db = await embeddedDatabase();
  try { await exercise(db); } finally { await db.close(); }
});

const native = process.env.MERIDIAN_TEST_DATABASE_URL;
test("market basis tenant and version controls hold on PostgreSQL", { skip: !native }, async () => {
  const db = await postgresTestDatabase(native!);
  try { await exercise(db); } finally { await db.close(); }
});
