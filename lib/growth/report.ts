import { faceAmount } from "../analysis/source";
import { spreadsheetText as text } from "../csv";
import type { DecisionBoundary } from "../decision/location";
import type { LedgerBook } from "../ledger/book";
import { tryText } from "../ledger/export";
import { ledgerRules, type StoredRow } from "../ledger/model";
import { basketAnalysis, type BasketBoard } from "./baskets";
import { costCoverage, type CostBoard } from "./costs";
import { portfolioAnalysis, type PortfolioBoard } from "./portfolio";
import { growthHref, growthPaths, growthRules, type GrowthContext, type GrowthOptions } from "./query";

export type GrowthBoard = PortfolioBoard | BasketBoard | CostBoard;
export type GrowthResult = { format: "json"; view: GrowthBoard } | { format: "csv"; csv: string; filename: string };
export function growthFilename(tool: GrowthBoard["kind"], { scope }: GrowthContext, boundary: DecisionBoundary) {
  return `meridian-${growthPaths[tool].slice(1)}-${boundary.demo ? "ornek-" : ""}v${scope.version}-${scope.to}.csv`;
}
const columns = ["section", "key", "status", "record_channel", "sku", "sku_2", "label", "related_label", "date", "order_id", "sale_id", "event_id", "record_file", "record_row", "record_version",
  "value_try", "basis_try", "net_try", "result_try", "amount_try", "count", "units", "orders", "first_orders", "second_orders", "missing_cost", "rank", "share_percent", "cumulative_percent", "if_first_percent", "if_second_percent", "lift"] as const;
type Detail = Partial<Record<(typeof columns)[number], string | number | null>>;
const pct = (n: number | null) => n?.toFixed(4) ?? "";
function writer(ctx: GrowthContext, options: GrowthOptions, boundary: DecisionBoundary) {
  const { scope } = ctx;
  const path = growthHref(options.tool, boundary, { ...options, scope, page: 1, proofPage: 1 });
  const prefix = [growthRules, ledgerRules, options.tool, boundary.demo ? "synthetic" : "private", scope.version, scope.from, scope.to, text(scope.channel)].join(",");
  const rows = [`rules,ledger_rules,report,source_mode,version,from,to,channel,${columns.join(",")},path`];
  return { write: (info: Detail) => rows.push(`${prefix},${columns.map((k) => {
    const v = info[k];
    if (typeof v !== "string") return v ?? "";
    const numberCell = k.endsWith("_try") || k.endsWith("_percent") || k === "lift";
    return numberCell && /^-?\d+(\.\d+)?$/.test(v) ? v : v ? text(v) : "";
  }).join(",")},${text(path)}`), build: () => `\uFEFF${rows.join("\r\n")}\r\n` };
}
export function growthReport(book: LedgerBook<StoredRow>, ctx: GrowthContext, opts: GrowthOptions, boundary: DecisionBoundary): GrowthResult {
  const filename = growthFilename(opts.tool, ctx, boundary), out = writer(ctx, opts, boundary);
  if (opts.tool === "portfolio") {
    const { board, filtered, proof } = portfolioAnalysis(book, ctx, opts);
    if (opts.format === "json") return { format: "json", view: board };
    out.write({ section: "scope", key: "period", basis_try: tryText(board.summary.basis), net_try: tryText(board.summary.net), result_try: tryText(board.summary.total), count: board.summary.skuCount, share_percent: pct(board.summary.top3) });
    out.write({ section: "scope", key: "assigned_result", result_try: tryText(board.summary.assigned) });
    out.write({ section: "scope", key: "unassigned_expenses", value_try: tryText(board.summary.unassigned) });
    for (const group of board.groups) out.write({ section: "segments", key: group.band, basis_try: tryText(group.basis), count: group.count, share_percent: pct(group.share) });
    for (const row of filtered) out.write({ section: "products", status: row.segment, record_channel: row.channel, sku: row.sku, label: row.product, basis_try: tryText(row.basis), net_try: tryText(row.netSales),
      result_try: tryText(row.result), orders: row.orders, units: row.soldUnits, missing_cost: row.missingCostLines, rank: row.rank, share_percent: pct(row.share), cumulative_percent: pct(row.cumulative) });
    for (const { row, sale, impact } of proof) out.write({ section: "selected_sku_evidence", key: row.event.kind, record_channel: row.event.channel, sku: sale?.sku, label: sale?.product, date: row.event.date, order_id: sale?.orderId,
      sale_id: sale?.id, event_id: row.event.id, record_file: row.origin.file, record_row: row.origin.row, record_version: row.version, value_try: tryText(impact), amount_try: tryText(faceAmount(row.event)) });
  } else if (opts.tool === "baskets") {
    const { board, filtered, proof } = basketAnalysis(book, ctx, opts);
    if (opts.format === "json") return { format: "json", view: board };
    for (const group of board.summary) {
      for (const k of ["accepted", "multi", "split", "wide"] as const) out.write({ section: "scope", key: k, record_channel: group.channel, count: group[k] });
    }
    for (const pair of filtered) out.write({ section: "pairs", record_channel: pair.channel, sku: pair.left, sku_2: pair.right, label: pair.first.product, related_label: pair.second.product,
      status: pair.thin ? "thin_sample" : "observed", count: pair.together, orders: pair.orders, first_orders: pair.first.orders, second_orders: pair.second.orders,
      share_percent: pct(pair.support), if_first_percent: pct(pair.givenFirst), if_second_percent: pct(pair.givenSecond), lift: pct(pair.lift) });
    for (const basket of proof) for (const { event: e, origin, version } of basket.lines) out.write({ section: "pair_evidence", record_channel: e.channel, sku: e.sku, label: e.product, date: e.date, order_id: e.orderId,
      sale_id: e.id, event_id: e.id, record_file: origin.file, record_row: origin.row, record_version: version, basis_try: tryText(e.gross - e.discount), units: e.units });
  } else {
    const { board, filtered } = costCoverage(book, ctx, opts);
    if (opts.format === "json") return { format: "json", view: board };
    out.write({ section: "scope", key: "sales_without_cutoff_cost", basis_try: tryText(board.affectedSales) });
    for (const [key, count] of Object.entries(board.counts)) out.write({ section: "scope", key, count });
    for (const { sale: { event: e, origin, version }, first, state } of filtered) {
      out.write({ section: "sales", status: state, record_channel: e.channel, sku: e.sku, label: e.product, date: e.date, order_id: e.orderId, sale_id: e.id,
        event_id: e.id, record_file: origin.file, record_row: origin.row, record_version: version, basis_try: tryText(e.gross - e.discount), units: e.units });
      if (first) out.write({ section: "first_cogs_source", status: state, record_channel: e.channel, sku: e.sku, date: first.event.date, order_id: e.orderId, sale_id: e.id,
        event_id: first.event.id, record_file: first.origin.file, record_row: first.origin.row, record_version: first.version, amount_try: tryText(first.event.amount) });
    }
  }
  return { format: "csv", csv: out.build(), filename };
}
