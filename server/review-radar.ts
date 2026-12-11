import { istanbulDay } from "../lib/purchases/model";
import { reviewEvidenceProbe } from "../lib/reviews/evidence";
import { reviewLimits, type ReviewEntry, type ReviewPeriod } from "../lib/reviews/model";
import { makeRadar, needsRadarBook, type RadarInput } from "../lib/reviews/radar";
import { radarResponse } from "../lib/reviews/radar-export";
import { radarOptions } from "../lib/reviews/radar-location";
import { hash, type SessionIdentity } from "./auth";
import { readSnapshot, type Database } from "./database";
import { ledgerHead, validatedBook } from "./ledger/store";

type Row = { id: string; title: string; period_start: string; period_end: string; channel: ReviewPeriod["channel"]; created_at: Date | string;
  status: ReviewEntry["state"]; due: string | null; revision: number; version: number; event_at: Date | string; basis: RadarInput["basis"] };

export async function readReviewRadar(db: Database, identity: SessionIdentity, params: URLSearchParams, today = istanbulDay()) {
  const options = radarOptions(params), workspace = identity.workspace.id;
  return readSnapshot(db, async (tx) => {
    const head = await ledgerHead(tx, identity);
    const { rows } = await tx.query<Row>(`SELECT f.id,f.title,f.period_start::text,f.period_end::text,f.channel,f.created_at,
      e.status,e.followup_on::text AS due,e.revision,e.basis_version AS version,e.created_at AS event_at,b.basis
      FROM meridian.close_reviews f
      JOIN LATERAL (SELECT status,followup_on,revision,basis_version,created_at FROM meridian.close_review_events
        WHERE workspace_id=f.workspace_id AND review_id=f.id ORDER BY revision DESC LIMIT 1) e ON TRUE
      LEFT JOIN LATERAL (SELECT basis FROM meridian.close_review_events
        WHERE workspace_id=f.workspace_id AND review_id=f.id AND revision <= e.revision AND basis IS NOT NULL ORDER BY revision DESC LIMIT 1) b ON TRUE
      WHERE f.workspace_id=$1 ORDER BY f.id LIMIT $2`, [workspace, reviewLimits.records]);
    const files: RadarInput[] = rows.map((r) => ({ entry: { id: r.id, title: r.title, period: { from: r.period_start, to: r.period_end, channel: r.channel },
      createdAt: new Date(r.created_at).toISOString(), state: r.status, version: r.version, revision: r.revision, due: r.due, at: new Date(r.event_at).toISOString() }, basis: r.basis }));
    // Work areas without older dossiers don't need to load any ledger rows.
    const probe = needsRadarBook(files, head) ? reviewEvidenceProbe(await validatedBook(tx, identity, head)) : null;
    return radarResponse(makeRadar(files, head, today, options.selection, probe), options, { workspace }, hash);
  });
}
