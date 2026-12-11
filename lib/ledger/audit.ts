import type { Channel } from "../commerce";
import { openBook, type LedgerBook } from "./book";
import type { LedgerScope } from "./contracts";
import { compareText, ledgerRules, type StoredRow } from "./model";
import { calculateProfit } from "./profit";
import { reconcileLedger } from "./reconcile";
import { paginate } from "./view";

export const auditRules = "TRY-AUDIT-1";
export const auditLanes = ["product", "statement", "bank", "coverage"] as const;
export type AuditLane = typeof auditLanes[number];
export type AuditKind = "sku_loss" | "statement_below" | "bank_below" | "cost_missing" | "stage_missing" | "line_review";
export type AuditItem = {
  key: string; lane: AuditLane; kind: AuditKind; id: string; channel: Channel; title: string;
  target: "sku" | "batch"; observed: number | null; reference: number | null; difference: number | null;
  count: number | null; periodSales?: boolean; missing?: "allocation" | "statement" | "bank";
};
export type AuditBaseline = { version: number; to: string };

type Cash = ReturnType<typeof reconcileLedger<StoredRow>>;
type FollowRow = { batch: string; channel: Channel; statement: number; beforeBank: number; afterBank: number;
  beforeGap: number; afterGap: number; netMovement: number; movements: number;
  records: { id: string; date: string; amount: number; file: string; row: number; version: number }[] };

function bankFollowUp(book: LedgerBook<StoredRow>, scope: LedgerScope, cash: Cash, baseline: AuditBaseline) {
  const older = baseline.version === scope.version ? book : openBook(book.rows.filter((row) => row.version <= baseline.version));
  const before = reconcileLedger(older, { from: scope.from, to: baseline.to }, scope.channel);
  const rows: FollowRow[] = [];
  const excluded = { changedStatement: 0, olderBankArrived: 0 };
  let candidates = 0;
  for (const [key, prior] of before.batches) {
    const b = prior.summary;
    if (b.bank === null || b.posted === null || b.bankDelta === null || b.bankDelta >= 0) continue;
    candidates++;
    const current = cash.batches.get(key);
    // Older statement rows are a subset of this immutable ledger. Same count means no new rows, even offsetting ones.
    if (!current || current.summary.posted !== b.posted || current.summary.statementCount !== b.statementCount || current.summary.bank === null) {
      excluded.changedStatement++; continue;
    }
    const transfers = current.rows.filter(({ event }) => event.kind === "transfer");
    if (transfers.some(({ event, version }) => event.date <= baseline.to && version > baseline.version)) { excluded.olderBankArrived++; continue; }
    const after = transfers.flatMap(({ event, origin, version }) => event.kind === "transfer" && event.date > baseline.to
      ? [{ id: event.id, date: event.date, amount: event.amount, ...origin, version }] : []);
    rows.push({ batch: b.id, channel: b.channel, statement: b.posted, beforeBank: b.bank, afterBank: current.summary.bank,
      beforeGap: b.bankDelta, afterGap: current.summary.bank - b.posted, netMovement: after.reduce((sum, r) => sum + r.amount, 0),
      movements: after.length, records: after.slice(0, 6) });
  }
  rows.sort((a, b) => Math.abs(b.netMovement) - Math.abs(a.netMovement) || compareText(a.channel, b.channel) || compareText(a.batch, b.batch));
  return { baseline, candidates, excluded, rows, netMovement: rows.length ? rows.reduce((sum, row) => sum + row.netMovement, 0) : null };
}

