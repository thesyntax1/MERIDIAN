import { spreadsheetText as cell } from "../csv";
import { chargeCategories, expectedCash, isSource, ledgerRules, type StoredRow } from "./model";
import type { LedgerScope } from "./contracts";
import type { ProfitTotals, calculateProfit } from "./profit";
import type { Batch, BatchSummary, OpenCash } from "./reconcile";
import type { batchEvidence } from "./evidence";

export function tryText(cents: number | null): string {
  if (cents === null) return "";
  const absolute = Math.abs(cents);
  return `${cents < 0 ? "-" : ""}${Math.floor(absolute / 100)}.${String(absolute % 100).padStart(2, "0")}`;
}

const meta = ["rules", "version", "date_from", "as_of"];
const prefix = (scope: LedgerScope) => [ledgerRules, String(scope.version), scope.from, scope.to];
function csv(header: string[], rows: string[][]) {
  return `\uFEFF${[header, ...rows].map((r) => r.join(",")).join("\r\n")}\r\n`;
}

export function batchCsv(scope: LedgerScope, batches: BatchSummary[]) {
  return csv([...meta, "channel", "batch_id", "first_record_on", "last_record_on", "status", "expected_try", "statement_try", "bank_try", "statement_minus_expected_try", "bank_minus_statement_try", "source_issues", "allocations", "statement_rows", "bank_rows"],
    batches.map((batch) => [...prefix(scope), cell(batch.channel), cell(batch.id), batch.firstDate, batch.lastDate, batch.status,
      ...[batch.expected, batch.posted, batch.bank, batch.platformDelta, batch.bankDelta].map(tryText),
      ...[batch.unresolvedLines, batch.allocationCount, batch.statementCount, batch.transferCount].map(String)]));
}

export function profitCsv(scope: LedgerScope, profit: ReturnType<typeof calculateProfit>) {
  const values = (t: ProfitTotals, overhead: number | null) => [String(t.orders), String(t.soldUnits), String(t.returnedUnits), String(t.eventCount),
    ...[t.gross, t.discounts, t.refunds, t.netSales, ...chargeCategories.filter((k) => k !== "reserve" && k !== "withholding").map((k) => t.charges[k]), t.expenses, t.result, overhead].map(tryText),
    t.margin === null ? "" : t.margin.toFixed(4), String(t.costedLines), String(t.missingCostLines)];
  return csv([...meta, "level", "channel", "sku", "product", "orders", "sold_units", "returned_units", "events", "gross_try", "discount_try", "refund_try", "net_sales_try", "cogs_try", "commission_try", "shipping_try", "advertising_try", "tax_try", "operating_try", "expenses_try", "known_result_try", "included_unattributed_cost_try", "margin_pct", "costed_lines", "missing_cost_lines"], [
    [...prefix(scope), "total", cell(scope.channel), "", "", ...values(profit.totals, profit.channels.reduce((sum, p) => sum + p.overhead, 0))],
    ...profit.channels.map((p) => [...prefix(scope), "channel", cell(p.channel), "", "", ...values(p, p.overhead)]),
    ...profit.skus.map((p) => [...prefix(scope), "sku", cell(p.channel), cell(p.sku), cell(p.product), ...values(p, null)]),
  ]);
}

export function openCsv(scope: LedgerScope, open: OpenCash<StoredRow>[]) {
  return csv([...meta, "channel", "kind", "event_id", "date", "capacity_try", "allocated_try", "remaining_try", "first_version", "file", "record"],
    open.map(({ row, capacity, assigned, remaining }) => [...prefix(scope), cell(row.event.channel), row.event.kind, cell(row.event.id), row.event.date,
      ...[capacity, assigned, remaining].map(tryText), String(row.version), cell(row.origin.file), String(row.origin.row)]));
}

export function evidenceCsv(scope: LedgerScope, batch: Batch<StoredRow>, evidence: ReturnType<typeof batchEvidence<StoredRow>>) {
  const { summary, lines } = batch;
  const base = [...prefix(scope), cell(summary.channel), cell(summary.id)];
  return csv([...meta, "channel", "batch_id", "level", "kind", "event_id", "date", "expected_try", "statement_try", "bank_try", "statement_delta_try", "bank_delta_try", "state_or_issues", "record_amount_try", "first_version", "file", "record", "normalized_event_kurus"], [
    [...base, "batch", "", "", summary.lastDate, ...[summary.expected, summary.posted, summary.bank, summary.platformDelta, summary.bankDelta].map(tryText), summary.status, "", "", "", "", ""],
    ...lines.map((line) => [...base, "source_comparison", line.sourceKind ?? "", line.sourceId ? cell(line.sourceId) : "", "", tryText(line.expected), tryText(line.posted), "", tryText(line.delta), "", cell(line.issues.join("|")), "", "", "", "", ""]),
    ...evidence.map(({ role, row: { event, origin, version } }) => [...base, role === "batch" ? "batch_record" : "source_record", event.kind, cell(event.id), event.date,
      "", "", "", "", "", "", tryText(isSource(event) ? (event.kind === "charge" && event.cash === "external" ? event.amount : expectedCash(event)) : event.amount),
      String(version), cell(origin.file), String(origin.row), cell(JSON.stringify(event))]),
  ]);
}
