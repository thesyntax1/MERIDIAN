import { spreadsheetText as cell } from "../csv";
import type { DecisionBoundary } from "../decision/location";
import type { LedgerBook } from "../ledger/book";
import { tryText } from "../ledger/export";
import { ledgerRules, type StoredRow } from "../ledger/model";
import { channelAnalysis, type ChannelBoard } from "./channels";
import { analysisHref, analysisPaths, analysisRules, type AnalysisContext, type AnalysisOptions, type AnalysisTool } from "./query";
import { returnAnalysis, type ReturnBoard } from "./returns";
import { faceAmount, type AnalysisSource } from "./source";
import { versionAnalysis, type VersionBoard, type VersionReceipts } from "./versions";

export type AnalysisBoard = ChannelBoard | ReturnBoard | VersionBoard;
export type AnalysisResponse = { format: "json"; view: AnalysisBoard } | { format: "csv"; filename: string; csv: string };
export function analysisFilename(tool: AnalysisTool, context: AnalysisContext, boundary: DecisionBoundary) {
  return `meridian-${analysisPaths[tool].slice(1)}-${boundary.demo ? "ornek-" : ""}v${context.scope.version}-${context.scope.to}.csv`;
}

type Info = { label?: string; date?: string; channel?: string; kind?: string; id?: string; stage?: string; file?: string; row?: number; v?: number; sale?: string; order?: string; sku?: string; saleDate?: string; status?: string; sourceAmount?: number; reverses?: string };
function writer(ctx: AnalysisContext, opt: AnalysisOptions, boundary: DecisionBoundary) {
  const { scope, first, through, base } = ctx;
  const path = analysisHref(opt.tool, boundary, { ...opt, scope, page: 1, proofPage: 1, postingPage: 1 });
  const prefix = [analysisRules, ledgerRules, opt.tool, boundary.demo ? "synthetic" : "private", String(scope.version), opt.tool === "versions" ? String(base) : "", scope.from, scope.to, cell(scope.channel),
    opt.tool === "channels" ? first?.from ?? "" : "", opt.tool === "channels" ? first?.to ?? "" : "", opt.tool === "returns" ? through : ""];
  const lines = ["rules,ledger_rules,report,source_mode,version,base_version,from,to,channel,previous_from,previous_to,observed_to,section,key,unit,value,previous_value,label,date,record_channel,event_kind,event_id,posting_stage,origin_file,origin_row,import_version,sale_id,order_id,sku,sale_date,status,source_amount_try,reversed_event_id,path"];
  const put = (section: string, key: string, unit: "TRY" | "records" | "units" | "percent", value: number | null, previous: number | null = null, info: Info = {}) => {
    const text = (n: number | null) => unit === "TRY" ? tryText(n) : n === null ? "" : unit === "percent" ? n.toFixed(4) : String(n);
    lines.push([...prefix, section, key, unit, text(value), text(previous), cell(info.label ?? ""), info.date ?? "", cell(info.channel ?? ""), info.kind ?? "", cell(info.id ?? ""),
      info.stage ?? "", cell(info.file ?? ""), info.row?.toString() ?? "", info.v?.toString() ?? "", cell(info.sale ?? ""), cell(info.order ?? ""), cell(info.sku ?? ""), info.saleDate ?? "", info.status ?? "", tryText(info.sourceAmount ?? null), cell(info.reverses ?? ""), cell(path)].join(","));
  };
  const proof = (section: string, record: AnalysisSource, stage?: string, status?: string) => {
    const { row: { event, origin, version }, sale, impact } = record;
    put(section, "recorded_profit_impact", "TRY", impact, null, { label: sale?.product, date: event.date, channel: event.channel, kind: event.kind, id: event.id,
      stage, status, file: origin.file, row: origin.row, v: version, sale: sale?.id, sku: sale?.sku, order: sale?.orderId, saleDate: sale?.date, sourceAmount: faceAmount(event),
      reverses: "reverses" in event ? event.reverses : undefined });
  };
  return { put, proof, csv: () => `\uFEFF${lines.join("\r\n")}\r\n` };
}

