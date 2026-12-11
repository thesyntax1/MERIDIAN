import type { Channel, ChannelFilter } from "../commerce";
import type { LedgerBook } from "./book";
import {
  compareText, eventKey, expectedCash, groupKey, isSource, keyOf,
  type ExpectedKind, type InputRow, type LedgerRange, type SourceEvent,
} from "./model";

export const batchStatuses = ["platform_gap", "bank_gap", "line_review", "missing_plan", "missing_statement", "missing_bank", "amounts_equal"] as const;
export type BatchStatus = (typeof batchStatuses)[number];
export type LineIssue = "unlinked" | "unknown_source" | "before_source" | "missing_allocation" | "missing_statement_line" | "amount_diff";
export type BatchSummary = {
  channel: Channel; id: string; firstDate: string; lastDate: string; status: BatchStatus;
  expected: number | null; posted: number | null; bank: number | null;
  platformDelta: number | null; bankDelta: number | null; unresolvedLines: number;
  allocationCount: number; statementCount: number; transferCount: number;
};
export type SourceDifference = {
  key: string; sourceKind?: ExpectedKind; sourceId?: string;
  expected: number | null; posted: number | null; delta: number | null; issues: LineIssue[];
};
export type Batch<Row extends InputRow = InputRow> = { summary: BatchSummary; lines: SourceDifference[]; rows: Row[] };
export type OpenCash<Row extends InputRow = InputRow> = { row: Row & { event: SourceEvent }; capacity: number; assigned: number; remaining: number };
type Bucket<Row extends InputRow> = { channel: Channel; id: string; include: boolean; rows: Row[] };
type SourceBucket = Omit<SourceDifference, "delta" | "issues"> & { early: boolean };

function findStatus(expected: number | null, posted: number | null, bank: number | null, unresolved: number): BatchStatus {
  if (expected !== null && posted !== null && expected !== posted) return "platform_gap";
  if (posted !== null && bank !== null && bank !== posted) return "bank_gap";
  if (expected === null) return "missing_plan";
  if (posted === null) return "missing_statement";
  if (unresolved) return "line_review";
  if (bank === null) return "missing_bank";
  return "amounts_equal";
}

function summarizeBatch<Row extends InputRow>(book: LedgerBook<Row>, bucket: Bucket<Row>, asOf: string): Batch<Row> {
  const { channel, id, rows } = bucket;
  let expected: number | null = null, posted: number | null = null, bank: number | null = null;
  let allocationCount = 0, statementCount = 0, transferCount = 0;
  const sources = new Map<string, SourceBucket>();
  for (const { event } of rows) {
    if (event.kind === "transfer") { bank = (bank ?? 0) + event.amount; transferCount++; continue; }
    if (event.kind !== "statement" && event.kind !== "allocation") continue;
    const { sourceKind, sourceId } = event;
    const key = sourceKind && sourceId ? eventKey(sourceKind, channel, sourceId) : "unlinked";
    let line = sources.get(key);
    if (!line) { line = { key, sourceKind, sourceId, expected: null, posted: null, early: false }; sources.set(key, line); }
    if (event.kind === "allocation") {
      line.expected = (line.expected ?? 0) + event.amount;
      expected = (expected ?? 0) + event.amount;
      allocationCount++;
    } else {
      line.posted = (line.posted ?? 0) + event.amount;
      posted = (posted ?? 0) + event.amount;
      statementCount++;
      const source = book.byKey.get(key)?.event;
      if (source && source.date <= asOf && event.date < source.date) line.early = true;
    }
  }
  const comparable = expected !== null && posted !== null;
  const lines = [...sources.values()].map(({ early, ...line }): SourceDifference => {
    const issues: LineIssue[] = [];
    if (line.posted !== null) {
      const source = book.byKey.get(line.key)?.event;
      if (!line.sourceId) issues.push("unlinked");
      else if (!source || source.date > asOf) issues.push("unknown_source");
      else if (early) issues.push("before_source");
      if (line.expected === null) issues.push("missing_allocation");
      else if (line.posted !== line.expected) issues.push("amount_diff");
    } else if (comparable && line.expected !== 0) issues.push("missing_statement_line");
    // Missing sides stay null in evidence. Treating them as zero here only decomposes the difference of the two observed totals.
    return { ...line, issues, delta: comparable ? (line.posted ?? 0) - (line.expected ?? 0) : null };
  }).sort((a, b) => Number(Boolean(b.issues.length)) - Number(Boolean(a.issues.length)) || Math.abs(b.delta ?? 0) - Math.abs(a.delta ?? 0) || compareText(a.key, b.key));
  const unresolvedLines = lines.filter(({ issues }) => issues.length > 0).length;
  return {
    summary: {
      channel, id, firstDate: rows[0].event.date, lastDate: rows[rows.length - 1].event.date, status: findStatus(expected, posted, bank, unresolvedLines),
      expected, posted, bank, platformDelta: expected !== null && posted !== null ? posted - expected : null,
      bankDelta: posted !== null && bank !== null ? bank - posted : null, unresolvedLines, allocationCount, statementCount, transferCount,
    },
    lines,
    rows,
  };
}