export function calculateAudit(book: LedgerBook<StoredRow>, scope: LedgerScope, baseline: AuditBaseline | null) {
  const profit = calculateProfit(book, scope, scope.channel);
  const cash = reconcileLedger(book, scope, scope.channel);
  const items: AuditItem[] = [];
  let comparableSkus = 0, skuDeficit = 0;
  for (const s of profit.skus) {
    const base = { id: s.sku, channel: s.channel, title: s.product, target: "sku" as const, observed: s.result };
    if (s.missingCostLines > 0) {
      items.push({ ...base, key: `cost:${s.channel}:${s.sku}`, lane: "coverage", kind: "cost_missing", reference: null, difference: null, count: s.missingCostLines });
    } else {
      comparableSkus++;
      if (s.result !== null && s.result < 0) {
        skuDeficit -= s.result;
        items.push({ ...base, key: `sku:${s.channel}:${s.sku}`, lane: "product", kind: "sku_loss", reference: null, difference: s.result, count: s.costedLines, periodSales: s.soldUnits > 0 });
      }
    }
  }
  for (const { summary: b } of cash.batches.values()) {
    const base = { id: b.id, channel: b.channel, title: b.id, target: "batch" as const };
    if (b.platformDelta !== null && b.platformDelta < 0) items.push({ ...base, key: `statement:${b.channel}:${b.id}`, lane: "statement", kind: "statement_below", observed: b.posted, reference: b.expected, difference: b.platformDelta, count: b.unresolvedLines });
    if (b.bankDelta !== null && b.bankDelta < 0) items.push({ ...base, key: `bank:${b.channel}:${b.id}`, lane: "bank", kind: "bank_below", observed: b.bank, reference: b.posted, difference: b.bankDelta, count: b.transferCount });
    // Only the first missing stage per batch is surfaced; the detail shows every stage.
    const stage = b.expected === null ? "allocation" : b.posted === null ? "statement" : b.bank === null ? "bank" : undefined;
    if (stage) items.push({ ...base, key: `missing:${b.channel}:${b.id}`, lane: "coverage", kind: "stage_missing", observed: null, reference: stage === "bank" ? b.posted : stage === "statement" ? b.expected : null, difference: null, count: null, missing: stage });
    // Even a zero aggregate or above-expected amount doesn't close a row-level exception.
    if (b.unresolvedLines > 0 && b.platformDelta !== null && b.platformDelta >= 0) items.push({ ...base,
      key: `lines:${b.channel}:${b.id}`, lane: "coverage", kind: "line_review", observed: b.posted, reference: b.expected, difference: b.platformDelta, count: b.unresolvedLines });
  }
  items.sort((a, b) => Number(a.lane === "coverage") - Number(b.lane === "coverage")
    || Math.max(0, -(b.difference ?? 0)) - Math.max(0, -(a.difference ?? 0)) || compareText(a.key, b.key));
  const counts = Object.fromEntries(auditLanes.map((lane) => [lane, 0])) as Record<AuditLane, number>;
  for (const item of items) counts[item.lane]++;
  const { comparablePlatform, comparableBank, platformBelow, bankBelow } = cash.totals;
  return { scope, counts, items, totals: { result: profit.totals.result, costedLines: profit.totals.costedLines, missingCostLines: profit.totals.missingCostLines,
    comparableSkus, skuDeficit: comparableSkus ? skuDeficit : null, comparablePlatform, platformBelow: comparablePlatform ? platformBelow : null,
    comparableBank, bankBelow: comparableBank ? bankBelow : null, unassigned: profit.channels.reduce((sum, c) => sum + c.overhead, 0), movements: book.rows.filter(({ event }) => event.date >= scope.from && event.date <= scope.to && (scope.channel === "all" || event.channel === scope.channel)).length },
    followUp: baseline ? bankFollowUp(book, scope, cash, baseline) : null };
}
export type AuditData = ReturnType<typeof calculateAudit>;

export function auditView(data: AuditData, head: number, lane: AuditLane | "all", page: number, followPage: number) {
  const { items, followUp, ...summary } = data;
  return { ...summary, rules: auditRules, ledgerRules, head, lane, priority: items[0] ?? null,
    items: paginate(lane === "all" ? items : items.filter((item) => item.lane === lane), page, 12),
    followUp: followUp && { ...followUp, rows: paginate(followUp.rows, followPage, 8) } };
}
export type AuditView = ReturnType<typeof auditView>;
