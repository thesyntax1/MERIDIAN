import { faceAmount, type AnalysisSource } from "../analysis/source";
import type { DecisionBoundary } from "../decision/location";
import type { LedgerBook } from "../ledger/book";
import { ledgerRules, type StoredRow } from "../ledger/model";
import { tryText } from "../ledger/export";
import { csvCell } from "../planning/export";
import { salesBridge, type SalesBridgeBoard } from "./bridge";
import { closeAnalysis, type CloseBoard } from "./close";
import { expenseAtlas, type ExpenseAtlasBoard } from "./expenses";
import { costPulse, type CostPulseBoard } from "./pulse";
import { controlFile, controlPath } from "./location";
import { controlHref, controlRules, type ControlContext, type ControlOptions } from "./query";

const moneyCell = (n: number | null | undefined) => tryText(n ?? null);

export type ControlBoard = CloseBoard | ExpenseAtlasBoard | SalesBridgeBoard | CostPulseBoard;
export type ControlReport = { format: "json"; view: ControlBoard } | { format: "csv"; filename: string; csv: string };
const cols = ["section", "key", "state", "record_channel", "sku", "label", "cohort", "batch_id", "date", "deadline", "kind", "event_id", "cash_source", "source_kind", "source_id", "reverses", "sale_id", "order_id", "sale_date", "sale_file", "sale_record_no", "sale_version", "file", "record_no", "record_version", "count", "units", "days", "ready", "late", "missing", "pending", "outside",
  "amount_try", "gross_try", "discount_try", "impact_try", "linked_try", "unassigned_try", "credit_try", "positive_try", "before_try", "after_try", "delta_try", "unit_try", "unit_cost_try", "spread_try", "expected_try", "statement_try", "bank_try", "bank_delta_try", "assigned_try"] as const;
