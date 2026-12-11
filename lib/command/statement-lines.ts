import { spreadsheetText as cell } from "../csv";
import { tryText } from "../ledger/export";
import { ledgerRules } from "../ledger/model";
import type { RecoveryCase, ReviewLine, ReviewLocation, ReviewScope, StatementBridge, StatementLineFilter } from "./model";

export const statementBridgeRules = "MERIDIAN-STATEMENT-BRIDGE-1";
export const statementResidualNote = "If one side is missing, the contribution only explains the batch total difference. It does not verify a line discrepancy.";
export const statementLineNames: Record<StatementLineFilter, string> = {
  all: "All lines", lower: "Lower on statement", higher: "Higher on statement", unpaired: "Unpaired or incomplete", issues: "Unresolved lines",
};

export function reviewParams(pick: ReviewLocation): URLSearchParams;
export function reviewParams(pick: ReviewScope, format: "brief" | "csv"): URLSearchParams;
export function reviewParams(pick: ReviewScope | ReviewLocation, format?: "brief" | "csv") {
  const params = new URLSearchParams({ review: pick.key, version: String(pick.version), to: pick.to });
  if (format) params.set("format", format);
  else if ("linePage" in pick) {
    params.set("linePage", String(pick.linePage));
    params.set("proofPage", String(pick.proofPage));
    if (pick.lineFilter && pick.lineFilter !== "all") params.set("lineFilter", pick.lineFilter);
  }
  return params;
}

export function matchesStatementLine(line: ReviewLine, filter: StatementLineFilter) {
  switch (filter) {
    case "lower": return line.delta !== null && line.delta < 0;
    case "higher": return line.delta !== null && line.delta > 0;
    case "unpaired": return !line.paired;
    case "issues": return line.issues.length > 0;
    case "all": return true;
  }
}

/** Split the signed statement-stage line contributions, without using bank amounts or filling missing stages. */
export function statementBridge(item: RecoveryCase, lines: readonly ReviewLine[]): StatementBridge {
  const counts: StatementBridge["counts"] = { all: lines.length, lower: 0, higher: 0, unpaired: 0, issues: 0 };
  let lower = 0, higher = 0;
  for (const line of lines) {
    if (line.delta !== null && line.delta < 0) { lower += line.delta; counts.lower++; }
    if (line.delta !== null && line.delta > 0) { higher += line.delta; counts.higher++; }
    if (!line.paired) counts.unpaired++;
    if (line.issues.length) counts.issues++;
  }
  const net = item.platformDelta;
  return net === null ? { net, lower: null, higher: null, offset: null, counts }
    : { net, lower, higher, offset: Math.min(-lower, higher) || 0, counts };
}
export const statementLineNote = (row: ReviewLine) => row.issues.join("; ") || (row.paired ? "Linked amounts agree" : "No two-sided comparison");

/** Export every normalized source comparison, not just the visible page or line filter. */
export function statementCsv(item: RecoveryCase, lines: readonly ReviewLine[], mode: "synthetic" | "private") {
  const bridge = statementBridge(item, lines), text = (value?: string | null) => value ? cell(value) : "";
  const meta = [mode, statementBridgeRules, ledgerRules, cell(item.channel), cell(item.id), item.version, item.to];
  const header = ["source_mode", "statement_rules", "ledger_rules", "channel", "batch_id", "ledger_version", "through", "section", "metric", "unit", "value",
    "source_kind", "source_reference", "source_label", "order_reference", "pairing", "source_group", "expected_try", "posted_try", "line_difference_try", "issues"];
  const summary = (metric: string, unit: "TRY" | "count", value: string | number) => [...meta, "summary", metric, unit, value, "", "", "", "", "", "", "", "", "", ""];
  const rows = [summary("expected_allocation", "TRY", tryText(item.expected)), summary("platform_statement", "TRY", tryText(item.posted)),
    summary("statement_minus_expected", "TRY", tryText(bridge.net)), summary("lower_line_total", "TRY", tryText(bridge.lower)),
    summary("higher_line_total", "TRY", tryText(bridge.higher)), summary("offsetting_amount", "TRY", tryText(bridge.offset)),
    ...Object.entries(bridge.counts).map(([key, value]) => summary(`${key}_lines`, "count", value)),
    ...lines.map((r) => [...meta, "line", "", "", "", text(r.sourceKind), text(r.sourceId), cell(r.reference), text(r.order), r.paired ? "paired" : "unpaired", cell(r.group),
      tryText(r.expected), tryText(r.posted), tryText(r.delta), text(r.issues.join("; "))]),
  ];
  return `\uFEFF${[header, ...rows].map((r) => r.join(",")).join("\r\n")}\r\n`;
}
