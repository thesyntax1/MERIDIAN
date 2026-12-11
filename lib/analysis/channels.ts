import { addDays, channels } from "../commerce";
import { bridgeParts } from "../decision/bridge";
import { periodDays } from "../decision/location";
import type { LedgerBook } from "../ledger/book";
import { compareText, ledgerRules, type StoredRow } from "../ledger/model";
import { calculateProfit, recordedImpact, type ProfitTotals } from "../ledger/profit";
import { paginate } from "../ledger/view";
import { analysisRules, type AnalysisContext, type AnalysisOptions } from "./query";
import { inPeriod, matchesChannel, sourceRecord, sourceSort } from "./source";

const known = <T extends ProfitTotals>(r: T | undefined): T | null => r?.eventCount ? r : null;
const comparable = (a: ProfitTotals | null, b: ProfitTotals | null) => !!a && !!b && !a.missingCostLines && !b.missingCostLines;
const change = (a: number | null, b: number | null) => a !== null && b !== null ? b - a : null;

export function channelAnalysis(book: LedgerBook<StoredRow>, context: AnalysisContext, options: AnalysisOptions) {
  const { scope, first } = context;
  const before = first ? calculateProfit(book, first, scope.channel) : null;
  const after = calculateProfit(book, scope, scope.channel);
  const previous = known(before?.totals), current = known(after.totals);
  const compareProfit = comparable(previous, current);
  const movement = bridgeParts.map(({ key, label, value }) => {
    const prior = previous ? value(previous) : null, recent = current ? value(current) : null;
    return { key, label, prior, recent, delta: compareProfit ? change(prior, recent) : null };
  });
  const leader = [...movement].filter((r) => r.delta).sort((a, b) => Math.abs(b.delta!) - Math.abs(a.delta!) || compareText(a.key, b.key))[0] ?? null;
  const perChannel = channels.filter((c) => scope.channel === "all" || scope.channel === c).map((channel) => {
    const old = known(before?.channels.find((x) => x.channel === channel)), now = known(after.channels.find((x) => x.channel === channel));
    return { channel, previous: old, current: now, grossShare: now && current && current.gross > 0 ? now.gross / current.gross * 100 : null,
      resultDelta: comparable(old, now) ? change(old?.result ?? null, now?.result ?? null) : null,
      netDelta: change(old?.netSales ?? null, now?.netSales ?? null) };
  });
  const days = Array.from({ length: periodDays(scope) }, (_, i) => ({ date: addDays(scope.from, i), movements: 0, net: 0, result: 0 }));
  const daysByDate = new Map(days.map((d) => [d.date, d]));
  const proof: ReturnType<typeof sourceRecord>[] = [];
  for (const row of book.rows) {
    const { event } = row;
    if (!matchesChannel(event, scope.channel) || !inPeriod(event.date, scope)) continue;
    const impact = recordedImpact(event);
    if (impact === null) continue;
    const point = daysByDate.get(event.date)!;
    point.movements++; point.result += impact;
    if (event.kind === "sale" || event.kind === "refund") point.net += impact;
    if (options.day === event.date) proof.push(sourceRecord(book, row, impact));
  }
  proof.sort((a, b) => sourceSort(a.row, b.row));
  const series = days.map((d) => ({ ...d, result: d.movements ? d.result : null, net: d.movements ? d.net : null }));
  const board = { ...context, kind: "channels" as const, rules: analysisRules, ledgerRules, pinned: !!options.scope, previous, current, series, perChannel, movement, leader,
    resultDelta: compareProfit ? change(previous?.result ?? null, current?.result ?? null) : null,
    compareIssue: !first ? "boundary" as const : !previous || !current ? "no_movement" as const : !compareProfit ? "missing_cost" as const : null,
    day: options.day, records: paginate(proof, options.page, 12) };
  return { board, proof };
}
export type ChannelBoard = ReturnType<typeof channelAnalysis>["board"];
