import { ReviewError, type ReviewBasis, type ReviewEntry, type ReviewPeriod } from "../lib/reviews/model";
import { buildReviewPacket, type PacketInput } from "../lib/reviews/packet";
import { packetResponse } from "../lib/reviews/packet-export";
import { packetOptions, type PacketCut } from "../lib/reviews/packet-location";
import { hash, type SessionIdentity } from "./auth";
import { readSnapshot, type Database } from "./database";
import { ledgerHead, validatedBook } from "./ledger/store";

type Row = { id: string; title: string; period_start: string; period_end: string; channel: ReviewPeriod["channel"]; created_at: string | Date;
  revision: number; version: number; status: ReviewEntry["state"]; due: string | null; event_at: string | Date; basis: ReviewBasis | null };

export async function loadReviewPacket(db: Database, identity: SessionIdentity, cut: PacketCut) {
  const workspace = identity.workspace.id;
  const { book, files } = await readSnapshot(db, async (tx) => {
    if (cut.version > await ledgerHead(tx, identity)) throw new ReviewError(404, "Bu sabit defter sürümü bulunamadı.");
    const { rows } = await tx.query<Row>(`SELECT f.id,f.title,f.period_start::text,f.period_end::text,f.channel,f.created_at,
      e.revision,e.basis_version AS version,e.status,e.followup_on::text AS due,e.created_at AS event_at,b.basis
      FROM jsonb_to_recordset($2::jsonb) AS p(id uuid, revision integer)
      JOIN meridian.close_reviews f ON f.workspace_id=$1 AND f.id=p.id
      JOIN meridian.close_review_events e ON e.workspace_id=f.workspace_id AND e.review_id=f.id AND e.revision=p.revision
      LEFT JOIN LATERAL (SELECT basis FROM meridian.close_review_events
        WHERE workspace_id=f.workspace_id AND review_id=f.id AND revision<=e.revision AND basis IS NOT NULL ORDER BY revision DESC LIMIT 1) b ON TRUE`,
      [workspace, JSON.stringify(cut.pins)]);
    if (rows.length !== cut.pins.length) throw new ReviewError(404, "Paketin bir dosyası veya revizyonu bulunamadı. Kısmi paket açılmadı.");
    if (rows.some((r) => r.version > cut.version)) throw new ReviewError(400, "Paketin defter sürümü, seçilen dosya dayanağından eski olamaz.");
    const files: PacketInput[] = rows.map((r) => ({ entry: { id: r.id, title: r.title, period: { from: r.period_start, to: r.period_end, channel: r.channel },
      createdAt: new Date(r.created_at).toISOString(), state: r.status, version: r.version, revision: r.revision, due: r.due, at: new Date(r.event_at).toISOString() }, basis: r.basis }));
    return { book: await validatedBook(tx, identity, cut.version), files };
  });
  // Proof reconstruction and ZIP assembly work on immutable material; don't hold the DB connection for this work.
  return buildReviewPacket(book, cut, files, { workspace }, hash);
}

export async function readReviewPacket(db: Database, identity: SessionIdentity, params: URLSearchParams) {
  const options = packetOptions(params);
  return packetResponse(await loadReviewPacket(db, identity, options.cut), options, { workspace: identity.workspace.id }, hash);
}
