import type { AnalysisSource } from "../analysis/source";
import { addDays, type ChannelFilter } from "../commerce";
import type { CloseBoard, CloseCheck } from "../control/close";
import { checkControlScope, type BatchAnchor } from "../control/query";
import { checkGrowthScope } from "../growth/query";
import type { LedgerScope } from "../ledger/contracts";
import { isLedgerDate, maxLedgerEvents, type LedgerRange } from "../ledger/model";

export const reviewRules = "KONTROL-DOSYA-TRY-1";
export const reviewLimits = { records: 200, revisions: 60, dueDays: 90, page: 12, evidence: 8 } as const;
export const reviewStates = ["open", "waiting", "reviewed"] as const;
export const reviewActions = ["note", "reschedule", "wait", "resume", "finish", "rebase"] as const;
export const reviewFilters = ["all", "due", "soon", ...reviewStates] as const;
export type ReviewState = typeof reviewStates[number];
export type ReviewAction = typeof reviewActions[number];
export type ReviewFilter = typeof reviewFilters[number];
export const transitions: Record<ReviewState, readonly ReviewAction[]> = {
  open: ["note", "reschedule", "wait", "finish", "rebase"], waiting: ["note", "reschedule", "wait", "resume", "finish", "rebase"], reviewed: ["rebase"],
};
export const nextState = (state: ReviewState, action: ReviewAction): ReviewState => (action === "note" || action === "reschedule") ? state : action === "wait" ? "waiting" : action === "finish" ? "reviewed" : "open";

export type ReviewPeriod = LedgerRange & { channel: ChannelFilter };
export type ReviewBasis = {
  rules: typeof reviewRules; control: CloseBoard["rules"]; ledger: string;
  scope: LedgerScope; digest: string; evidenceCount: number; checks: CloseCheck[];
  result: number | null; costsMissing: number; bank: number | null;
  batches: number; batchesToReview: number; allocation: CloseBoard["allocation"];
  priority: BatchAnchor | null;
};
export type ReviewFile = { id: string; title: string; period: ReviewPeriod; createdAt: string };
export type ReviewEvent = { revision: number; action: "create" | ReviewAction; state: ReviewState; due: string | null; note: string;
  at: string; actor: string; version: number; basis: ReviewBasis | null; checkedVersion: number | null };
export type ReviewEntry = ReviewFile & Pick<ReviewEvent,"state" | "revision" | "version" | "due" | "at">;
export type ReviewComparison = { state: "same" | "unrelated" | "changed"; current: ReviewBasis; fingerprint: string; added: number; sources: AnalysisSource[] };
export type LiveReview = { pinned: false; today: string; comparison: ReviewComparison };
export type ReviewDetail = { kind: "detail"; entry: ReviewEntry; basis: ReviewBasis; events: ReviewEvent[] } & (LiveReview | { pinned: true; comparison: null });
export type ReviewProposal = { kind: "proposal"; basis: ReviewBasis; head: number; today: string; fingerprint: string | null; existing: string | null };

export class ReviewError extends Error {
  constructor(readonly status: 400 | 404 | 409, message: string) { super(message); this.name = "ReviewError"; }
}
export const badReview = (message: string): never => { throw new ReviewError(400, message); };
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export function reviewId(raw: unknown) { return typeof raw === "string" && uuid.test(raw) ? raw.toLowerCase() : badReview("Geçerli bir kontrol dosyası veya işlem kimliği seçin."); }
function exact(value: unknown, keys: readonly string[]) {
  if (!value || typeof value !== "object" || Array.isArray(value) || Object.keys(value).length !== keys.length || keys.some((key) => !Object.hasOwn(value, key)))
    return badReview("Kontrol dosyası alanları eksik veya fazladan.");
  return value as Record<string, unknown>;
}
function text(raw: unknown, min: number, max: number, label: string, multiline = false) {
  const clean = typeof raw === "string" ? raw.trim().replaceAll("\r\n", "\n").normalize("NFC") : "";
  if ([...clean].length < min || [...clean].length > max || /[\p{Cc}\p{Cf}\p{Cs}]/u.test(multiline ? clean.replaceAll("\n", "") : clean)) return badReview(`${label} ${min}–${max} karakter olmalı.`);
  return clean;
}
function integer(n: unknown, max: number, label: string) {
  if (typeof n !== "number" || !Number.isSafeInteger(n) || n < 1 || n > max) return badReview(`${label} geçersiz.`);
  return n;
}
function token(value: unknown) { return typeof value === "string" && /^[a-f0-9]{64}$/.test(value) ? value : badReview("Önce doğrulanmış defter dayanağını açın."); }
export function reviewScope(raw: unknown, today?: string): LedgerScope {
  const s = exact(raw, ["from", "to", "channel", "version"]);
  try { return checkControlScope("close", checkGrowthScope({ from: s.from, to: s.to, channel: s.channel, version: s.version }), undefined, today); }
  catch (e) { return badReview(e instanceof Error ? e.message : "Geçerli bir dönem seçin."); }
}
export const dueMax = (today: string) => [addDays(today, reviewLimits.dueDays), "2099-12-31"].sort()[0];
function readDue(raw: unknown) {
  if (typeof raw !== "string" || !isLedgerDate(raw)) return badReview("Geçerli bir takip tarihi seçin.");
  return raw;
}
export function validateReviewDue(date: string, today: string) {
  if (date < today || date > dueMax(today)) return badReview(`Takip tarihi bugün ile sonraki ${reviewLimits.dueDays} gün içinde olmalı.`);
}
export function readReviewSeed(raw: unknown) {
  const r = exact(raw, ["action","requestId","scope","fingerprint","title","note","due","confirm"]);
  if (r.action !== "create" || r.confirm !== true) return badReview("İnceleme sınırını okuyup açıkça onaylayın.");
  return { action: "create" as const, requestId: reviewId(r.requestId), scope: reviewScope(r.scope), fingerprint: token(r.fingerprint),
    title: text(r.title, 4, 84, "Dosya adı"), note: text(r.note, 8, 600, "İlk not", true), due: readDue(r.due), confirm: true as const };
}
export const datesReview = (action: ReviewAction) => action === "reschedule" || action === "wait" || action === "resume" || action === "rebase";
export const verifiesBasis = (action: ReviewAction) => action === "finish" || action === "rebase";
export function readReviewCommand(raw: Record<string, unknown>) {
  const action = raw.action as ReviewAction;
  if (!reviewActions.includes(action)) return badReview("Geçerli bir inceleme hareketi seçin.");
  const verified = verifiesBasis(action), dated = datesReview(action);
  const r = exact(raw, ["action","requestId","id","revision","note", ...(dated ? ["due"] : []), ...(verified ? ["expectedVersion","fingerprint","confirm"] : [])]);
  if (verified && r.confirm !== true) return badReview("Bu kayıt muhasebe kapanışı değildir; açıkça onaylayın.");
  return { action, id: reviewId(r.id), requestId: reviewId(r.requestId), revision: integer(r.revision, reviewLimits.revisions, "Dosya revizyonu"),
    note: text(r.note, 8, 600, "İşlem notu", true), due: dated ? readDue(r.due) : null,
    expectedVersion: verified ? integer(r.expectedVersion, maxLedgerEvents, "Okunan defter sürümü") : null, fingerprint: verified ? token(r.fingerprint) : null };
}
