import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { controlSamplePacks } from "../lib/control/sample";
import { readCsv } from "../lib/csv";
import type { LedgerScope } from "../lib/ledger/contracts";
import type { LedgerFile } from "../lib/ledger/model";
import { reviewParams } from "../lib/reviews/location";
import { radarParams, radarPaths, type RadarFormat, type RadarLocation } from "../lib/reviews/radar-location";
import { registerAccount, type SessionIdentity } from "./auth";
import { readReviews, writeReview } from "./close-reviews";
import { embeddedDatabase, type Database, type Query } from "./database";
import { postgresTestDatabase } from "./postgres-test-database";
import { commitLedger, previewLedger } from "./ledger/store";
import { readReviewRadar } from "./review-radar";

const today = "2026-11-18", tomorrow = "2026-11-19", secretNote = "Yalnız günlükte bulunan özel banka notu.";
const scope: LedgerScope = { from: "2026-11-12", to: today, channel: "all", version: 1 };
const add = async (db: Database, a: SessionIdentity, files: readonly LedgerFile[]) => commitLedger(db, a, { files, ...(await previewLedger(db, a, { files })) });
const account = (db: Database) => registerAccount(db, { name: "Radar test alanı", email: `radar-${randomUUID()}@example.test`, password: "radar-disposable-check-password" });
const view = async (db: Database, a: SessionIdentity, p?: RadarLocation, day = today) => {
  const r = await readReviewRadar(db, a, radarParams(p), day); assert.ok(r.kind === "radar"); return r;
};
const download = (db: Database, a: SessionIdentity, format: RadarFormat, stamp: string, p?: RadarLocation, day = today) => {
  const q = radarParams(p); q.set("format", format); q.set("stamp", stamp); return readReviewRadar(db, a, q, day);
};
const dossier = async (db: Database, a: SessionIdentity, title: string, period = scope, due = today) => {
  const preview = await readReviews(db, a, reviewParams({ scope: period }), today); assert.ok(preview.kind === "proposal" && preview.fingerprint);
  return writeReview(db, a, { action: "create", requestId: randomUUID(), title, scope: period, due, note: secretNote, fingerprint: preview.fingerprint, confirm: true }, today);
};
const event = (id: string, revision: number, action: string, extra = {}) => ({ action, id, revision, requestId: randomUUID(), note: secretNote, ...extra });
const archive = async (db: Database, a: SessionIdentity, id: string) => {
  const q = reviewParams({ id, revision: 1 }); q.set("format", "csv"); return readReviews(db, a, q, today);
};

