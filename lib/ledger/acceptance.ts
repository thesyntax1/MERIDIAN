import { mergeLedger, type LedgerBook } from "./book";
import { compareControls, type LedgerControls } from "./controls";
import { compareText, eventKey, groupKey, identifierPattern, LedgerError, ledgerRules, maxPackageEvents, type InputRow } from "./model";
import { calculateOrders } from "./profit";
import { reconcileLedger, type Batch, type LineIssue } from "./reconcile";
import { isTrendyolId, type PaidOrder } from "./trendyol";

export const acceptanceRules = "TRY-SELLER-1";
export const acceptanceName = "acceptance.json";
const channel = "Trendyol";
const datasets = ["synthetic", "anonymized"] as const;
const bankStates = ["recorded", "waiting"] as const;
const reviewStates = ["documented", "data_gap"] as const;
const pageName = /^payment-order(?:-[A-Za-z0-9_-]{1,40})?\.json$/;
const hex = /^[0-9a-f]{64}$/;
const reviewKey = /^[A-Za-z0-9_.\/-]{1,185}$/;

type Case = { batch: string; paymentId: string; pageFile: string; bankState: typeof bankStates[number]; bankRef: string };
type Review = { key: string; state: typeof reviewStates[number]; ref: string; note: string };
export type Acceptance = { rules: typeof acceptanceRules; dataset: typeof datasets[number]; sellerId: string; cases: Case[]; reviewedEvidence: string | null; reviews: Review[] };

const bad = (field: string): never => { throw new LedgerError("acceptance", `Kabul paketi alanı eksik veya geçersiz: ${field}`); };
function fields(value: unknown, names: string[], label: string) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return bad(label);
  const input = value as Record<string, unknown>;
  if (Object.keys(input).length !== names.length || names.some((field) => !Object.hasOwn(input, field))) return bad(label);
  return input;
}
function match(value: unknown, pattern: RegExp, label: string) {
  if (typeof value !== "string" || !pattern.test(value)) return bad(label);
  return value;
}
function choice<T extends string>(value: unknown, options: readonly T[], label: string): T {
  if (!options.includes(value as T)) return bad(label);
  return value as T;
}

export function readAcceptance(value: unknown): Acceptance {
  const input = fields(value, ["rules", "dataset", "sellerId", "cases", "reviewedEvidence", "reviews"], "acceptance.json");
  if (input.rules !== acceptanceRules) return bad("rules");
  const dataset = choice(input.dataset, datasets, "dataset");
  if (!isTrendyolId(input.sellerId)) return bad("sellerId (metin olarak pozitif int64)");
  if (!Array.isArray(input.cases) || input.cases.length !== 3) return bad("cases (üç hakediş)");
  const batches = new Set<string>(), payouts = new Set<string>();
  const cases = input.cases.map((value: unknown, i): Case => {
    const at = `cases[${i}]`;
    const row = fields(value, ["batch", "paymentId", "pageFile", "bankState", "bankRef"], at);
    const batch = match(row.batch, identifierPattern, `${at}.batch`);
    if (batches.has(batch) || !isTrendyolId(row.paymentId) || payouts.has(row.paymentId)) return bad(`${at} (benzersiz hakediş ve metin ödeme kimliği)`);
    batches.add(batch); payouts.add(row.paymentId);
    return { batch, paymentId: row.paymentId, pageFile: match(row.pageFile, pageName, `${at}.pageFile`),
      bankState: choice(row.bankState, bankStates, `${at}.bankState`), bankRef: match(row.bankRef, identifierPattern, `${at}.bankRef`) };
  }).sort((a, b) => compareText(a.batch, b.batch));
  if (cases.filter(({ bankState }) => bankState === "recorded").length !== 2) return bad("cases (iki banka kaydı bulunan, bir bekleyen hakediş)");
  const reviewedEvidence = input.reviewedEvidence === null ? null : match(input.reviewedEvidence, hex, "reviewedEvidence");
  if (!Array.isArray(input.reviews) || input.reviews.length > maxPackageEvents + 3) return bad("reviews");
  const seen = new Set<string>();
  const reviews = input.reviews.map((value: unknown, i): Review => {
    const at = `reviews[${i}]`;
    const row = fields(value, ["key", "state", "ref", "note"], at);
    const key = match(row.key, reviewKey, `${at}.key`);
    if (seen.has(key)) return bad(`${at}.key (tekrar)`);
    seen.add(key);
    if (typeof row.note !== "string" || !row.note.trim() || row.note.length > 320 || /[\p{Cc}\p{Cf}]/u.test(row.note)) return bad(`${at}.note`);
    return { key, state: choice(row.state, reviewStates, `${at}.state`), ref: match(row.ref, identifierPattern, `${at}.ref`), note: row.note.trim() };
  });
  return { rules: acceptanceRules, dataset, sellerId: input.sellerId, cases, reviewedEvidence, reviews };
}

