import { randomUUID } from "node:crypto";
import type { LedgerScope } from "../lib/ledger/contracts";
import { istanbulDay } from "../lib/purchases/model";
import { reviewBasis, reviewComparison, reviewEntry } from "../lib/reviews/basis";
import { differenceVersion, reviewDifference } from "../lib/reviews/difference";
import { differenceCsv } from "../lib/reviews/difference-export";
import { reviewCsv } from "../lib/reviews/export";
import { reviewList, reviewOptions } from "../lib/reviews/location";
import { nextState, readReviewCommand, readReviewSeed, ReviewError, reviewLimits, reviewRules, reviewScope, transitions, validateReviewDue,
  type ReviewBasis, type ReviewDetail, type ReviewEntry, type ReviewEvent, type ReviewFile, type ReviewPeriod, type ReviewProposal } from "../lib/reviews/model";
import { hash, type SessionIdentity } from "./auth";
import { readSnapshot, type Database, type Query } from "./database";
import { ledgerHead, validatedBook } from "./ledger/store";

type FileRow = { id: string; title: string; period_start: string; period_end: string; channel: ReviewPeriod["channel"]; created_at: Date | string };
type EventHead = { revision: number; status: ReviewEvent["state"]; due: string | null; basis_version: number; event_at: Date | string };
type EventRow = EventHead & { action: ReviewEvent["action"]; note: string; account_id: string; basis: ReviewBasis | null; checked_version: number | null };
const fileColumns = "f.id, f.title, f.period_start::text, f.period_end::text, f.channel, f.created_at";
const eventColumns = "revision,status,followup_on::text AS due,basis_version,created_at AS event_at";
const fileView = (r: FileRow): ReviewFile => ({ id: r.id, title: r.title, createdAt: new Date(r.created_at).toISOString(), period: { from: r.period_start, to: r.period_end, channel: r.channel } });
function eventView(r: EventRow): ReviewEvent { return { revision: r.revision, state: r.status, note: r.note, action: r.action, due: r.due, at: new Date(r.event_at).toISOString(),
  actor: r.account_id, version: r.basis_version, basis: r.basis, checkedVersion: r.checked_version }; }
