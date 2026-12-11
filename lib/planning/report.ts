import { faceAmount, type AnalysisSource } from "../analysis/source";
import type { DecisionBoundary } from "../decision/location";
import type { LedgerBook } from "../ledger/book";
import { ledgerRules, type StoredRow } from "../ledger/model";
import { bundleAnalysis, type BundleBoard } from "./bundle";
import { csvCell, decimalCell, moneyCell, planFilename } from "./export";
import { goalAnalysis, type GoalBoard } from "./goals";
import { planHref, planningRules, type PlanContext, type PlanOptions, type PlanPath } from "./query";
import { rhythmAnalysis, type RhythmBoard } from "./rhythm";

export type PlanBoard = RhythmBoard | BundleBoard | GoalBoard;
export type PlanningReport = { format: "json"; view: PlanBoard } | { format: "csv"; csv: string; filename: string };
export function boardPath(board: PlanBoard): PlanPath & { scope: PlanContext["scope"] } {
  const { scope, cut, proof } = board;
  return board.kind === "bundle" ? { scope, pair: board.pair, proofPage: proof.page } : board.kind === "rhythm" ? { scope, metric: board.metric, sku: board.sku, day: board.day, proofPage: proof.page }
    : { scope, cut, day: board.day, proofPage: proof.page };
}
const columns = ["section", "state", "date", "weekday_index", "record_channel", "sku", "label", "event_kind", "event_id", "sale_id", "order_id", "record_file", "record_row", "record_version",
  "count", "covered", "days_in_scope", "units", "orders", "discounted_try", "net_try", "result_try", "value_try", "amount_try", "cost_try", "unit_price_try", "unit_cost_try", "mean", "accumulated_net_try", "accumulated_result_try"] as const;
type Detail = Partial<Record<(typeof columns)[number], string | number | null>>;
export function planningReport(book: LedgerBook<StoredRow>, ctx: PlanContext, opts: PlanOptions, boundary: DecisionBoundary): PlanningReport {
  const { scope, cut } = ctx, view = opts.tool === "rhythm" ? rhythmAnalysis(book, ctx, opts) : opts.tool === "bundle" ? bundleAnalysis(book, ctx, opts) : goalAnalysis(book, ctx, opts);
  const board = view.board;
  if (opts.format === "json") return { format: "json", view: board };
  const path = planHref(board.kind, boundary, { ...boardPath(board), proofPage: 1 });
  const prefix = [planningRules, ledgerRules, board.kind, boundary.demo ? "synthetic" : "private", scope.version, scope.from, scope.to, cut, scope.channel, board.kind === "rhythm" ? board.metric : ""].map(csvCell).join(",");
  const rows = [`rules,ledger_rules,report,source_mode,version,from,to,through,channel,metric,${columns.join(",")},path`];
  function write(r: Detail) {
    rows.push(`${prefix},${columns.map((k) => {
      const n = r[k];
      return typeof n === "string" && (k.endsWith("_try") || k === "mean") && /^-?\d+\.\d+$/.test(n) ? n : n === "" ? "" : csvCell(n);
    }).join(",")},${csvCell(path)}`);
  }
  function evidence({ row: { event: e, origin, version }, sale, impact }: AnalysisSource) {
    write({ section: "evidence", date: e.date, record_channel: e.channel, sku: sale?.sku, label: sale?.product, event_kind: e.kind, event_id: e.id,
      sale_id: sale?.id, order_id: sale?.orderId, units: e.kind === "sale" ? e.units : undefined, record_file: origin.file, record_row: origin.row, record_version: version,
      value_try: moneyCell(impact), amount_try: moneyCell(faceAmount(e)) });
  }
  if (board.kind === "rhythm") {
    write({ section: "scope", sku: board.sku, label: board.product, covered: board.observed, days_in_scope: board.days.length, count: board.totals?.lines,
      units: board.totals?.units, orders: board.totals?.orders, discounted_try: moneyCell(board.totals?.sales) });
    for (const d of board.days) write({ section: "calendar", date: d.date, weekday_index: d.weekday + 1, state: d.state, count: d.totals?.lines, units: d.totals?.units,
      orders: d.totals?.orders, discounted_try: moneyCell(d.totals?.sales) });
    for (const d of board.groups) write({ section: "weekday", weekday_index: d.weekday + 1, covered: d.observed, days_in_scope: d.possible,
      mean: decimalCell(d.mean === null ? null : board.metric === "sales" ? d.mean / 100 : d.mean) });
  } else if (board.kind === "bundle") {
    for (const b of board.products ?? []) write({ section: "product_basis", record_channel: scope.channel, sku: b.sku, label: b.product, count: b.lines, covered: b.covered,
      orders: b.orders, units: b.units, discounted_try: moneyCell(b.sales), cost_try: moneyCell(b.cogs), unit_price_try: moneyCell(b.unitPrice), unit_cost_try: moneyCell(b.unitCost) });
  } else {
    write({ section: "scope", state: board.basis.missingCost ? "partial_cost" : "observed", count: board.basis.missingCost, covered: board.observed, days_in_scope: board.elapsed,
      net_try: moneyCell(board.basis.net), result_try: moneyCell(board.basis.result) });
    for (const d of board.days) write({ section: "calendar", date: d.date, state: d.state, count: d.state === "recorded" ? d.count : undefined, net_try: moneyCell(d.net), result_try: moneyCell(d.result),
      accumulated_net_try: moneyCell(d.accumulatedNet), accumulated_result_try: moneyCell(d.accumulatedResult) });
  }
  for (const record of view.proof) evidence(record);
  return { format: "csv", filename: planFilename(board.kind, scope, boundary), csv: `\uFEFF${rows.join("\r\n")}\r\n` };
}