// Bind the review to both the file bytes and explicit scope/mappings, not the editable review text.
export function acceptanceEvidence(plan: Acceptance, files: { name: string; sha256: string }[]) {
  return JSON.stringify({ rules: plan.rules, ledgerRules, dataset: plan.dataset, sellerId: plan.sellerId, cases: plan.cases,
    files: [...files].sort((a, b) => compareText(a.name, b.name)) });
}

const proof = ({ event, origin }: InputRow) => ({ ...origin, id: event.id, date: event.date, kind: event.kind });
type ReviewItem = {
  key: string; batch: string; stage: "platform" | "bank"; expected: number | null; observed: number | null; delta: number | null;
  issues: (LineIssue | "bank_difference" | "waiting_for_bank")[]; gapRequired: boolean; records: ReturnType<typeof proof>[];
};

function reviewsFor(book: LedgerBook, { summary, rows, lines }: Batch, to: string, bankState: Case["bankState"]): ReviewItem[] {
  const items: ReviewItem[] = [], sourceRows = new Map<string, ReturnType<typeof proof>[]>();
  const bankRows: ReturnType<typeof proof>[] = [];
  for (const row of rows) {
    const { event } = row;
    if (event.kind === "transfer") bankRows.push(proof(row));
    if (event.kind !== "allocation" && event.kind !== "statement") continue;
    const key = event.sourceKind && event.sourceId ? eventKey(event.sourceKind, event.channel, event.sourceId) : "unlinked";
    const sources = sourceRows.get(key) ?? [];
    sources.push(proof(row)); sourceRows.set(key, sources);
  }
  for (const line of lines) {
    if (!line.issues.length) continue;
    const anchor = book.byKey.get(line.key);
    items.push({ key: `${summary.id}/platform/${line.sourceKind && line.sourceId ? `${line.sourceKind}/${line.sourceId}` : "unlinked"}`,
      batch: summary.id, stage: "platform", expected: line.expected, observed: line.posted, delta: line.delta,
      issues: line.issues, gapRequired: line.issues.some((issue) => issue !== "amount_diff"),
      records: [...(sourceRows.get(line.key) ?? []), ...(anchor && anchor.event.date <= to ? [proof(anchor)] : [])] });
  }
  if (summary.bankDelta) items.push({ key: `${summary.id}/bank/difference`, batch: summary.id, stage: "bank",
    expected: summary.posted, observed: summary.bank, delta: summary.bankDelta, issues: ["bank_difference"], gapRequired: false, records: bankRows });
  if (bankState === "waiting" && summary.bank === null) items.push({ key: `${summary.id}/bank/pending`, batch: summary.id, stage: "bank",
    expected: summary.posted, observed: null, delta: null, issues: ["waiting_for_bank"], gapRequired: true, records: [] });
  return items;
}

