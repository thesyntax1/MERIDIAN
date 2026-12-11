import { randomUUID } from "node:crypto";
import type { DecisionBoundary } from "../lib/decision/location";
import { meetingExport } from "../lib/meetings/export";
import { meetingOptions } from "../lib/meetings/location";
import { assembleMeeting, meetingLimits, nextMeetingEvent, readMeetingCommand, resolveAgenda,
  type AgendaBase, type AgendaProof, type ItemState, type MeetingAction, type MeetingEvent } from "../lib/meetings/model";
import { meetingList, type MeetingSummaryInput } from "../lib/meetings/view";
import { istanbulDay } from "../lib/purchases/model";
import { ReviewError, validateReviewDue, type ReviewPeriod } from "../lib/reviews/model";
import type { PacketPin } from "../lib/reviews/packet-location";
import { hash, type SessionIdentity } from "./auth";
import { readSnapshot, type Database, type Query } from "./database";
import { loadReviewPacket } from "./review-packet";

type MeetingRow = { id: string; title: string; target_version: number; packet_seal: string; pins: PacketPin[]; created_at: string | Date };
type EventRow = { revision: number; action: MeetingAction; item_no: number | null; item_state: ItemState | null; due: string | null; note: string; created_at: string | Date };
type AgendaRow = { item_no: number; file_id: string; file_revision: number; title: string; initial_due: string; from: string; to: string; file_channel: ReviewPeriod["channel"];
  event_kind: AgendaProof["kind"] | null; event_id: string | null; event_channel: AgendaProof["channel"] | null; relation_reason: AgendaProof["reason"] | null;
  relation_change: AgendaProof["change"] | null; proof_page: number | null; event_on: string | null; version: number | null; file_name: string | null; record_no: number | null };
const iso = (at: string | Date) => new Date(at).toISOString();
const event = (r: EventRow): MeetingEvent => ({ revision: r.revision, action: r.action, item: r.item_no, note: r.note, at: iso(r.created_at),
  outcome: r.item_state === null ? null : { state: r.item_state, due: r.due } });
const agenda = (r: AgendaRow): AgendaBase => ({ no: r.item_no, pin: { id: r.file_id, revision: r.file_revision }, title: r.title,
  period: { from: r.from, to: r.to, channel: r.file_channel }, initialDue: r.initial_due,
  proof: r.event_id === null ? null : { kind: r.event_kind!, channel: r.event_channel!, id: r.event_id, on: r.event_on!, version: r.version!, origin: { file: r.file_name!, row: r.record_no! },
    reason: r.relation_reason!, change: r.relation_change!, page: r.proof_page! } });

async function detail(db: Query, w: string, id: string, revision: number | undefined, today: string) {
  const { rows: [m] } = await db.query<MeetingRow>(`SELECT id,title,target_version,packet_seal,pins,created_at FROM meridian.review_meetings WHERE workspace_id=$1 AND id=$2`, [w, id]);
  if (!m) throw new ReviewError(404, "Bu inceleme oturumu bulunamadı.");
  const { rows: journal } = await db.query<EventRow>(`SELECT revision,action,item_no,item_state,followup_on::text AS due,note,created_at FROM meridian.review_meeting_events
    WHERE workspace_id=$1 AND meeting_id=$2 AND revision <= $3 ORDER BY revision`, [w, id, revision ?? meetingLimits.revisions]);
  if (revision !== undefined && journal.at(-1)?.revision !== revision) throw new ReviewError(404, "Bu oturum revizyonu bulunamadı.");
  const { rows: items } = await db.query<AgendaRow>(`SELECT i.item_no,i.file_id,i.file_revision,i.initial_due::text,f.title,f.period_start::text AS "from",f.period_end::text AS "to",f.channel AS file_channel,
    i.event_kind,i.event_channel,i.event_id,i.relation_reason,i.relation_change,i.proof_page,l.payload->>'date' AS event_on,l.version,l.file_name,l.record_no
    FROM meridian.review_meeting_items i JOIN meridian.close_reviews f ON f.workspace_id=i.workspace_id AND f.id=i.file_id
    LEFT JOIN meridian.ledger_events l ON l.workspace_id=i.workspace_id AND l.kind=i.event_kind AND l.channel=i.event_channel AND l.event_id=i.event_id
    WHERE i.workspace_id=$1 AND i.meeting_id=$2 ORDER BY i.item_no`, [w, id]);
  return assembleMeeting({ id, title: m.title, cut: { version: m.target_version, pins: m.pins }, seal: m.packet_seal, createdAt: iso(m.created_at) },
    items.map(agenda), journal.map(event), revision === undefined ? today : null);
}
async function summaries(db: Query, workspace: string) {
  const { rows } = await db.query<{ id: string; title: string; target_version: number; revision: number; action: MeetingAction; created_at: string | Date; state: ItemState; due: string | null }>(`
    SELECT m.id,m.title,m.target_version,head.revision,head.action,head.created_at,coalesce(item.item_state,'open') AS state,
      (CASE WHEN item.item_state IS NULL THEN i.initial_due ELSE item.followup_on END)::text AS due
    FROM meridian.review_meetings m
    JOIN LATERAL (SELECT revision,action,created_at FROM meridian.review_meeting_events WHERE workspace_id=m.workspace_id AND meeting_id=m.id ORDER BY revision DESC LIMIT 1) head ON TRUE
    JOIN meridian.review_meeting_items i ON i.workspace_id=m.workspace_id AND i.meeting_id=m.id
    LEFT JOIN LATERAL (SELECT item_state,followup_on FROM meridian.review_meeting_events WHERE workspace_id=i.workspace_id AND meeting_id=i.meeting_id AND item_no=i.item_no ORDER BY revision DESC LIMIT 1) item ON TRUE
    WHERE m.workspace_id=$1`, [workspace]);
  const result = new Map<string, MeetingSummaryInput>();
  for (const r of rows) {
    let x = result.get(r.id);
    if (!x) {
      x = { id: r.id, title: r.title, version: r.target_version, revision: r.revision, state: r.action === "archive" ? "archived" : "active", at: iso(r.created_at), items: [] };
      result.set(r.id, x);
    }
    x.items.push({ state: r.state, due: r.due });
  }
  return [...result.values()];
}
export async function readMeetings(db: Database, identity: SessionIdentity, q: URLSearchParams, today = istanbulDay()) {
  const opts = meetingOptions(q), workspace = identity.workspace.id, boundary: DecisionBoundary = { workspace };
  return readSnapshot(db, async (tx) => {
    if (opts.kind === "list") return meetingList(await summaries(tx, workspace), today, opts.filters);
    const r = await detail(tx, workspace, opts.id, opts.revision, today);
    return opts.format === "json" ? r : meetingExport(r, boundary, opts.format);
  });
}