/** Read one batch through the inclusive date cut using the shared reconciliation rules. */
export function reconcilePayoutBatch<Row extends InputRow>(book: LedgerBook<Row>, channel: Channel, id: string, to: string): Batch<Row> | null {
  const rows = book.rows.filter(({ event }) => event.date <= to && event.channel === channel && !isSource(event) && event.batchId === id);
  return rows.length ? summarizeBatch(book, { channel, id, include: true, rows }, to) : null;
}

export function reconcileLedger<Row extends InputRow>(book: LedgerBook<Row>, range: LedgerRange, channel: ChannelFilter) {
  const assigned = new Map<string, number>();
  const buckets = new Map<string, Bucket<Row>>();
  const sources: (Row & { event: SourceEvent })[] = [];
  let bankInPeriod: number | null = null;
  let transferCountInPeriod = 0;
  for (const row of book.rows) {
    const { event } = row;
    if (event.date > range.to) break;
    if (channel !== "all" && event.channel !== channel) continue;
    if (isSource(event)) { if (expectedCash(event)) sources.push(row as Row & { event: SourceEvent }); continue; }
    const batchKey = groupKey(event.channel, event.batchId);
    let bucket = buckets.get(batchKey);
    if (!bucket) { bucket = { channel: event.channel, id: event.batchId, include: false, rows: [] }; buckets.set(batchKey, bucket); }
    bucket.rows.push(row);
    if (event.date >= range.from) {
      bucket.include = true;
      if (event.kind === "transfer") { bankInPeriod = (bankInPeriod ?? 0) + event.amount; transferCountInPeriod++; }
    }
    if (event.kind === "allocation") {
      const key = eventKey(event.sourceKind, event.channel, event.sourceId);
      assigned.set(key, (assigned.get(key) ?? 0) + event.amount);
    }
  }
  const batches = [...buckets.entries()].filter(([, bucket]) => bucket.include)
    .map(([key, bucket]) => [key, summarizeBatch(book, bucket, range.to)] as const)
    .sort(([aKey, { summary: a }], [bKey, { summary: b }]) => {
      const severity = (batch: BatchSummary) => Math.max(Math.abs(batch.platformDelta ?? 0), Math.abs(batch.bankDelta ?? 0));
      const priority = (batch: BatchSummary) => severity(batch) ? 0 : batchStatuses.indexOf(batch.status);
      return priority(a) - priority(b) || severity(b) - severity(a) || compareText(b.lastDate, a.lastDate) || compareText(aKey, bKey);
    });
  const open: OpenCash<Row>[] = [];
  let openCredits = 0, openDebits = 0;
  for (const row of sources) {
    const capacity = expectedCash(row.event), planned = assigned.get(keyOf(row.event)) ?? 0, remaining = capacity - planned;
    if (remaining === 0) continue;
    if (remaining > 0) openCredits += remaining;
    else openDebits -= remaining;
    open.push({ row, capacity, assigned: planned, remaining });
  }
  const statuses = Object.fromEntries(batchStatuses.map((status) => [status, 0])) as Record<BatchStatus, number>;
  let platformBelow = 0, platformAbove = 0, bankBelow = 0, bankAbove = 0;
  let comparablePlatform = 0, comparableBank = 0;
  for (const [, { summary }] of batches) {
    statuses[summary.status]++;
    if (summary.platformDelta !== null) {
      comparablePlatform++;
      if (summary.platformDelta < 0) platformBelow -= summary.platformDelta;
      else platformAbove += summary.platformDelta;
    }
    if (summary.bankDelta !== null) {
      comparableBank++;
      if (summary.bankDelta < 0) bankBelow -= summary.bankDelta;
      else bankAbove += summary.bankDelta;
    }
  }
  return {
    batches: new Map(batches),
    open: open.sort((a, b) => Math.abs(b.remaining) - Math.abs(a.remaining) || compareText(keyOf(a.row.event), keyOf(b.row.event))),
    totals: { statuses, openCredits, openDebits, bankInPeriod, transferCountInPeriod, platformBelow, platformAbove, comparablePlatform, bankBelow, bankAbove, comparableBank },
  };
}