const fingerprintFor = (identity: SessionIdentity, basis: ReviewBasis) => hash(JSON.stringify([reviewRules, identity.workspace.id, identity.accountId, basis.scope.version, basis.digest]));
async function inspect(db: Query, identity: SessionIdentity, scope: LedgerScope) {
  const book = await validatedBook(db, identity, scope.version);
  const { summary, material, evidence } = reviewBasis(book, scope);
  const basis = { ...summary, digest: hash(material) };
  return { basis, book, evidence, fingerprint: fingerprintFor(identity, basis) };
}
async function forPeriod(db: Query, workspace: string, p: ReviewPeriod) {
  const { rows: [r] } = await db.query<{ id: string }>("SELECT id FROM meridian.close_reviews WHERE workspace_id=$1 AND period_start=$2 AND period_end=$3 AND channel=$4", [workspace, p.from, p.to, p.channel]);
  return r?.id ?? null;
}
async function fileAndEvents(db: Query, workspace: string, id: string, revision?: number) {
  const { rows: [record] } = await db.query<FileRow>(`SELECT ${fileColumns} FROM meridian.close_reviews f WHERE f.workspace_id=$1 AND f.id=$2`, [workspace, id]);
  if (!record) throw new ReviewError(404, "Bu kontrol dosyası bulunamadı.");
  const { rows } = await db.query<EventRow>(`SELECT ${eventColumns},action,note,account_id,basis,checked_version FROM meridian.close_review_events
    WHERE workspace_id=$1 AND review_id=$2 AND revision <= $3 ORDER BY revision DESC LIMIT $4`, [workspace, id, revision ?? reviewLimits.revisions, reviewLimits.revisions]);
  const events = rows.map(eventView), latest = events[0], basis = events.find((e) => e.basis)?.basis;
  if (revision !== undefined && latest?.revision !== revision) throw new ReviewError(404, "Bu dosya revizyonu bulunamadı.");
  if (!latest || !basis || basis.scope.version !== latest.version) throw new Error("Missing dossier journal or basis");
  return { entry: reviewEntry(fileView(record), latest), basis, events };
}
export async function readReviews(db: Database, identity: SessionIdentity, query: URLSearchParams, today = istanbulDay()) {
  const options = reviewOptions(query, today), workspace = identity.workspace.id;
  return readSnapshot(db, async (tx) => {
    if (options.kind === "list") {
      const { rows } = await tx.query<FileRow & EventHead>(`SELECT ${fileColumns}, e.* FROM meridian.close_reviews f JOIN LATERAL (
        SELECT ${eventColumns} FROM meridian.close_review_events WHERE workspace_id=f.workspace_id AND review_id=f.id ORDER BY revision DESC LIMIT 1
      ) e ON TRUE WHERE f.workspace_id=$1 ORDER BY f.created_at DESC,f.id LIMIT $2`, [workspace, reviewLimits.records]);
      const entries: ReviewEntry[] = rows.map((r) => ({ ...fileView(r), state: r.status, due: r.due, version: r.basis_version, at: new Date(r.event_at).toISOString(), revision: r.revision }));
      return reviewList(entries, today, options);
    }
    if (options.kind === "proposal") {
      const { scope } = options, head = await ledgerHead(tx, identity);
      if (scope.version > head) throw new ReviewError(404, "Bu finans defteri sürümü bulunamadı.");
      const { basis, fingerprint } = await inspect(tx, identity, scope), existing = await forPeriod(tx, workspace, scope);
      return { kind: "proposal", head, today, basis, existing, fingerprint: !existing && head === scope.version && basis.evidenceCount ? fingerprint : null } satisfies ReviewProposal;
    }
    const saved = await fileAndEvents(tx, workspace, options.id, options.revision);
    if (options.kind === "difference") {
      const { entry: { id, title, period, createdAt }, basis } = saved, selected = options.target;
      let fixed: ReviewBasis | undefined, requested: number;
      if ("version" in selected) requested = selected.version;
      else { fixed = (await fileAndEvents(tx, workspace, id, selected.revision)).basis; requested = fixed.scope.version; }
      const target = differenceVersion(basis, requested);
      if (!fixed && target > await ledgerHead(tx, identity)) throw new ReviewError(404, "Bu finans defteri sürümü bulunamadı.");
      const book = await validatedBook(tx, identity, target);
      const { view, filtered } = await reviewDifference(book, { file: { id, title, period, createdAt }, basis }, target, options, hash, fixed);
      return options.format === "csv" ? differenceCsv(view, filtered, { workspace }) : view;
    }
    if (options.revision !== undefined) {
      const detail = { kind: "detail", ...saved, pinned: true, comparison: null } as const satisfies ReviewDetail;
      return options.format === "csv" ? { kind: "csv" as const, ...reviewCsv(detail, { workspace }) } : detail;
    }
    const head = await ledgerHead(tx, identity), { basis } = saved;
    let comparison: NonNullable<ReviewDetail["comparison"]>;
    if (head === basis.scope.version) comparison = { state: "same", current: basis, fingerprint: fingerprintFor(identity, basis), added: 0, sources: [] };
    else {
      const current = await inspect(tx, identity, { ...basis.scope, version: head });
      comparison = reviewComparison(current.book, basis, current.basis, current.evidence, current.fingerprint);
    }
    return { kind: "detail", ...saved, comparison, pinned: false, today } satisfies ReviewDetail;
  });
}

