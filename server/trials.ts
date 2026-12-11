import { randomUUID } from "node:crypto";
import type { LedgerBook } from "../lib/ledger/book";
import { ledgerRules, type StoredRow } from "../lib/ledger/model";
import { istanbulDay } from "../lib/purchases/model";
import { trialList, trialListOptions } from "../lib/trials/list";
import { basisMaterial, observedSku, trialReview } from "../lib/trials/measure";
import { freezeModel, nextTrialState, readTrialCommand, readTrialSeed, trialId, trialLimits, trialRules, trialTransitions, TrialError, type Measurement, type TrialBasis, type TrialDetail, type TrialEntry, type TrialEvent, type TrialRecord, type TrialReview, type TrialState } from "../lib/trials/model";
import { hash, type SessionIdentity } from "./auth";
import { readSnapshot, type Database, type Query } from "./database";
import { ledgerHead, validatedBook } from "./ledger/store";

type StoredTrial = Omit<TrialRecord, "id" | "createdAt">;
type RecordRow = { id: string; payload: StoredTrial; created_at: Date | string };
type EventRow = { revision: number; action: TrialEvent["action"]; status: TrialState; note: string; created_at: Date | string; measurement: Measurement | null };
const eventView = ({ revision, action, status, note, created_at, measurement }: EventRow): TrialEvent => ({ revision, action, status, note, at: new Date(created_at).toISOString(), measurement });
const recordView = (row: RecordRow): TrialRecord => ({ ...row.payload, id: row.id, createdAt: new Date(row.created_at).toISOString() });
const evidenceDigest = (book: LedgerBook<StoredRow>, basis: TrialBasis) => hash(JSON.stringify([trialRules, ledgerRules, basis.sku, basis.channel, basis.from, basis.to, basisMaterial(book, basis, basis)]));
const reviewAt = (record: TrialRecord, book: LedgerBook<StoredRow>, version: number, today: string) => trialReview(record, book, version, today,
  () => record.ledgerRules !== ledgerRules || (version !== record.basis.version && evidenceDigest(book, record.basis) !== record.basisDigest));

async function findRecord(db: Query, workspace: string, id: string) {
  const { rows: [row] } = await db.query<RecordRow>("SELECT id,payload,created_at FROM meridian.decision_trials WHERE workspace_id = $1 AND id = $2", [workspace, id]);
  if (!row) throw new TrialError(404, "Bu karar kaydı bulunamadı.");
  return recordView(row);
}
async function history(db: Query, workspace: string, id: string, limit: number = trialLimits.revisions) {
  const { rows } = await db.query<EventRow>(`SELECT revision,action,status,note,created_at,measurement FROM meridian.decision_trial_events
    WHERE workspace_id = $1 AND trial_id = $2 ORDER BY revision DESC LIMIT $3`, [workspace, id, limit]);
  return rows.map(eventView);
}
export async function readTrialBoard(db: Database, identity: SessionIdentity, query: URLSearchParams, today = istanbulDay()) {
  const filter = trialListOptions(query);
  return readSnapshot(db, async (tx) => {
    const { rows } = await tx.query<RecordRow & { status: TrialState; revision: number }>(`SELECT t.id,t.payload,t.created_at,e.status,e.revision
      FROM meridian.decision_trials t JOIN LATERAL (SELECT status,revision FROM meridian.decision_trial_events
      WHERE workspace_id = t.workspace_id AND trial_id = t.id ORDER BY revision DESC LIMIT 1) e ON TRUE
      WHERE t.workspace_id = $1 ORDER BY t.created_at DESC,t.id LIMIT $2`, [identity.workspace.id, trialLimits.records]);
    const entries: TrialEntry[] = rows.map((row) => ({ id: row.id, createdAt: new Date(row.created_at).toISOString(), title: row.payload.title, product: row.payload.product,
      channel: row.payload.basis.channel, sku: row.payload.basis.sku, window: row.payload.window, status: row.status, revision: row.revision }));
    return trialList(entries, today, filter);
  });
}
export async function readTrialDetail(db: Database, identity: SessionIdentity, id: string, today = istanbulDay()): Promise<TrialDetail> {
  const key = trialId(id), workspace = identity.workspace.id;
  return readSnapshot(db, async (tx) => {
    const saved = await findRecord(tx, workspace, key);
    const events = await history(tx, workspace, key);
    if (!events.length) throw new Error("Missing decision journal");
    const { status, revision } = events[0];
    const { basisDigest: _digest, ...record } = saved;
    let review: TrialReview | null = null;
    if (status === "tracking") {
      if (today < saved.window.review) review = { state: "window_open" };
      else {
        const version = await ledgerHead(tx, identity);
        review = reviewAt(saved, await validatedBook(tx, identity, version), version, today);
      }
    }
    return { record, status, revision, asOf: today, events, review };
  });
}

