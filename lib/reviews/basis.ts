import { sourceRecord, sourceSort } from "../analysis/source";
import { closeAnalysis } from "../control/close";
import { controlContext, controlOptions, controlParams, controlRules } from "../control/query";
import { eventIdentity, type LedgerBook } from "../ledger/book";
import type { LedgerScope } from "../ledger/contracts";
import { compareText, keyOf, ledgerRules, type StoredRow } from "../ledger/model";
import { walkReviewEvidence, type BasisEvidence } from "./evidence";
import { reviewLimits, reviewRules, type ReviewBasis, type ReviewComparison, type ReviewEntry, type ReviewEvent, type ReviewFile } from "./model";

export type { EvidenceRole } from "./evidence";

/** Same scope, not the import number: the material covers what Kapanış actually reads. */
export function reviewBasis(book: LedgerBook<StoredRow>, scope: LedgerScope) {
  const opts = controlOptions("close", controlParams("close", { scope }));
  const { board: b, batches } = closeAnalysis(book, controlContext(opts, scope.version, null, scope.to), opts);
  const rows = new Map<string, BasisEvidence>();
  // Preserve the original severity ordering so a source shared by several batches keeps its established link.
  function* batchRows() {
    for (const { summary: { id, channel }, rows } of batches.values()) yield { anchor: { id, channel }, rows };
  }
  function* earlierRows() {
    for (const row of book.rows) { if (row.event.date >= scope.from) break; yield row; }
  }
  for (const item of walkReviewEvidence(book, scope, book.rows, batchRows, earlierRows)) {
    const key = keyOf(item.row.event);
    if (!rows.has(key) || item.role === "period") rows.set(key, item);
  }
  const tagged = [...rows.entries()].sort(([a], [z]) => compareText(a, z)).map(([, source]) => source);
  const evidence = tagged.map(({ row }) => row);
  const material = JSON.stringify([reviewRules, controlRules, ledgerRules, scope.from, scope.to, scope.channel,
    evidence.map((r) => [eventIdentity(r.event), r.origin.file, r.origin.row, r.version])]);
  const summary = { rules: reviewRules, control: controlRules, ledger: ledgerRules, scope, evidenceCount: evidence.length, checks: b.checks,
    result: b.profit.result, costsMissing: b.profit.missingCostLines, bank: b.bankInPeriod, batches: b.batchCount, batchesToReview: b.batchCount - b.stages.consistent,
    allocation: b.allocation, priority: b.priority && { id: b.priority.id, channel: b.priority.channel } } satisfies Omit<ReviewBasis, "digest">;
  return { summary, material, evidence, tagged };
}
export function reviewComparison(book: LedgerBook<StoredRow>, base: ReviewBasis, current: ReviewBasis, evidence: StoredRow[], fingerprint: string): ReviewComparison {
  const state = current.digest !== base.digest ? "changed" : current.scope.version === base.scope.version ? "same" : "unrelated";
  const added = state === "changed" ? evidence.filter((r) => r.version > base.scope.version).sort(sourceSort) : [];
  return { state, current, fingerprint, added: added.length, sources: added.slice(0, reviewLimits.evidence).map((r) => sourceRecord(book, r)) };
}
export function reviewEntry(file: ReviewFile, { state, version, revision, due, at }: ReviewEvent): ReviewEntry { return { ...file, state, version, revision, due, at }; }