type Row = Partial<Record<typeof cols[number], string | number | null>>;
export function controlReport(book: LedgerBook<StoredRow>, ctx: ControlContext, opts: ControlOptions, boundary: DecisionBoundary): ControlReport {
  const data = opts.tool === "bridge" ? salesBridge(book, ctx, opts) : opts.tool === "pulse" ? costPulse(book, ctx, opts) : opts.tool === "expenses" ? expenseAtlas(book, ctx, opts) : closeAnalysis(book, ctx, opts);
  const board = data.board;
  if (opts.format === "json") return { format: "json", view: board };
  const { scope, first, through } = ctx;
  const path = controlHref(board.kind, boundary, { ...controlPath(board), page: 1, proofPage: 1, openPage: 1 });
  const prefix = [controlRules, ledgerRules, board.kind, boundary.demo ? "synthetic" : "private", scope.version, scope.from, scope.to, scope.channel,
    board.kind === "bridge" || board.kind === "pulse" ? first?.from : undefined, board.kind === "bridge" || board.kind === "pulse" ? first?.to : undefined,
    board.kind === "pulse" ? through : undefined, board.kind === "pulse" ? board.age : undefined].map(csvCell).join(",");
  const rows = [`rule,ledger_rule,report,source_mode,version,from,to,channel,prior_from,prior_to,through,age,${cols.join(",")},path`];
  function write(r: Row) {
    rows.push(`${prefix},${cols.map((k) => {
      const n = r[k];
      return typeof n === "string" && k.endsWith("_try") && /^-?\d+\.\d{2}$/.test(n) ? n : n === "" ? "" : csvCell(n);
    }).join(",")},${csvCell(path)}`);
  }
  function evidence(record: AnalysisSource, extra: Row = {}) {
    const { row: { event: e, origin, version }, sale, impact } = record;
    write({ section: "evidence", record_channel: e.channel, sku: sale?.sku, label: sale?.product, batch_id: "batchId" in e ? e.batchId : undefined,
      event_id: e.id, cash_source: e.kind === "charge" ? e.cash : undefined, source_kind: "sourceKind" in e ? e.sourceKind : undefined,
      source_id: "sourceId" in e ? e.sourceId : undefined, reverses: "reverses" in e ? e.reverses : undefined,
      sale_id: sale?.id, order_id: sale?.orderId, sale_date: sale?.date, sale_file: sale?.origin.file, sale_record_no: sale?.origin.row, sale_version: sale?.version,
      kind: e.kind, date: e.date, file: origin.file, record_no: origin.row, record_version: version,
      gross_try: moneyCell(e.kind === "sale" ? e.gross : null), discount_try: moneyCell(e.kind === "sale" ? e.discount : null), amount_try: moneyCell(faceAmount(e)), impact_try: moneyCell(impact), units: e.kind === "sale" ? e.units : undefined, ...extra });
  }
  if (data.kind === "expenses") {
    const { board: b, filtered } = data;
    for (const x of [ { key: "profit", ...b.profit }, { key: "cash_only", ...b.cashOnly } ]) write({ section: "scope", key: x.key, count: x.count,
      amount_try: moneyCell(x.count ? x.net : null), linked_try: moneyCell(x.count ? x.linked : null), unassigned_try: moneyCell(x.count ? x.unassigned : null), positive_try: moneyCell(x.count ? x.booked : null), credit_try: moneyCell(x.count ? x.credits : null) });
    for (const g of b.groups) write({ section: "category", key: g.category, state: g.affects ? "profit" : "cash_only", count: g.count,
      amount_try: moneyCell(g.count ? g.net : null), linked_try: moneyCell(g.count ? g.linked : null), unassigned_try: moneyCell(g.count ? g.unassigned : null), positive_try: moneyCell(g.count ? g.booked : null), credit_try: moneyCell(g.count ? g.credits : null) });
    for (const line of filtered) evidence(line, { section: "charges", key: line.row.event.category, state: line.affects ? (line.sale ? "linked" : "unassigned") : "cash_only" });
  } else if (data.kind === "close") {
    const { board: b, filtered, proof, open, lines } = data;
    write({ section: "scope", key: "recorded_result", amount_try: moneyCell(b.profit.result), missing: b.profit.missingCostLines, ready: b.profit.costedLines });
    write({ section: "scope", key: "bank_in_period", amount_try: moneyCell(b.bankInPeriod) });
    for (const c of b.checks) write({ section: "checks", key: c.key, state: c.state, count: c.count, amount_try: moneyCell(c.amount) });
    for (const c of b.coverage) write({ section: "sales_days", record_channel: c.channel, count: c.observed, days: c.possible });
    for (const c of open) evidence(c, { section: "open_allocation", expected_try: moneyCell(c.capacity), assigned_try: moneyCell(c.assigned), delta_try: moneyCell(c.remaining) });
    for (const r of filtered) write({ section: "batches", batch_id: r.id, record_channel: r.channel, state: r.status, date: r.lastDate, count: r.unresolvedLines,
      expected_try: moneyCell(r.expected), statement_try: moneyCell(r.posted), bank_try: moneyCell(r.bank), delta_try: moneyCell(r.platformDelta), bank_delta_try: moneyCell(r.bankDelta) });
    for (const r of lines) write({ section: "selected_batch_lines", key: r.key, state: r.issues.join("|"), batch_id: b.selected?.id, record_channel: b.selected?.channel,
      kind: r.sourceKind, event_id: r.sourceId, expected_try: moneyCell(r.expected), statement_try: moneyCell(r.posted), delta_try: moneyCell(r.delta) });
    for (const r of proof) evidence(r, { state: r.role, batch_id: b.selected?.id });
  } else if (data.kind === "pulse") {
    const { board: b, filtered, proof } = data;
    for (const [cohort, r] of [["prior", b.before], ["recent", b.after]] as const) write({ section: "scope", cohort, count: r.lines, ready: r.states.ready, missing: r.states.missing, pending: r.states.pending, late: r.states.late, outside: r.outside });
    for (const r of filtered) for (const [cohort, x] of [["prior", r.before], ["recent", r.after]] as const) write({ section: "skus", cohort, sku: r.focus.sku, record_channel: r.focus.channel,
      label: r.product, state: r.state, count: x.lines, units: x.units, ready: x.states.ready, missing: x.states.missing, pending: x.states.pending, late: x.states.late, outside: x.outside,
      amount_try: moneyCell(x.observed), unit_try: moneyCell(x.unitSales), unit_cost_try: moneyCell(x.unitCost), spread_try: moneyCell(x.spread), delta_try: moneyCell(r.delta) });
    for (const r of proof) evidence(r, { state: r.state, cohort: r.cohort, deadline: r.deadline });
  } else {
    const { board: b, filtered, proof } = data;
    write({ section: "scope", key: "sales", state: b.issue, before_try: moneyCell(b.before.amount), after_try: moneyCell(b.after.amount), delta_try: moneyCell(b.delta), count: b.matched });
    for (const [cohort, c] of [["prior", b.before], ["recent", b.after]] as const) write({ section: "coverage", cohort, days: c.days, units: c.units, count: c.lines, amount_try: moneyCell(c.amount) });
    for (const e of b.effects) write({ section: "effects", key: e.key, delta_try: moneyCell(e.amount) });
    for (const r of filtered) {
      write({ section: "skus", state: r.state, record_channel: r.focus.channel, sku: r.focus.sku, label: r.product, before_try: moneyCell(r.before.lines ? r.before.basis : null),
        after_try: moneyCell(r.after.lines ? r.after.basis : null), delta_try: moneyCell(r.delta) });
      for (const [key, cents] of [["units_and_mix", r.mixUnits], ["price", r.priceEffect]] as const) if (cents !== null) write({ section: "sku_effect", key, record_channel: r.focus.channel, sku: r.focus.sku, delta_try: moneyCell(cents) });
    }
    for (const r of proof) evidence(r, { cohort: r.cohort });
  }
  return { format: "csv", filename: controlFile(board.kind, ctx, boundary), csv: `\uFEFF${rows.join("\r\n")}\r\n` };
}