async function replay(db: Query, workspace: string, requestId: string, digest: string) {
  const { rows: [row] } = await db.query<{ trial_id: string; revision: number; command_digest: string }>(`SELECT trial_id,revision,command_digest
    FROM meridian.decision_trial_events WHERE workspace_id = $1 AND request_id = $2`, [workspace, requestId]);
  if (!row) return null;
  if (row.command_digest !== digest) throw new TrialError(409, "Bu işlem kimliği farklı bir karar hareketinde kullanıldı.");
  return { id: row.trial_id, revision: row.revision, replay: true };
}
async function append(db: Query, identity: SessionIdentity, id: string, revision: number, requestId: string, digest: string, action: TrialEvent["action"], status: TrialState, note: string, measurement: Measurement | null = null) {
  await db.query(`INSERT INTO meridian.decision_trial_events
    (workspace_id,trial_id,revision,request_id,command_digest,account_id,action,status,note,measurement,measured_version)
    VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::jsonb,$11)`, [identity.workspace.id, id, revision, requestId, digest, identity.accountId, action, status, note,
    measurement ? JSON.stringify(measurement) : null, measurement?.version ?? null]);
  return { id, revision, replay: false };
}

export async function createTrial(db: Database, identity: SessionIdentity, raw: Record<string, unknown>, today = istanbulDay()) {
  const { requestId, ...seed } = readTrialSeed(raw);
  const digest = hash(JSON.stringify(["create", seed]));
  const workspace = identity.workspace.id;
  return db.transaction(async (tx) => {
    await tx.query("SELECT id FROM meridian.workspaces WHERE id = $1 FOR UPDATE", [workspace]);
    const duplicate = await replay(tx, workspace, requestId, digest);
    if (duplicate) return duplicate;
    const { rows: [count] } = await tx.query<{ n: number }>("SELECT count(*)::int AS n FROM meridian.decision_trials WHERE workspace_id = $1", [workspace]);
    if (count.n >= trialLimits.records) throw new TrialError(409, "Çalışma alanının karar defteri sınırına ulaşıldı.");
    const { basis } = seed;
    if (basis.to > today) throw new TrialError(400, "Gelecekteki bir dönem karar tabanı olamaz.");
    if (basis.version > await ledgerHead(tx, identity)) throw new TrialError(404, "Taban defter sürümü bulunamadı.");
    const book = await validatedBook(tx, identity, basis.version);
    const observed = observedSku(book, basis, basis);
    if (!observed) throw new TrialError(404, "Bu SKU’nun seçili taban döneminde kâr hareketi yok.");
    const id = randomUUID();
    const payload: StoredTrial = { ...seed, rules: trialRules, ledgerRules, model: freezeModel(seed.plan.input), product: observed.product, baseline: observed.stats, basisDigest: evidenceDigest(book, basis) };
    await tx.query("INSERT INTO meridian.decision_trials (workspace_id,id,ledger_version,payload) VALUES ($1,$2,$3,$4::jsonb)", [workspace, id, basis.version, JSON.stringify(payload)]);
    return append(tx, identity, id, 1, requestId, digest, "create", "draft", seed.hypothesis);
  });
}

export async function changeTrial(db: Database, identity: SessionIdentity, raw: Record<string, unknown>, today = istanbulDay()) {
  const input = readTrialCommand(raw);
  const digest = hash(JSON.stringify(input));
  const workspace = identity.workspace.id;
  return db.transaction(async (tx) => {
    await tx.query("SELECT id FROM meridian.workspaces WHERE id = $1 FOR UPDATE", [workspace]);
    const duplicate = await replay(tx, workspace, input.requestId, digest);
    if (duplicate) return duplicate;
    const record = await findRecord(tx, workspace, input.trial);
    const [prior] = await history(tx, workspace, record.id, 1);
    if (!prior || prior.revision !== input.revision) throw new TrialError(409, "Karar kaydı değişti. Güncel revizyonu tekrar açın.");
    if (!trialTransitions[prior.status].includes(input.action)) throw new TrialError(409, "Bu karar durumunda işlem yapılamaz.");
    if (prior.revision >= trialLimits.revisions || (prior.revision === trialLimits.revisions - 1 && (input.action === "start" || input.action === "note")))
      throw new TrialError(409, "Karar hareket sınırı doldu; son kayıt yalnız sonuç veya iptal için ayrılır.");
    let measurement: Measurement | null = null;
    if (input.action === "measure") {
      if (today < record.window.review) throw new TrialError(409, "İnceleme günü gelmeden ölçüm sabitlenemez.");
      const version = await ledgerHead(tx, identity);
      if (version !== input.expectedVersion) throw new TrialError(409, "Finans defteri güncellendi. Ölçüm dayanağını tekrar inceleyin.");
      const review = reviewAt(record, await validatedBook(tx, identity, version), version, today);
      if (review.state !== "ready") throw new TrialError(409, review.state === "window_open" ? "İnceleme günü gelmeden ölçüm sabitlenemez." : "Kanal kayıtları takip kesimine yetişmedi.");
      measurement = review.preview;
    }
    return append(tx, identity, record.id, prior.revision + 1, input.requestId, digest, input.action, nextTrialState(prior.status, input.action), input.note, measurement);
  });
}