async function replay(db: Query, workspace: string, requestId: string, digest: string) {
  const { rows: [r] } = await db.query<{ review_id: string; revision: number; command_digest: string }>(`SELECT review_id,revision,command_digest FROM meridian.close_review_events
    WHERE workspace_id=$1 AND request_id=$2`, [workspace, requestId]);
  if (!r) return null;
  if (r.command_digest !== digest) throw new ReviewError(409, "Bu işlem kimliği farklı bir hareket için kullanıldı.");
  return { id: r.review_id, revision: r.revision, replay: true };
}
async function append(db: Query, identity: SessionIdentity, id: string, r: Pick<ReviewEvent,"action" | "state" | "revision" | "version" | "due" | "basis" | "note" | "checkedVersion">, requestId: string, digest: string) {
  await db.query(`INSERT INTO meridian.close_review_events(workspace_id,review_id,revision,request_id,command_digest,account_id,action,status,followup_on,note,basis_version,basis,checked_version)
    VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12::jsonb,$13)`,
    [identity.workspace.id,id,r.revision,requestId,digest,identity.accountId,r.action,r.state,r.due,r.note,r.version,r.basis ? JSON.stringify(r.basis) : null,r.checkedVersion]);
  return { id, revision: r.revision, replay: false };
}
export async function writeReview(db: Database, identity: SessionIdentity, raw: Record<string, unknown>, today = istanbulDay()) {
  const input = raw.action === "create" ? readReviewSeed(raw) : readReviewCommand(raw);
  const workspace = identity.workspace.id, digest = hash(JSON.stringify([identity.accountId, input]));
  return db.transaction(async (tx) => {
    // Same lock as the ledger importer: a new posting cannot land between reading head and appending consent.
    await tx.query("SELECT id FROM meridian.workspaces WHERE id=$1 FOR UPDATE", [workspace]);
    const prior = await replay(tx, workspace, input.requestId, digest);
    if (prior) return prior;
    if (input.due) validateReviewDue(input.due, today);
    if (input.action === "create") {
      const scope = reviewScope(input.scope, today), head = await ledgerHead(tx, identity);
      if (scope.version !== head) throw new ReviewError(409, "Defter güncellendi. Aynı dönemin güncel kesimini yeniden açın.");
      if (await forPeriod(tx, workspace, scope)) throw new ReviewError(409, "Bu dönem ve kanal için bir kontrol dosyası zaten var.");
      const { rows: [count] } = await tx.query<{ n: number }>("SELECT count(*)::int AS n FROM meridian.close_reviews WHERE workspace_id=$1", [workspace]);
      if (count.n >= reviewLimits.records) throw new ReviewError(409, "Kontrol dosyası sınırına ulaşıldı.");
      const { basis, fingerprint } = await inspect(tx, identity, scope);
      if (fingerprint !== input.fingerprint || !basis.evidenceCount) throw new ReviewError(409, "Kesim doğrulanamadı veya kayıt yok. Ön izlemeyi yeniden açın.");
      const id = randomUUID();
      await tx.query("INSERT INTO meridian.close_reviews (workspace_id,id,title,period_start,period_end,channel) VALUES($1,$2,$3,$4,$5,$6)", [workspace,id,input.title,scope.from,scope.to,scope.channel]);
      return append(tx, identity, id, { revision: 1, action: "create", state: "open", version: head, basis, note: input.note, due: input.due, checkedVersion: null }, input.requestId, digest);
    }
    const { entry, basis } = await fileAndEvents(tx, workspace, input.id);
    if (entry.revision !== input.revision) throw new ReviewError(409, "Dosya revizyonu değişti. Güncel kaydı yeniden açın.");
    if (entry.revision >= reviewLimits.revisions || !transitions[entry.state].includes(input.action)) throw new ReviewError(409, "Bu dosya durumunda veya revizyon sınırında işlem yapılamaz.");
    let replacement: ReviewBasis | null = null, checkedVersion: number | null = null;
    if (input.action === "finish" || input.action === "rebase") {
      const head = await ledgerHead(tx, identity);
      if (head !== input.expectedVersion) throw new ReviewError(409, "Defter güncellendi. Güncel dayanağı yeniden inceleyin.");
      const current = head === basis.scope.version ? { basis, fingerprint: fingerprintFor(identity, basis) } : await inspect(tx, identity, { ...basis.scope, version: head });
      if (current.fingerprint !== input.fingerprint) throw new ReviewError(409, "Dayanak ön izlemesi değişti. Yeniden okuyun.");
      const changed = current.basis.digest !== basis.digest;
      if (input.action === "finish") {
        if (changed) throw new ReviewError(409, "İlgili dayanak değişti. Önce yeni dayanağı dosyaya alın.");
        checkedVersion = head;
      } else {
        if (!changed || !current.basis.evidenceCount) throw new ReviewError(409, "Aynı dönem için değişen kullanılabilir bir dayanak yok.");
        replacement = current.basis;
      }
    }
    return append(tx, identity, entry.id, { revision: entry.revision + 1, action: input.action, state: nextState(entry.state, input.action), version: replacement?.scope.version ?? entry.version,
      basis: replacement, checkedVersion, due: input.action === "finish" ? null : input.due ?? entry.due, note: input.note }, input.requestId, digest);
  });
}
