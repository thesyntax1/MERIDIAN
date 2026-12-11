import type { BatchSummary } from "../ledger/reconcile";
import type { RecoveryCase, ReviewScope } from "./model";
import { payoutComparisonHeadline, payoutComparisonMetrics, payoutComparisonValues, type PayoutComparison, type PayoutComparisonPick } from "./payout-comparison";
import { reviewChecks } from "./recovery";

export const payoutCloseRules = "MERIDIAN-PAYOUT-CLOSE-1";
export type CloseMode = "private" | "synthetic";
const closeMetrics = payoutComparisonMetrics.filter((metric) => metric.unit === "try");
const noAction = "Verify the original records before signing off. Agreement in this ledger does not certify receipt or completeness.";

export type CloseSheet = Pick<BatchSummary, "id" | "channel" | "status" | "unresolvedLines"> & {
  mode: CloseMode;
  scope: ReviewScope;
  amounts: { label: string; current: number | null; earlier?: number | null; change?: number | null }[];
  missing: string[];
  next: string;
  difference?: { baseline: number; headline: string; payoutRows: number; linkedRows: number; outside: number };
};

/** Compare from the evidence the reviewer is actually looking at, never from a guessed head − 1. */
export function payoutFollowUpPick(scope: ReviewScope, head: number): PayoutComparisonPick | null {
  return head > scope.version ? { key: scope.key, before: scope.version, after: head, to: scope.to, page: 1 } : null;
}

function sheetBasis(item: BatchSummary, scope: ReviewScope, mode: CloseMode) {
  const { id, channel, status, unresolvedLines } = item;
  const missing = [item.expected === null ? "Expected allocations" : null, item.posted === null ? "Platform statement" : null, item.bank === null ? "Independent bank observation" : null]
    .filter((stage) => stage !== null);
  return { id, channel, status, unresolvedLines, scope, mode, missing, next: reviewChecks(item)[0] ?? noAction };
}

export function payoutReviewSheet(item: RecoveryCase, mode: CloseMode): CloseSheet {
  const { key, version, to } = item;
  return { ...sheetBasis(item, { key, version, to }, mode), amounts: closeMetrics.map(({ key, label }) => ({ label, current: item[key] })) };
}

/** A bounded handoff: no operator notes, raw records, account identity, links or file contents. */
export function payoutComparisonSheet(comparison: PayoutComparison, mode: CloseMode): CloseSheet {
  const { scope: { key, before, after, to }, payoutRows, linkedRows, outside } = comparison;
  return { ...sheetBasis(comparison.after, { key, version: after, to }, mode),
    amounts: payoutComparisonValues(comparison).filter((metric) => metric.unit === "try").map(({ label, before, after, change }) => ({ label, earlier: before, current: after, change })),
    difference: { baseline: before, headline: payoutComparisonHeadline(comparison), payoutRows, linkedRows, outside } };
}
