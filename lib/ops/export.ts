import { spreadsheetText as cell } from "../csv";
import { tryText } from "../ledger/export";
import { opsRules, type CaseEvent } from "./model";

export function caseJournal(events: CaseEvent[]) {
  const purchases = events.some(({ finding: { source } }) => source.type === "purchaseOrder");
  const header = "rules,case_id,revision,at_utc,actor,from_status,status,source_digest,source_type,ledger_version,plan_id,source_channel,source_reference,from_date,to_date,metric_unit,metric_value,note,calendar_id" + (purchases ? ",purchase_order_id,purchase_revision" : "");
  const lines = [...events].sort((a, b) => a.revision - b.revision).map((e) => {
    const { source, metric } = e.finding;
    const anchor = source.type === "purchaseOrder" ? ["", "", "", cell(source.sku), "", source.date] : source.type === "cashCalendar" ? ["", "", "", "", source.asOf, source.date ?? ""] : source.type === "stockPlan" ? ["", source.id ? cell(source.id) : "", "", cell(source.sku), "", source.date]
      : [String(source.version), "", cell(source.channel), cell(source.type === "ledgerBatch" ? source.batch : source.sku), source.from, source.to];
    return [opsRules, cell(e.finding.key), e.revision, e.createdAt, cell(e.actor), e.from, e.status, e.fingerprint, source.type, ...anchor,
      metric?.unit === "money" ? "TRY" : metric?.unit ?? "", metric?.unit === "money" ? tryText(metric.value) : metric?.value ?? "", cell(e.note), source.type === "cashCalendar" ? cell(source.id) : "", ...(purchases ? (source.type === "purchaseOrder" ? [cell(source.id), source.revision] : ["", ""]) : [])].join(",");
  });
  return `\uFEFF${[header, ...lines].join("\r\n")}\r\n`;
}
