import { spreadsheetText as cell } from "../csv";
import { tryText } from "../ledger/export";
import type { CashReport, SavedCalendar } from "./model";

export const cashExports = ["daily", "evidence"] as const;
export type CashExport = (typeof cashExports)[number];
const exportCsv = (head: string[], rows: (string | number)[][]) => `\uFEFF${[head, ...rows].map((r) => r.join(",")).join("\r\n")}\r\n`;

export function cashCsv(report: CashReport, mode: CashExport, saved?: SavedCalendar) {
  const s = report.settings;
  const head = ["rules", "calendar_id", "sha256", "as_of", "through", "ledger_version", "stock_plan_id", "opening_try", "floor_try", "stress_delay_days", "stress_expected_pct"];
  const start = [report.rules, saved ? cell(saved.receipt.id) : "", saved?.digest ?? "", s.asOf, report.through, report.ledger.version, report.purchase ? cell(report.purchase.id) : "", tryText(s.opening), tryText(s.floor), s.delay, s.rate];
  if (mode === "daily") return exportCsv([...head, "date", "committed_in_try", "base_expected_in_try", "stress_expected_in_try", "out_try", "base_eod_try", "stress_eod_try", "base_below_floor", "stress_below_floor"], report.calendar.map((d) => [
    ...start, d.date, tryText(d.committed), tryText(d.baseExpected), tryText(d.stressExpected), tryText(d.out), tryText(d.baseBalance), tryText(d.stressBalance), Number(d.baseBalance < s.floor), Number(d.stressBalance < s.floor),
  ]));
  return exportCsv([...head, "input_file", "input_record", "id", "label", "kind", "confidence", "requested_date", "requested_try", "decision", "channel", "batch_id", "ledger_from", "statement_try", "bank_try", "eligible_try", "base_date", "base_signed_try", "stress_date", "stress_signed_try", "stress_in_horizon"], report.rows.map(({ line, evidence, base, stress, state }) => [
    ...start, line.record && report.file ? cell(report.file.name) : "", line.record ?? "", cell(line.id), cell(line.label), line.kind, line.confidence, line.due, tryText(line.amount), state,
    line.kind === "payout" ? cell(line.channel) : "", line.kind === "payout" ? cell(line.batch) : "", evidence?.from ?? "", tryText(evidence?.posted ?? null), tryText(evidence?.bank ?? null), tryText(evidence?.eligible ?? null),
    base?.date ?? "", tryText(base?.amount ?? null), stress?.date ?? "", tryText(stress?.amount ?? null), stress ? Number(stress.inHorizon) : "",
  ]));
}