async function exercise(db: Database) {
  const { identity: a } = await account(db), { identity: b } = await account(db);
  assert.equal((await view(db, a)).head, 0);
  await add(db, a, controlSamplePacks[0]); await add(db, b, controlSamplePacks[0]);
  const main = await dossier(db, a, "=Kâr, ekstre ve banka");
  const bank = await dossier(db, a, "Web bankası", { ...scope, from: today, channel: "Web mağazası" }, "2026-11-25");
  const outside = await dossier(db, b, "Başka alanın dosyası");
  const saved = await archive(db, a, main.id);
  const initial = await view(db, a);
  assert.deepEqual([initial.head, initial.counts.all, initial.counts.today, initial.counts.soon, initial.calendarCount], [1, 2, 1, 1, 2]);
  assert.ok(initial.items.items.every((r) => r.evidence === "same"));
  const other = await view(db, b); assert.equal(other.items.items[0].id, outside.id);
  assert.ok(!JSON.stringify(initial).includes(outside.id) && !JSON.stringify(other).includes(main.id));
  for (const format of ["csv", "ics"] as const) {
    const out = await download(db, a, format, initial.stamp); assert.ok(out.kind === "radar-export");
    assert.ok(!out.text.includes(secretNote) && !out.text.includes(a.accountId) && !out.text.includes(outside.id));
    await assert.rejects(() => download(db, b, format, initial.stamp), { status: 409 });
    await assert.rejects(() => download(db, a, format, initial.stamp, undefined, tomorrow), { status: 409 });
  }
  await writeReview(db, a, event(main.id, 1, "wait", { due: today }), today);
  await assert.rejects(() => download(db, a, "csv", initial.stamp), { status: 409 });
  const waiting = await view(db, a, { state: "waiting", channel: "all", q: "kar" }, tomorrow);
  assert.deepEqual(waiting.items.items.map((r) => [r.id, r.revision, r.state, r.timing]), [[main.id, 2, "waiting", "overdue"]]);
  assert.equal((await view(db, a, { channel: "all" })).items.count, 1);
  assert.equal((await view(db, a, { channel: "Web mağazası" })).items.items[0].id, bank.id);

  const after = [{ kind: "transfer", name: "outside.csv", csv: "event_id,date,channel,batch_id,amount\nOUTSIDE,2026-11-19,Web mağazası,K-1116,0.00\n" }] satisfies LedgerFile[];
  assert.equal((await add(db, a, after)).version, 2);
  await assert.rejects(() => download(db, a, "ics", waiting.stamp, waiting.filters, tomorrow), { status: 409 });
  const unaffected = await view(db, a); assert.equal(unaffected.counts.changed, 0); assert.equal(unaffected.counts.unrelated, 2);
  assert.ok(unaffected.items.items.every((r) => r.evidence === "unrelated" && !radarPaths({ workspace: a.workspace.id }, r, 2).proof));
  const live = await readReviews(db, a, reviewParams({ id: main.id }), today); assert.ok(live.kind === "detail" && !live.pinned);
  await writeReview(db, a, event(main.id, 2, "finish", { expectedVersion: 2, fingerprint: live.comparison.fingerprint, confirm: true }), today);
  assert.equal((await add(db, a, controlSamplePacks[1])).version, 3);
  const allChanged = await view(db, a, { attention: "changed" });
  assert.deepEqual([allChanged.counts.changed, allChanged.items.count, allChanged.calendarCount], [2, 2, 1]);
  const completed = allChanged.items.items.find((r) => r.id === main.id)!;
  assert.deepEqual([completed.revision, completed.version, completed.evidence, completed.state, completed.timing], [3, 1, "changed", "reviewed", "none"]);
  const links = radarPaths({ workspace: a.workspace.id }, completed, 3);
  assert.ok(links.proof && links.proof.includes("revision=3&compareVersion=3&workspace="));
  const proof = await readReviews(db, a, reviewParams({ id: main.id, revision: 3, target: { version: 3 } }), today);
  assert.ok(proof.kind === "difference" && proof.state === "changed" && proof.items.count === 5);
  const csv = await download(db, a, "csv", allChanged.stamp, { ...allChanged.filters, page: 2 }); assert.ok(csv.kind === "radar-export");
  assert.equal(readCsv(csv.text).length, 4);
  assert.ok(csv.text.includes(links.proof) && csv.text.includes("'=Kâr, ekstre ve banka"));
  const calendar = await download(db, a, "ics", allChanged.stamp, allChanged.filters); assert.ok(calendar.kind === "radar-export");
  const unfolded = calendar.text.replace(/\r\n /g, "");
  assert.ok(unfolded.includes(`close-review-${bank.id}@meridian.local`) && !unfolded.includes(main.id));
  const reviewed = await view(db, a, { state: "reviewed" });
  await assert.rejects(() => download(db, a, "ics", reviewed.stamp, reviewed.filters), { status: 400 });
  assert.deepEqual(await archive(db, a, main.id), saved, "radar and later evidence do not move a saved file CSV");
  assert.deepEqual(await view(db, b), other, "journal heads and version anchors are tenant scoped");
}

test("private radar on embedded PostgreSQL reads latest event and saved basis, both exports stay in scope", async () => {
  const db = await embeddedDatabase(); try { await exercise(db); } finally { await db.close(); }
});

test("private radar matches native PostgreSQL and remains on one snapshot during concurrent journal and ledger writes", { skip: !process.env.MERIDIAN_TEST_DATABASE_URL }, async () => {
  const db = await postgresTestDatabase(process.env.MERIDIAN_TEST_DATABASE_URL!);
  try {
    await exercise(db);
    const { identity: a } = await account(db);
    await add(db, a, controlSamplePacks[0]);
    const { id } = await dossier(db, a, "Eşzamanlı okuma");
    const before = await view(db, a);
    let touched!: () => void, resume!: () => void;
    const headRead = new Promise<void>((r) => { touched = r; }), pause = new Promise<void>((r) => { resume = r; });
    const pendingDb: Database = { ...db, transaction: (work) => db.transaction((tx) => {
      const query: Query["query"] = async <T extends Record<string, unknown>>(sql: string, params?: unknown[]) => {
        const rows = await tx.query<T>(sql, params);
        if (sql.includes("coalesce(max(version), 0)")) { touched(); await pause; }
        return rows;
      };
      return work({ ...tx, query });
    }) };
    const pending = view(pendingDb, a);
    try {
      await Promise.race([headRead, pending.then(() => { throw new Error("Head query not observed"); })]);
      await add(db, a, controlSamplePacks[1]);
      await writeReview(db, a, event(id, 1, "wait", { due: "2026-11-20" }), today);
    } finally { resume(); }
    assert.deepEqual(await pending, before);
    const after = await view(db, a);
    assert.deepEqual([after.head, after.items.items[0].revision, after.counts.changed, after.counts.soon], [2, 2, 1, 1]);
  } finally { await db.close(); }
});