async function replay(db: Query, w: string, requestId: string, digest: string) {
  const { rows: [r] } = await db.query<{ meeting_id: string; revision: number; command_digest: string }>(`SELECT meeting_id,revision,command_digest FROM meridian.review_meeting_events WHERE workspace_id=$1 AND request_id=$2`, [w, requestId]);
  if (!r) return null;
  if (r.command_digest !== digest) throw new ReviewError(409, "Bu işlem kimliği farklı bir oturum hareketinde kullanıldı.");
  return { id: r.meeting_id, revision: r.revision, replay: true };
}
async function append(db: Query, identity: SessionIdentity, id: string, r: Omit<MeetingEvent, "at">, requestId: string, digest: string) {
  await db.query(`INSERT INTO meridian.review_meeting_events(workspace_id,meeting_id,revision,request_id,command_digest,account_id,action,item_no,item_state,followup_on,note)
    VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`, [identity.workspace.id, id, r.revision, requestId, digest, identity.accountId, r.action, r.item, r.outcome?.state ?? null, r.outcome?.due ?? null, r.note]);
  return { id, revision: r.revision, replay: false };
}
export async function writeMeeting(db: Database, identity: SessionIdentity, raw: Record<string, unknown>, today = istanbulDay()) {
  const input = readMeetingCommand(raw), w = identity.workspace.id, digest = hash(JSON.stringify([identity.accountId, input]));
  let selected: AgendaBase[] | undefined;
  if (input.action === "create") {
    const prior = await replay(db, w, input.requestId, digest);
    if (prior) return prior;
    validateReviewDue(input.due, today);
    // Authority is the exact read-only packet, never a client ZIP, record body, or latest journal head.
    const packet = await loadReviewPacket(db, identity, input.source.cut);
    if (packet.seal !== input.source.seal) throw new ReviewError(409, "Paket kimliği değişti veya doğrulanamadı. Sabit paketi yeniden açın.");
    selected = resolveAgenda(packet, input.refs, input.due);
  }
  return db.transaction(async (tx) => {
    await tx.query("SELECT id FROM meridian.workspaces WHERE id=$1 FOR UPDATE", [w]);
    const prior = await replay(tx, w, input.requestId, digest);
    if (prior) return prior;
    if (input.action !== "create") {
      const active = await detail(tx, w, input.id, undefined, today);
      return append(tx, identity, input.id, nextMeetingEvent(active, input, today), input.requestId, digest);
    }
    if (!selected) throw new Error("Missing resolved agenda");
    const { rows: [r] } = await tx.query<{ count: number }>("SELECT count(*)::integer FROM meridian.review_meetings WHERE workspace_id=$1", [w]);
    if (r.count >= meetingLimits.meetings) throw new ReviewError(409, `Bu çalışma alanında ${meetingLimits.meetings} oturum sınırına ulaşıldı.`);
    const id = randomUUID(), { cut, seal } = input.source;
    await tx.query("INSERT INTO meridian.review_meetings (workspace_id,id,title,target_version,packet_seal,pins) VALUES($1,$2,$3,$4,$5,$6::jsonb)", [w, id, input.title, cut.version, seal, JSON.stringify(cut.pins)]);
    for (const a of selected) {
      await tx.query(`INSERT INTO meridian.review_meeting_items(workspace_id,meeting_id,item_no,file_id,file_revision,initial_due,event_kind,event_channel,event_id,relation_reason,relation_change,proof_page)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`, [w, id, a.no, a.pin.id, a.pin.revision, a.initialDue, a.proof?.kind ?? null, a.proof?.channel ?? null, a.proof?.id ?? null,
        a.proof?.reason ?? null, a.proof?.change ?? null, a.proof?.page ?? null]);
    }
    return append(tx, identity, id, { revision: 1, action: "create", item: null, note: input.note, outcome: null }, input.requestId, digest);
  });
}
