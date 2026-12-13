import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { controlSamplePacks } from "../lib/control/sample";
import { readCsv } from "../lib/csv";
import type { MeetingFormat } from "../lib/meetings/location";
import { packetParams } from "../lib/reviews/packet-location";
import { registerAccount, readSession, type SessionIdentity } from "./auth";
import { readReviews, writeReview } from "./close-reviews";
import { embeddedDatabase, type Database } from "./database";
import { postgresTestDatabase } from "./postgres-test-database";
import { commitLedger, ledgerHead, previewLedger } from "./ledger/store";
import { readMeetings, writeMeeting } from "./review-meetings";
import { loadReviewPacket, readReviewPacket } from "./review-packet";
import { migrations } from "./schema";

const today = "2026-11-18", nextDay = "2026-11-19", name = "=Kasım, banka takip oturumu", note = "ÖZEL GÜNDEM NOTU; sadece tutanak ve günlük.", oldFileNote = "DOSYA GÜNLÜĞÜNE ÖZEL NOT";
const account = (db: Database) => registerAccount(db, { email: `meeting-${randomUUID()}@example.test`, name: "Oturum testi", password: "disposable-meeting-suite-passphrase" });
const form = <T extends Record<string, unknown>>(fields: T) => ({ requestId: randomUUID(), ...fields });
async function upload(db: Database, identity: SessionIdentity, files: unknown) {
  return commitLedger(db, identity, { files, ...(await previewLedger(db, identity, { files })) });
}
async function source(db: Database) {
  const a = await account(db), who = a.identity;
  await upload(db, who, controlSamplePacks[0]);
  async function create(channel: string, title: string) {
    const scope = { version: 1, from: channel === "Trendyol" ? "2026-11-12" : today, to: today, channel };
    const proposal = await readReviews(db, who, new URLSearchParams({ ...scope, version: "1" }), today);
    assert.ok(proposal.kind === "proposal" && proposal.fingerprint);
    return writeReview(db, who, form({ action: "create", scope, title, note: oldFileNote, due: today, fingerprint: proposal.fingerprint, confirm: true }), today);
  }
  const web = await create("Web mağazası", "=Banka, sıfır kontrolü"), all = await create("all", "Kasım satış dayanağı"), ty = await create("Trendyol", "Trendyol gider dayanağı");
  await upload(db, who, controlSamplePacks[1]);
  const cut = { version: 2, pins: [web, all, ty].map(({ id, revision }) => ({ id, revision })) }, q = new URLSearchParams(packetParams(cut));
  // API canonicalizes pin order in both modes.
  const p = await loadReviewPacket(db, who, cut);
  const ref = { file: web.id, event: { kind: "transfer", channel: "Web mağazası", id: "BK-W15-ZERO" } };
  const seed = form({ action: "create", refs: [ref, { file: all.id }], source: { ...p.cut, seal: p.seal }, title: name, due: today, note, confirm: true });
  return { a, who, web, all, ty, p, ref, seed, q };
}
const scopeQ = (id: string, r?: number, f: MeetingFormat = "json") => { const p = new URLSearchParams({ id, format: f }); if (r) p.set("revision", String(r)); return p; };
async function get(db: Database, who: SessionIdentity, id: string, r?: number, day = today) {
  const d = await readMeetings(db, who, scopeQ(id, r), day); assert.equal(d.kind, "meeting"); return d;
}
async function list(db: Database, who: SessionIdentity, q = "", day = today) {
  const d = await readMeetings(db, who, new URLSearchParams(q), day); assert.equal(d.kind, "meetings"); return d;
}
async function getExport(db: Database, who: SessionIdentity, id: string, revision: number, f: MeetingFormat, day = today) {
  const d = await readMeetings(db, who, scopeQ(id, revision, f), day); assert.equal(d.kind, "meeting-export"); return d;
}
async function legacyState(db: Database, w: string) {
  return Promise.all([ ["ledger_imports", "version"], ["ledger_events", "kind,channel,event_id"], ["close_reviews", "id"], ["close_review_events", "review_id,revision"] ].map(async ([t, sort]) =>
    (await db.query(`SELECT * FROM meridian.${t} WHERE workspace_id=$1 ORDER BY ${sort}`, [w])).rows));
}

