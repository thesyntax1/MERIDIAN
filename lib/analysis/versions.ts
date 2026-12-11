import { openBook, type LedgerBook } from "../ledger/book";
import { ledgerKinds, ledgerRules, type ImportReceipt, type LedgerKind, type StoredRow } from "../ledger/model";
import { calculateProfit, recordedImpact } from "../ledger/profit";
import { paginate } from "../ledger/view";
import { searchKey } from "../search";
import { analysisRules, type AnalysisContext, type AnalysisOptions, type VersionStage } from "./query";
import { matchesChannel, sourceRecord, sourceSort, type AnalysisSource } from "./source";

export type VersionRecord = AnalysisSource & { stage: Exclude<VersionStage,"all"> };
export type VersionReceipt = Pick<ImportReceipt,"version" | "createdAt" | "count"> & { files: Pick<ImportReceipt["files"][number],"kind" | "name" | "count">[] };
export type VersionReceipts = { before: VersionReceipt | null; after: VersionReceipt | null };
export function versionAnalysis(book: LedgerBook<StoredRow>, context: AnalysisContext, options: AnalysisOptions, receipts: VersionReceipts) {
  const { scope, base } = context;
  const old = openBook(book.rows.filter((r) => r.version <= base));
  const before = calculateProfit(old, scope, scope.channel).totals, after = calculateProfit(book, scope, scope.channel).totals;
  const counts = { all: 0, inside: 0, before: 0, after: 0 };
  const types = Object.fromEntries(ledgerKinds.map((kind) => [kind, 0])) as Record<LedgerKind, number>;
  const known = { movements: 0, effect: 0, moneyExcluded: 0, earlierCosts: 0 };
  const queried: VersionRecord[] = [];
  const needle = searchKey(options.q);
  for (const row of book.rows) {
    const { event: e } = row;
    if (row.version <= base || !matchesChannel(e, scope.channel)) continue;
    const stage = e.date < scope.from ? "before" : e.date > scope.to ? "after" : "inside";
    const impact = stage === "inside" ? recordedImpact(e) : null;
    counts.all++; counts[stage]++; types[e.kind]++;
    if (stage === "inside") {
      if (impact === null) known.moneyExcluded++;
      else { known.movements++; known.effect += impact; }
    }
    if (stage === "before" && e.kind === "charge" && e.category === "cogs" && e.saleId) known.earlierCosts++;
    if ((options.stage !== "all" && options.stage !== stage) || (options.event !== "all" && options.event !== e.kind)) continue;
    const evidence = sourceRecord(book, row, impact);
    const { sale } = evidence;
    if (needle && !searchKey([e.id, e.channel, row.origin.file, sale?.id, sale?.sku, sale?.product, sale?.orderId, "batchId" in e ? e.batchId : null].filter(Boolean).join(" ")).includes(needle)) continue;
    queried.push({ ...evidence, stage });
  }
  queried.sort((a, b) => b.row.version - a.row.version || sourceSort(a.row, b.row));
  const board = { ...context, kind: "versions" as const, rules: analysisRules, ledgerRules, pinned: !!options.scope, before, after, receipts,
    counts, types, known, stage: options.stage, event: options.event, q: options.q, records: paginate(queried, options.page, 12) };
  return { board, queried };
}
export type VersionBoard = ReturnType<typeof versionAnalysis>["board"];
