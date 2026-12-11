import { inPeriod, matchesChannel, sourceRecord } from "../analysis/source";
import { channels } from "../commerce";
import { periodDays } from "../decision/location";
import type { LedgerBook } from "../ledger/book";
import { batchEvidence } from "../ledger/evidence";
import { affectsProfit, expectedCash, groupKey, isSource, type StoredRow } from "../ledger/model";
import { OrderReadError } from "../ledger/orders";
import { calculateProfit } from "../ledger/profit";
import { reconcileLedger } from "../ledger/reconcile";
import { paginate } from "../ledger/view";
import { searchKey } from "../search";
import type { ControlContext, ControlOptions } from "./query";

export const checkKeys = ["sales", "cost", "unassigned", "allocation", "platform", "lines", "bank"] as const;
export type CheckKey = typeof checkKeys[number];
export type CheckState = "reading" | "review" | "unknown";
export type CloseCheck = { key: CheckKey; state: CheckState; count: number | null; amount: number | null };
const state = (known: boolean, needsReview: boolean): CheckState => needsReview ? "review" : known ? "reading" : "unknown";
export const checkLabels: Record<CheckKey, string> = { sales: "Kanal günleri", cost: "Maliyet kapsamı", unassigned: "Ürüne atanmamış gider", allocation: "Dağıtımı açık kaynak", platform: "Ekstre karşılaştırması", lines: "Ekstre satırları", bank: "Banka karşılaştırması" };
export const checkStates: Record<CheckState, string> = { reading: "Kayıtta açık görünmüyor", review: "İncele", unknown: "Dayanak yetersiz" };
export function closeAnalysis(book: LedgerBook<StoredRow>, ctx: ControlContext, opts: ControlOptions) {
  const { scope } = ctx, days = periodDays(scope);
  const scopeChannels = channels.filter((c) => scope.channel === "all" || scope.channel === c);
  const active = new Map(scopeChannels.map((channel) => [channel, new Set<string>()]));
  let unassignedCount = 0, allocationSources = 0;
  for (const { event: e } of book.rows) {
    if (e.date > scope.to) break;
    if (!inPeriod(e.date, scope) || !matchesChannel(e, scope.channel)) continue;
    if (e.kind === "sale") active.get(e.channel)!.add(e.date);
    if (isSource(e) && expectedCash(e)) allocationSources++;
    if (e.kind === "charge" && !e.saleId && affectsProfit(e.category)) unassignedCount++;
  }
  const coverage = [...active].map(([channel, set]) => ({ channel, observed: set.size, possible: days }));
  const foundDays = coverage.reduce((n, x) => n + x.observed, 0), unknownDays = days * coverage.length - foundDays;
  const p = calculateProfit(book, scope, scope.channel), profit = p.totals, unassigned = p.channels.reduce((n, c) => n + c.overhead, 0);
  const cash = reconcileLedger(book, scope, scope.channel);
  const open = cash.open.filter((r) => inPeriod(r.row.event.date, scope)).map(({ row, ...amounts }) => ({ ...sourceRecord(book, row), ...amounts }));
  const allocation = open.reduce((n, x) => { if (x.remaining > 0) n.credits += x.remaining; else n.debits -= x.remaining; return n; }, { count: open.length, credits: 0, debits: 0 });
  const batches = [...cash.batches.values()].map(({ summary }) => summary);
  const stages = batches.reduce((n, r) => {
    if (r.platformDelta === null) n.platformMissing++; else if (r.platformDelta !== 0) n.platformDiff++;
    if (r.bankDelta === null) n.bankMissing++; else if (r.bankDelta !== 0) n.bankDiff++;
    n.lines += r.unresolvedLines; if (r.status === "amounts_equal") n.consistent++;
    return n;
  }, { platformMissing: 0, platformDiff: 0, bankMissing: 0, bankDiff: 0, lines: 0, consistent: 0 });
  const missingCost = profit.missingCostLines, platform = stages.platformMissing + stages.platformDiff, bank = stages.bankMissing + stages.bankDiff;
  const checks: CloseCheck[] = [
    { key: "sales", state: state(foundDays > 0, foundDays > 0 && unknownDays > 0), count: unknownDays, amount: null },
    { key: "cost", state: state(profit.costedLines + missingCost > 0, missingCost > 0), count: profit.costedLines + missingCost ? missingCost : null, amount: null },
    { key: "unassigned", state: state(profit.eventCount > 0, unassignedCount > 0), count: profit.eventCount ? unassignedCount : null, amount: profit.eventCount ? unassigned : null },
    { key: "allocation", state: state(allocationSources > 0, allocation.count > 0), count: allocationSources ? allocation.count : null, amount: null },
    { key: "platform", state: state(batches.length > 0, platform > 0), count: batches.length ? platform : null, amount: null },
    { key: "lines", state: state(cash.totals.comparablePlatform > 0, stages.lines > 0), count: batches.length ? stages.lines : null, amount: null },
    { key: "bank", state: state(batches.length > 0, bank > 0), count: batches.length ? bank : null, amount: null },
  ];
  const batch = opts.batch ? cash.batches.get(groupKey(opts.batch.channel, opts.batch.id)) ?? null : null;
  if (opts.batch && !batch) throw new OrderReadError(404, "Bu hakediş seçili kontrol kesiminde bulunamadı.");
  const proof = batch ? batchEvidence(book, batch, scope.to).map(({ role, row }) => ({ ...sourceRecord(book, row), role })) : [];
  const needle = searchKey(opts.q);
  const filtered = batches.filter((b) => (opts.closeFilter === "all" || (b.status === "amounts_equal") === (opts.closeFilter === "consistent")) && (!needle || searchKey(`${b.id} ${b.channel}`).includes(needle)));
  return { kind: "close" as const, board: { ...ctx, kind: "close" as const, q: opts.q, filter: opts.closeFilter, checks, coverage, foundDays, unknownDays, allocation, profit, unassignedCount, unassigned,
    stages, batchCount: batches.length, priority: batches.find((r) => r.status !== "amounts_equal") ?? null, bankInPeriod: cash.totals.bankInPeriod, selected: batch?.summary ?? null, selectedLines: batch?.lines.slice(0, 12) ?? [], lineCount: batch?.lines.length ?? 0,
    items: paginate(filtered, opts.page, 12), openItems: paginate(open, opts.openPage, 10), proof: paginate(proof, opts.proofPage, 10) }, filtered, proof, open, batches: cash.batches, lines: batch?.lines ?? [] };
}
export type CloseBoard = ReturnType<typeof closeAnalysis>["board"];
