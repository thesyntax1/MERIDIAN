import { inPeriod, matchesChannel } from "../analysis/source";
import type { ChannelFilter } from "../commerce";
import type { BatchAnchor } from "../control/query";
import type { LedgerBook } from "../ledger/book";
import { walkBatchEvidence } from "../ledger/evidence";
import { eventKey, groupKey, keyOf, type StoredRow } from "../ledger/model";
import { recordedImpact } from "../ledger/profit";
import type { ReviewPeriod } from "./model";

export type EvidenceRole = "period" | "sale_anchor" | "reversal_anchor" | "batch_line" | "batch_source" | "cost_coverage";
export type BasisEvidence = { row: StoredRow; role: EvidenceRole; batch: BatchAnchor | null };
type BatchRows = { anchor: BatchAnchor; rows: readonly StoredRow[] };
type ReadBatches = (keys: ReadonlySet<string>) => Iterable<BatchRows>;
type ReadCosts = (saleKeys: ReadonlySet<string>) => Iterable<StoredRow>;
const tag = (row: StoredRow, role: EvidenceRole, batch: BatchAnchor | null = null): BasisEvidence => ({ row, role, batch });

/** The same cutoff-safe membership serves the frozen hash, full diff and indexed radar. */
export function* walkReviewEvidence(book: LedgerBook<StoredRow>, scope: ReviewPeriod, periodRows: Iterable<StoredRow>, readBatches: ReadBatches, readCosts: ReadCosts) {
  const batchKeys = new Set<string>(), profitSales = new Set<string>();
  function anchor(key: string) {
    const row = book.byKey.get(key);
    return row && row.event.date <= scope.to ? row : undefined;
  }
  for (const row of periodRows) {
    const e = row.event;
    if (e.date > scope.to) break;
    if (!inPeriod(e.date, scope) || !matchesChannel(e, scope.channel)) continue;
    const batch = "batchId" in e ? { id: e.batchId, channel: e.channel } : null;
    if (batch) batchKeys.add(groupKey(batch.channel, batch.id));
    yield tag(row, "period", batch);
    if (e.kind === "sale") profitSales.add(keyOf(e));
    if ((e.kind === "refund" || e.kind === "charge") && e.saleId) {
      const sale = eventKey("sale", e.channel, e.saleId), prior = anchor(sale);
      if (prior) yield tag(prior, "sale_anchor");
      if (recordedImpact(e) !== null) profitSales.add(sale);
      if (e.kind === "refund" && e.reverses) {
        const original = anchor(eventKey("refund", e.channel, e.reverses));
        if (original) yield tag(original, "reversal_anchor");
      }
    }
  }
  for (const { anchor: batch, rows } of readBatches(batchKeys)) {
    for (const { row, role } of walkBatchEvidence(book, rows, scope.to)) yield tag(row, role === "batch" ? "batch_line" : "batch_source", batch);
  }
  for (const row of readCosts(profitSales)) {
    const e = row.event;
    if (e.date < scope.from && e.kind === "charge" && e.category === "cogs" && e.saleId && profitSales.has(eventKey("sale", e.channel, e.saleId))) yield tag(row, "cost_coverage");
  }
}

function cutIndex(rows: readonly StoredRow[], day: string, inclusive: boolean) {
  let lo = 0, hi = rows.length;
  while (lo < hi) {
    const m = (lo + hi) >>> 1, date = rows[m].event.date;
    if (date < day || (inclusive && date === day)) lo = m + 1;
    else hi = m;
  }
  return lo;
}
/** One index per consistent ledger cut; no repeated valuation, reconciliation or hashing per file. */
export function reviewEvidenceProbe(book: LedgerBook<StoredRow>) {
  type Cut = { rows: StoredRow[]; maxVersion: number[] };
  const cuts = new Map<ChannelFilter, Cut>(), batches = new Map<string, { anchor: BatchAnchor; rows: StoredRow[] }>(), costs = new Map<string, StoredRow[]>();
  function index(channel: ChannelFilter, row: StoredRow) {
    const p = cuts.get(channel) ?? { rows: [], maxVersion: [] };
    p.rows.push(row); p.maxVersion.push(Math.max(row.version, p.maxVersion.at(-1) ?? 0)); cuts.set(channel, p);
  }
  for (const row of book.rows) {
    const e = row.event;
    index("all", row); index(e.channel, row);
    if ("batchId" in e) {
      const key = groupKey(e.channel, e.batchId), batch = batches.get(key) ?? { anchor: { id: e.batchId, channel: e.channel }, rows: [] };
      batch.rows.push(row); batches.set(key, batch);
    } else if (e.kind === "charge" && e.category === "cogs" && e.saleId) {
      const key = eventKey("sale", e.channel, e.saleId), lines = costs.get(key) ?? [];
      lines.push(row); costs.set(key, lines);
    }
  }
  function* groupRows(keys: ReadonlySet<string>) {
    for (const key of keys) { const batch = batches.get(key); if (batch) yield batch; }
  }
  return function hasChange(scope: ReviewPeriod, fixedVersion: number) {
    const cut = cuts.get(scope.channel);
    if (!cut) return false;
    const end = cutIndex(cut.rows, scope.to, true);
    if (!end || cut.maxVersion[end - 1] <= fixedVersion) return false;
    const start = cutIndex(cut.rows, scope.from, false);
    if (start >= end) return false;
    function* costRows(keys: ReadonlySet<string>) {
      for (const key of keys) for (const row of costs.get(key) ?? []) { if (row.event.date >= scope.from) break; yield row; }
    }
    function* roots(rows: StoredRow[]) { for (let i = start; i < end; i++) yield rows[i]; }
    for (const { row } of walkReviewEvidence(book, scope, roots(cut.rows), groupRows, costRows)) if (row.version > fixedVersion) return true;
    return false;
  };
}
