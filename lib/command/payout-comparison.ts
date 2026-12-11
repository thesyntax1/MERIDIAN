import { channels, type Channel } from "../commerce";
import { spreadsheetText as cell } from "../csv";
import type { LedgerBook } from "../ledger/book";
import type { Page } from "../ledger/contracts";
import { batchEvidence, walkBatchEvidence } from "../ledger/evidence";
import { tryText } from "../ledger/export";
import { isSource, keyOf, ledgerRules, type LedgerKind, type Origin, type StoredRow } from "../ledger/model";
import { reconcilePayoutBatch, type BatchSummary } from "../ledger/reconcile";
import { paginate } from "../ledger/view";
import { casePattern, CommandError, laneCodes } from "./model";

export const payoutComparisonRules = "MERIDIAN-PAYOUT-COMPARISON-1";
export const payoutComparisonMetrics = [
  { key: "expected", label: "Expected allocations", unit: "try" },
  { key: "posted", label: "Platform statement", unit: "try" },
  { key: "bank", label: "Bank observed", unit: "try" },
  { key: "platformDelta", label: "Statement − expected", unit: "try" },
  { key: "bankDelta", label: "Bank − statement", unit: "try" },
  { key: "unresolvedLines", label: "Unresolved lines", unit: "count" },
] as const;
export type PayoutComparisonPick = { key: string; before: number; after: number; to: string; page: number };
export type ComparisonRecord = {
  key: string; id: string; kind: LedgerKind; date: string; version: number; origin: Origin;
  role: "payout" | "linked"; addition: "imported" | "older_context"; payoutAmount: number | null;
};
type ComparisonScope = Omit<PayoutComparisonPick, "page">;
type ComparisonSummary = {
  scope: ComparisonScope; id: string; channel: Channel; before: BatchSummary | null; after: BatchSummary;
  payoutRows: number; linkedRows: number; outside: number;
};
export type PayoutComparison = ComparisonSummary & { records: Page<ComparisonRecord> };
export type PayoutComparisonTransport = {
  example?: { head: number; channel: Channel; id: string };
  read: (pick: PayoutComparisonPick, signal: AbortSignal) => Promise<PayoutComparison>;
  csv: (pick: PayoutComparisonPick, signal: AbortSignal) => Promise<string>;
};
export const comparisonParams = ({ key, before, after, to, page }: PayoutComparisonPick, csv = false) => new URLSearchParams({
  compare: key, before: String(before), after: String(after), to, ...(csv ? { format: "csv" } : { page: String(page) }),
});

function prefix(book: LedgerBook<StoredRow>, version: number): LedgerBook<StoredRow> {
  const rows = book.rows.filter((row) => row.version <= version);
  return { rows, byKey: new Map(rows.map((row) => [keyOf(row.event), row])) };
}

/** Reconcile the same payout and effective-date cut in two immutable ledger prefixes. */
export function buildPayoutComparison(book: LedgerBook<StoredRow>, { page: _page, ...scope }: PayoutComparisonPick) {
  const { key, before, after, to } = scope;
  if (!casePattern.test(key)) throw new CommandError("Choose a supported channel and payout reference.");
  const [, lane, id] = key.split(":");
  const channel = channels.find((value) => laneCodes[value] === lane)!;
  const currentBook = prefix(book, after), previousBook = prefix(currentBook, before);
  const current = reconcilePayoutBatch(currentBook, channel, id, to);
  if (!current) throw new CommandError("No records for that payout at the later version and date cutoff in this workspace.", 404);
  const previous = reconcilePayoutBatch(previousBook, channel, id, to);
  const priorEvidence = new Set(previous ? [...walkBatchEvidence(previousBook, previous.rows, to)].map(({ row }) => keyOf(row.event)) : []);
  const records: ComparisonRecord[] = [];
  let payoutRows = 0, linkedRows = 0;
  for (const { role, row } of batchEvidence(currentBook, current, to)) {
    const { event, origin, version } = row;
    const eventKey = keyOf(event);
    if (priorEvidence.has(eventKey)) continue;
    const direct = role === "batch" && !isSource(event);
    if (direct) payoutRows++; else linkedRows++;
    records.push({ key: eventKey, id: event.id, kind: event.kind, date: event.date, version, origin,
      role: direct ? "payout" : "linked", addition: version > before ? "imported" : "older_context", payoutAmount: direct ? event.amount : null });
  }
  const outside = currentBook.rows.filter(({ event, version }) => version > before && event.date > to && event.channel === channel && !isSource(event) && event.batchId === id).length;
  return { scope, id, channel, before: previous?.summary ?? null, after: current.summary, payoutRows, linkedRows, outside, records } satisfies ComparisonSummary & { records: ComparisonRecord[] };
}

type Comparison = ReturnType<typeof buildPayoutComparison>;
export function payoutComparisonPage(comparison: Comparison, page: number): PayoutComparison {
  return { ...comparison, records: paginate(comparison.records, page, 10) };
}
export function payoutComparisonValues(comparison: ComparisonSummary) {
  return payoutComparisonMetrics.map((metric) => {
    const before = comparison.before?.[metric.key] ?? null, after = comparison.after[metric.key];
    return { ...metric, before, after, change: before === null || after === null ? null : after - before };
  });
}
export function payoutComparisonHeadline(comparison: ComparisonSummary) {
  const { before, after, payoutRows, linkedRows } = comparison;
  if (!before) return "No payout records in the earlier cut";
  if (!payoutRows && !linkedRows) return "No payout evidence changed through this date";
  if (before.bank === null && after.bank !== null) return "Bank observation now present";
  if (before.bankDelta !== null && before.bankDelta !== 0 && after.bankDelta === 0) return before.bank === after.bank ? "Bank and statement now agree; bank total is unchanged" : "Recorded bank and statement totals now agree";
  if (before.expected !== after.expected || before.posted !== after.posted || before.bank !== after.bank) return "Recorded payout amounts changed";
  return "Payout evidence changed; stage totals are unchanged";
}
export function payoutComparisonCsv(comparison: Comparison, source: "private" | "synthetic") {
  const { scope, id, channel, before, after, outside } = comparison;
  const header = ["source_mode", "comparison_rules", "ledger_rules", "channel", "batch_id", "before_version", "after_version", "through", "before_status", "after_status", "payout_rows_after_cutoff", "row_type", "metric", "unit", "before", "after", "change", "evidence_role", "evidence_addition", "event_kind", "event_id", "effective_date", "first_version", "file", "record", "payout_amount_try"];
  const base = [source, payoutComparisonRules, ledgerRules, cell(channel), cell(id), scope.before, scope.after, scope.to, before?.status ?? "", after.status, outside];
  const rows = [
    ...payoutComparisonValues(comparison).map((m) => [...base, "metric", m.key, m.unit, ...[m.before, m.after, m.change].map((n) => m.unit === "try" ? tryText(n) : n ?? ""), "", "", "", "", "", "", "", "", ""]),
    ...comparison.records.map((r) => [...base, "evidence", "", "", "", "", "", r.role, r.addition, r.kind, cell(r.id), r.date, r.version, cell(r.origin.file), r.origin.row, tryText(r.payoutAmount)]),
  ];
  return `\uFEFF${[header, ...rows].map((row) => row.join(",")).join("\r\n")}\r\n`;
}
