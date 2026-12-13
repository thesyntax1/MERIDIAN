import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { unzipSync } from "fflate";
import { controlSamplePacks } from "../lib/control/sample";
import type { LedgerScope } from "../lib/ledger/contracts";
import type { LedgerFile } from "../lib/ledger/model";
import { reviewParams } from "../lib/reviews/location";
import { packetParams, type PacketCut } from "../lib/reviews/packet-location";
import { registerAccount, type SessionIdentity } from "./auth";
import { readReviews, writeReview } from "./close-reviews";
import { embeddedDatabase, type Database, type Query } from "./database";
import { postgresTestDatabase } from "./postgres-test-database";
import { commitLedger, previewLedger } from "./ledger/store";
import { readReviewPacket } from "./review-packet";

const today = "2026-11-18", first: LedgerScope = { version: 1, from: "2026-11-12", to: today, channel: "all" };
const secret = "SADECE-ÖZEL-GÜNLÜK · Pakette bulunmayan inceleme notu.";
const account = (db: Database) => registerAccount(db, { name: "Paket test alanı", email: `packet-${randomUUID()}@example.test`, password: "packet-disposable-check-password" });
const add = async (db: Database, a: SessionIdentity, files: readonly LedgerFile[]) => commitLedger(db, a, { files, ...(await previewLedger(db, a, { files })) });
const create = async (db: Database, a: SessionIdentity, scope: LedgerScope, title: string) => {
  const preview = await readReviews(db, a, reviewParams({ scope }), today); assert.ok(preview.kind === "proposal" && preview.fingerprint);
  return writeReview(db, a, { action: "create", requestId: randomUUID(), scope, title, note: secret, fingerprint: preview.fingerprint, confirm: true, due: today }, today);
};
async function whileReadingPins(db: Database, read: (db: Database) => ReturnType<typeof readReviewPacket>, update: () => Promise<void>) {
  let pinsRead!: () => void, resume!: () => void;
  const atPins = new Promise<void>((resolve) => { pinsRead = resolve; }), paused = new Promise<void>((resolve) => { resume = resolve; });
  const wrapped: Database = { ...db, transaction: (work) => db.transaction((tx) => {
    const query: Query["query"] = async <T extends Record<string, unknown>>(sql: string, values?: unknown[]) => {
      const result = await tx.query<T>(sql, values);
      if (sql.includes("jsonb_to_recordset")) { pinsRead(); await paused; }
      return result;
    };
    return work({ ...tx, query });
  }) };
  const pending = read(wrapped);
  try {
    await Promise.race([atPins, pending.then(() => { throw new Error("Expected pinned query inside transaction"); })]);
    await update();
  } finally { resume(); }
  return pending;
}
async function exercise(db: Database, concurrent = false) {
  const { identity: a } = await account(db), { identity: b } = await account(db);
  await add(db, a, controlSamplePacks[0]); await add(db, b, controlSamplePacks[0]);
  const all = await create(db, a, first, "İlk özel dosya"), bank = await create(db, a, { ...first, from: today, channel: "Web mağazası" }, "Özel banka incelemesi");
  const other = await create(db, b, first, "Farklı çalışma alanı dosyası");
  await writeReview(db, a, { action: "wait", id: all.id, revision: 1, requestId: randomUUID(), note: secret, due: today }, today);
  await add(db, a, controlSamplePacks[1]); await add(db, b, controlSamplePacks[1]);
  const cut: PacketCut = { version: 2, pins: [{ id: all.id, revision: 2 }, { id: bank.id, revision: 1 }] };
  const selection = packetParams(cut), zip = new URLSearchParams(selection); zip.set("format", "zip");
  const original = await readReviewPacket(db, a, selection); assert.ok(original.kind === "packet");
  assert.deepEqual(original.counts, { files: 2, changed: 2, all: 7, shared: 1, mixed: 0, links: 8 });
  assert.equal(original.files.find((f) => f.entry.id === all.id)?.entry.state, "waiting");
  const archive = reviewParams({ id: bank.id, revision: 1 }); archive.set("format", "csv");
  const difference = reviewParams({ id: bank.id, revision: 1, target: { version: 2 } }); difference.set("format", "csv");
  const oldArchive = await readReviews(db, a, archive, today), oldDifference = await readReviews(db, a, difference, today);
  const output = await readReviewPacket(db, a, zip); assert.ok(output.kind === "packet-zip");
  const unzipped = unzipSync(output.bytes);
  for (const text of [JSON.stringify(original), ...Object.values(unzipped).map((v) => Buffer.from(v).toString("utf8"))]) {
    assert.ok(!text.includes(secret) && !text.includes(a.accountId) && !text.includes(other.id) && !text.includes("Farklı çalışma alanı dosyası"));
  }
  const readForbidden = async (p: URLSearchParams) => {
    for (const f of ["json", "zip"]) { const q = new URLSearchParams(p); q.set("format", f); await assert.rejects(() => readReviewPacket(db, b, q), { status: 404 }); }
  };
  await readForbidden(selection);
  await readForbidden(packetParams({ version: 2, pins: [{ id: other.id, revision: 1 }, cut.pins[0]] }));
  await assert.rejects(() => readReviewPacket(db, a, packetParams({ version: 2, pins: [{ id: bank.id, revision: 2 }, cut.pins[0]] })), { status: 404 });
  await assert.rejects(() => readReviewPacket(db, a, packetParams({ ...cut, version: 3 })), { status: 404 });
  const update = async () => {
    await writeReview(db, a, { action: "note", id: all.id, revision: 2, requestId: randomUUID(), note: "Paketten sonra eklenen yeni not silinmemeli." }, today);
    const more = [{ kind: "transfer", name: "another.csv", csv: "event_id,date,channel,batch_id,amount\nT-PACKET-3,2026-11-18,Web mağazası,K-1116,1.00\n" }] satisfies LedgerFile[];
    assert.equal((await add(db, a, more)).version, 3);
  };
  if (concurrent) assert.deepEqual(await whileReadingPins(db, (tx) => readReviewPacket(tx, a, zip), update), output);
  else await update();
  assert.deepEqual(await readReviewPacket(db, a, selection), original);
  assert.deepEqual(await readReviewPacket(db, a, zip), output);
  const revised = await readReviewPacket(db, a, packetParams({ version: 3, pins: [{ ...cut.pins[0], revision: 3 }, cut.pins[1]] })); assert.ok(revised.kind === "packet");
  assert.notEqual(revised.seal, original.seal); assert.equal(revised.counts.all, original.counts.all + 1);
  assert.deepEqual(await readReviews(db, a, archive, today), oldArchive);
  assert.deepEqual(await readReviews(db, a, difference, today), oldDifference);
  assert.equal((await db.query<{ count: number }>("SELECT count(*)::int AS count FROM meridian.close_review_events WHERE workspace_id=$1", [a.workspace.id])).rows[0].count, 4);
  // Corrupt only our disposable test copy: a hash-shaped but unprovable basis cannot yield a partial ZIP.
  await db.query("UPDATE meridian.close_review_events SET basis=jsonb_set(basis,'{digest}',to_jsonb($3::text)) WHERE workspace_id=$1 AND review_id=$2 AND revision=1", [a.workspace.id, bank.id, "0".repeat(64)]);
  await assert.rejects(() => readReviewPacket(db, a, zip), { status: 409 });
}

test("embedded PostgreSQL serves a tenant-bound all-or-nothing packet unaffected by future journals and imports", async () => {
  const db = await embeddedDatabase(); try { await exercise(db); } finally { await db.close(); }
});

test("native PostgreSQL preserves packet isolation and ZIP bytes across concurrent journal/import writes; mismatched proofs fail closed", { skip: !process.env.MERIDIAN_TEST_DATABASE_URL, timeout: 25000 }, async () => {
  const db = await postgresTestDatabase(process.env.MERIDIAN_TEST_DATABASE_URL!); try { await exercise(db, true); } finally { await db.close(); }
});