export function analysisResult(book: LedgerBook<StoredRow>, ctx: AnalysisContext, options: AnalysisOptions, boundary: DecisionBoundary, receipts: VersionReceipts = { before: null, after: null }): AnalysisResponse {
  const filename = analysisFilename(options.tool, ctx, boundary);
  if (options.tool === "channels") {
    const { board, proof } = channelAnalysis(book, ctx, options);
    if (options.format === "json") return { format: "json", view: board };
    const out = writer(ctx, options, boundary);
    out.put("scope", "recorded_result", "TRY", board.current?.result ?? null, board.previous?.result ?? null, { status: board.compareIssue ?? "comparable" });
    out.put("scope", "net_sales", "TRY", board.current?.netSales ?? null, board.previous?.netSales ?? null);
    out.put("scope", "result_difference", "TRY", board.resultDelta);
    for (const row of board.perChannel) {
      out.put("channel", "recorded_result", "TRY", row.current?.result ?? null, row.previous?.result ?? null, { channel: row.channel });
      out.put("channel", "net_sales", "TRY", row.current?.netSales ?? null, row.previous?.netSales ?? null, { channel: row.channel });
      out.put("channel", "result_difference", "TRY", row.resultDelta, null, { channel: row.channel });
      out.put("channel", "net_sales_difference", "TRY", row.netDelta, null, { channel: row.channel });
      out.put("channel", "recorded_margin", "percent", row.current?.margin ?? null, row.previous?.margin ?? null, { channel: row.channel });
      out.put("channel", "costed_lines", "records", row.current?.costedLines ?? null, row.previous?.costedLines ?? null, { channel: row.channel });
      out.put("channel", "missing_cost_lines", "records", row.current?.missingCostLines ?? null, row.previous?.missingCostLines ?? null, { channel: row.channel });
      out.put("channel", "unassigned_expenses", "TRY", row.current?.overhead ?? null, row.previous?.overhead ?? null, { channel: row.channel });
      out.put("channel", "gross_share", "percent", row.grossShare, null, { channel: row.channel });
    }
    for (const part of board.movement) {
      out.put("bridge", part.key, "TRY", part.recent, part.prior, { label: part.label });
      out.put("bridge_difference", part.key, "TRY", part.delta, null, { label: part.label });
    }
    for (const d of board.series) {
      out.put("daily", "net_sales", "TRY", d.net, null, { date: d.date });
      out.put("daily", "recorded_result", "TRY", d.result, null, { date: d.date });
      out.put("daily", "movements", "records", d.movements, null, { date: d.date });
    }
    for (const p of proof) out.proof("selected_day", p);
    return { format: "csv", filename, csv: out.csv() };
  }
  if (options.tool === "returns") {
    const { board, lines, proof, periodProof } = returnAnalysis(book, ctx, options);
    if (options.format === "json") return { format: "json", view: board };
    const out = writer(ctx, options, boundary);
    const { summary, posted } = board;
    out.put("cohort", "sales_after_discount", "TRY", summary.lines ? summary.saleNet : null);
    out.put("cohort", "sold_units", "units", summary.sold);
    out.put("cohort", "sale_lines", "records", summary.lines);
    out.put("cohort", "refund_movements", "records", summary.movements, null, { date: board.observedThrough ?? undefined });
    out.put("cohort", "gross_refund", "TRY", summary.movements ? summary.gross : null);
    out.put("cohort", "reversal_credit", "TRY", summary.movements ? summary.credits : null);
    out.put("cohort", "net_refund", "TRY", summary.movements ? summary.amount : null);
    out.put("cohort", "net_returned_units", "units", summary.movements ? summary.units : null);
    out.put("cohort", "recorded_amount_ratio", "percent", board.amountRate);
    out.put("cohort", "recorded_unit_ratio", "percent", board.unitRate);
    out.put("posted_in_sales_window", "refund_movements", "records", posted.movements);
    out.put("posted_in_sales_window", "net_refund", "TRY", posted.movements ? posted.amount : null);
    out.put("posted_in_sales_window", "pre_window_sale_movements", "records", posted.preCohortMovements);
    out.put("posted_in_sales_window", "pre_window_sale_refund", "TRY", posted.preCohortMovements ? posted.preCohortAmount : null);
    for (const r of lines) {
      const { event: s, origin, version } = r.sale;
      const info = { label: s.product, date: r.last ?? undefined, channel: s.channel, kind: "sale", id: s.id, file: origin.file, row: origin.row, v: version, sale: s.id, order: s.orderId,
        sku: s.sku, saleDate: s.date, status: r.state, sourceAmount: s.gross - s.discount };
      out.put("selected_sales", "net_refund", "TRY", r.movements ? r.amount : null, null, info);
      out.put("selected_sales", "net_returned_units", "units", r.movements ? r.units : null, null, info);
    }
    for (const p of proof) out.proof("selected_sale_refund_evidence", p);
    for (const p of periodProof) out.proof("period_refund_evidence", p, undefined, p.earlierSale ? "earlier_sale" : "selected_sales");
    return { format: "csv", filename, csv: out.csv() };
  }
  const { board, queried } = versionAnalysis(book, ctx, options, receipts);
  if (options.format === "json") return { format: "json", view: board };
  const out = writer(ctx, options, boundary);
  out.put("scope", "recorded_result", "TRY", board.after.result, board.before.result);
  out.put("scope", "added_recorded_effect", "TRY", board.known.movements ? board.known.effect : null);
  out.put("scope", "missing_cost_lines", "records", board.after.missingCostLines, board.before.missingCostLines);
  out.put("scope", "added_out_of_period_costs", "records", board.known.earlierCosts);
  for (const [key, value] of Object.entries(board.counts)) out.put("added_count", key, "records", value);
  for (const [key, value] of Object.entries(board.types)) out.put("event_type", key, "records", value);
  for (const p of queried) out.proof("appended_records", p, p.stage);
  return { format: "csv", filename, csv: out.csv() };
}