async function exercise(db: Database) {
  const { who, p, web, ty, seed, ref, q } = await source(db), other = (await account(db)).identity;
  const w = who.workspace.id, w2 = other.workspace.id;
  const ledgerBefore = await legacyState(db, w);
  await upload(db, other, controlSamplePacks[0]); await upload(db, other, controlSamplePacks[1]);
  await assert.rejects(() => writeMeeting(db, other, seed, today), { status: 404 });
  await assert.rejects(() => writeMeeting(db, who, { ...seed, source: { ...p.cut, seal: "0".repeat(64) } }, today), { status: 409 });
  await assert.rejects(() => writeMeeting(db, who, { ...seed, refs: [...(seed.refs as object[]), { ...ref, file: ty.id }] }, today), { status: 404 });
  assert.equal((await list(db, who)).items.count, 0);
  const [first, repeat] = await Promise.all([writeMeeting(db, who, seed, today), writeMeeting(db, who, seed, today)]), id = first.id;
  assert.deepEqual([repeat.id, first.revision, repeat.revision, [first.replay, repeat.replay].filter(Boolean).length], [id, 1, 1, 1]);
  assert.equal((await writeMeeting(db, who, { ...seed, refs: [...(seed.refs as object[])].reverse() }, "2026-11-20")).replay, true);
  await assert.rejects(() => writeMeeting(db, who, { ...seed, note: "Başka bir hareketin notu." }, today), { status: 409 });
  assert.equal((await list(db, other)).items.count, 0);
  await assert.rejects(() => get(db, other, id), { status: 404 });
  await assert.rejects(() => getExport(db, other, id, 1, "ics"), { status: 404 });
  assert.equal((await list(db, who, "state=active&attention=today&q=KASIM")).items.count, 1);
  assert.equal((await list(db, who, "attention=overdue", nextDay)).counts.overdue, 2);
  const fixed = await get(db, who, id, 1), i = fixed.items.find((r) => r.pin.id === web.id)!;
  assert.deepEqual([i.proof?.id, i.proof?.channel, i.pin.revision], ["BK-W15-ZERO", "Web mağazası", 1]);
  const old = await Promise.all((["csv", "txt", "ics"] as const).map((f) => getExport(db, who, id, 1, f)));
  assert.ok(readCsv(old[0].text).slice(1).every((r) => r[4] === "'=Kasım, banka takip oturumu"));
  assert.match(old[0].text, /'=Banka, sıfır kontrolü/);
  assert.match(old[1].text, /ÖZEL GÜNDEM NOTU/); assert.doesNotMatch(old[1].text, new RegExp(oldFileNote));
  assert.doesNotMatch(`${old[0].text}${old[2].text}`, /ÖZEL GÜNDEM NOTU/);
  assert.equal(old[2].text.match(/BEGIN:VEVENT/g)?.length, 2);
  const measure = () => get(db, who, id), common = { id, revision: 1, item: i.no, note: "Dayanağın ek belgesi beklenecek." };
  await assert.rejects(() => writeMeeting(db, other, form({ ...common, action: "note" }), today), { status: 404 });
  await assert.rejects(() => writeMeeting(db, who, form({ id, revision: 1, action: "archive", note, confirm: true }), today), { status: 409 });
  const race = await Promise.allSettled([writeMeeting(db, who, form({ ...common, action: "note" }), today), writeMeeting(db, who, form({ ...common, action: "wait", due: nextDay }), today)]);
  assert.equal(race.filter((x) => x.status === "fulfilled").length, 1);
  assert.ok(race.some((x) => x.status === "rejected" && x.reason.status === 409));
  assert.equal((await measure()).revision, 2);
  const update = async (action: string, item: number, fields: Record<string, unknown> = {}) => writeMeeting(db, who, form({ id, revision: (await measure()).revision, action, item, note, ...fields }), today);
  if ((await measure()).items[i.no - 1].state !== "waiting") await update("wait", i.no, { due: nextDay });
  const dueReport = await list(db, who, "attention=soon");
  assert.deepEqual([dueReport.items.count, dueReport.items.items[0].waiting, dueReport.counts.today, dueReport.counts.soon], [1, 1, 1, 1]);
  await update("resume", i.no, { due: nextDay });
  await update("resolve", i.no);
  assert.equal((await measure()).items[i.no - 1].due, null);
  await update("reopen", i.no, { due: nextDay });
  await update("resolve", i.no);
  await update("resolve", fixed.items.find((r) => r.no !== i.no)!.no);
  const archiveCmd = form({ id, revision: (await measure()).revision, action: "archive", confirm: true, note: "Gündem kararlarıyla birlikte sabit arşiv." });
  const archive = await writeMeeting(db, who, archiveCmd, today);
  assert.equal((await writeMeeting(db, who, archiveCmd, nextDay)).replay, true);
  assert.deepEqual([(await measure()).state, (await list(db, who, "state=archived")).items.count, (await list(db, who)).counts.openItems], ["archived", 1, 0]);
  await assert.rejects(() => getExport(db, who, id, archive.revision, "ics"), { status: 400 });
  await assert.rejects(() => update("note", i.no), { status: 409 });
  await assert.rejects(() => get(db, who, id, 120), { status: 404 });
  assert.deepEqual(await legacyState(db, w), ledgerBefore);
  // Composite references prevent attaching another tenant's ledger version, file, or account through a wrong workspace key.
  await assert.rejects(() => db.query(`INSERT INTO meridian.review_meeting_items(workspace_id,meeting_id,item_no,file_id,file_revision,initial_due) VALUES($1,$2,12,$3,1,$4)`, [w2, id, web.id, today]), { code: "23503" });
  await assert.rejects(() => db.query(`INSERT INTO meridian.review_meeting_events(workspace_id,meeting_id,revision,request_id,command_digest,account_id,action,item_no,item_state,followup_on,note)
    VALUES ($1,$2,119,$3,$4,$5,'note',1,'open',$6,$7)`, [w, id, randomUUID(), "0".repeat(64), other.accountId, today, note]), { code: "23503" });
  q.set("format", "zip"); const original = await readReviewPacket(db, who, q);
  await writeReview(db, who, form({ action: "note", id: web.id, revision: 1, note: "Sonraki dosya notu tutanağı değiştirmez." }), today);
  await upload(db, who, [{ kind: "transfer", name: "new-meeting-bank.csv", csv: `event_id,date,channel,batch_id,amount\nMEETING-AFTER,${today},Web mağazası,K-1116,1.00\n` }]);
  assert.equal(await ledgerHead(db, who), 3);
  assert.deepEqual(await readReviewPacket(db, who, q), original);
  assert.deepEqual(await get(db, who, id, 1, nextDay), fixed);
  assert.deepEqual(await Promise.all((["csv", "txt", "ics"] as const).map((f) => getExport(db, who, id, 1, f, nextDay))), old);
}

test("meeting journals isolate two workspaces, serialize concurrent revisions and freeze packet/exports in embedded PostgreSQL", async () => {
  const db = await embeddedDatabase(); try { await exercise(db); } finally { await db.close(); }
});
test("the same meeting constraints and concurrent receipts hold on native PostgreSQL", { skip: !process.env.MERIDIAN_TEST_DATABASE_URL }, async () => {
  const db = await postgresTestDatabase(process.env.MERIDIAN_TEST_DATABASE_URL!); try { await exercise(db); } finally { await db.close(); }
});

test("an additive schema-8 upgrade preserves populated v7 archives and sessions and persists the first meeting", async () => {
  const dataDir = await mkdtemp(join(tmpdir(), "meridian-meeting-upgrade-"));
  let db: Database | undefined;
  try {
    const cn = new PGlite(dataDir); await cn.waitReady;
    const v7: Database = { query: (s, params) => cn.query(s, params), exec: (s) => cn.exec(s), transaction: (fn) => cn.transaction((tx) => fn({ query: (s, params) => tx.query(s, params), exec: (s) => tx.exec(s) })), close: () => cn.close() };
    db = v7;
    for (const m of migrations) if (m.version < 8) await v7.exec(m.sql);
    await v7.exec("CREATE TABLE meridian.schema_versions (version integer PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now()); INSERT INTO meridian.schema_versions(version) VALUES (1),(2),(3),(4),(5),(6),(7);");
    const { a, who, q, seed } = await source(v7); q.set("format", "zip");
    const original = await readReviewPacket(v7, who, q), rows = await legacyState(v7, who.workspace.id);
    await v7.close(); db = undefined;
    db = await embeddedDatabase(dataDir);
    const after = await readSession(db, a.token); assert.deepEqual(after, who);
    assert.deepEqual((await db.query("SELECT version FROM meridian.schema_versions ORDER BY version")).rows, migrations.map(({ version }) => ({ version })));
    assert.deepEqual(await readReviewPacket(db, who, q), original);
    assert.deepEqual(await legacyState(db, who.workspace.id), rows);
    assert.equal((await list(db, who)).items.count, 0);
    const { id } = await writeMeeting(db, who, seed, today), d = await getExport(db, who, id, 1, "txt");
    await db.close(); db = undefined; db = await embeddedDatabase(dataDir);
    assert.deepEqual(await getExport(db, who, id, 1, "txt"), d);
    assert.deepEqual(await legacyState(db, who.workspace.id), rows);
  } finally { try { await db?.close(); } finally { await rm(dataDir, { recursive: true, force: true }); } }
});