export function assessAcceptance(book: LedgerBook, controls: LedgerControls, plan: Acceptance, paidOrders: ReadonlyMap<string, PaidOrder>, evidenceSha256: string) {
  if (controls.channel !== channel) return bad("controls.channel (Trendyol)");
  if (book.rows.some(({ event }) => event.channel !== channel || event.date > controls.to)) return bad("CSV kapsamı (yalnız Trendyol, kesimden sonraki olay yok)");
  if (Object.keys(controls.batches).length !== plan.cases.length || plan.cases.some(({ batch }) => !Object.hasOwn(controls.batches, batch))) return bad("controls.batches (seçili üç hakedişle aynı)");
  const controlCheck = compareControls(book, controls);
  const { batches } = reconcileLedger(book, controls, channel);
  const { assigned, unassignedExpenses, periodResult } = calculateOrders(book, controls, channel);
  const orderBridge = { assigned, unassignedExpenses, periodResult, independentPeriod: controls.profit.result, ok: periodResult === controls.profit.result };
  const replay = mergeLedger(book.rows, book.rows);
  const replayCheck = { added: replay.added.length, duplicates: replay.duplicates, ok: replay.added.length === 0 && replay.duplicates === book.rows.length };
  const requirements: ReviewItem[] = [];
  const cases = plan.cases.map((entry) => {
    const batch = batches.get(groupKey(channel, entry.batch));
    const paid = paidOrders.get(entry.batch);
    const problems: string[] = [];
    if (!batch) problems.push("batch_missing_in_period");
    const seen = batch?.summary;
    const validPaid = paid && paid.sellerId === plan.sellerId && paid.id === entry.paymentId;
    if (!validPaid) problems.push("payment_evidence_missing_or_mismatched");
    const statementMinusPayment = seen?.posted != null && validPaid ? seen.posted - paid.amount : null;
    if (validPaid && (paid.payoutDate < controls.from || paid.payoutDate > controls.to)) problems.push("payment_date_outside_period");
    if (seen) {
      if (seen.expected === null) problems.push("allocation_required");
      if (seen.posted === null) problems.push("statement_required");
      if (statementMinusPayment !== null && statementMinusPayment !== 0) problems.push("statement_payment_mismatch");
      if ((entry.bankState === "recorded") !== (seen.bank !== null)) problems.push("bank_state_mismatch");
      requirements.push(...reviewsFor(book, batch, controls.to, entry.bankState));
    }
    return { batch: entry.batch, bankState: entry.bankState, bankRef: entry.bankRef, ledger: seen ?? null,
      payout: validPaid ? { file: entry.pageFile, id: paid.id, date: paid.payoutDate, amount: paid.amount, page: paid.page } : null,
      statementMinusPayment, problems };
  });
  const evidenceCurrent = plan.reviewedEvidence === evidenceSha256;
  const provided = new Map(plan.reviews.map((review) => [review.key, review]));
  const required = new Set(requirements.map(({ key }) => key));
  const unexpectedReviews = plan.reviews.map(({ key }) => key).filter((key) => !required.has(key));
  const reviews = requirements.map((item) => {
    const note = provided.get(item.key);
    const state = !note ? "missing" : !evidenceCurrent ? "stale" : item.gapRequired && note.state !== "data_gap" ? "gap_not_declared" : "reviewed";
    return { ...item, reviewStatus: state, review: state === "reviewed" && note ? { state: note.state, ref: note.ref } : null };
  });
  const blocked = !controlCheck.ok || !orderBridge.ok || !replayCheck.ok || cases.some(({ problems }) => problems.length > 0);
  const incomplete = !evidenceCurrent || unexpectedReviews.length > 0 || reviews.some(({ reviewStatus }) => reviewStatus !== "reviewed");
  const status = blocked ? "control_failed" : incomplete ? "review_required" : plan.dataset === "synthetic" ? "synthetic_pass" : "ready_for_manual_review";
  return { ok: !blocked && !incomplete, status, rules: acceptanceRules, dataset: plan.dataset, evidenceSha256, evidenceCurrent,
    controlCheck, orderBridge, replayCheck, cases, reviews, unexpectedReviews,
    note: "Dosya ve hesap kontrolü. PAID banka tahsilatı değildir; kaynakların bağımsızlığı, tamlığı ve gerçek satıcı kabulü ayrıca insan incelemesi gerektirir." };
}
