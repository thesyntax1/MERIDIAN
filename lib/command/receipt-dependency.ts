import { cashRules, type BalanceDay, type BalanceTrack, type CashFlow, type CashReport, type PayoutBasis, type ScheduleLine } from "../cash/model";
import { cashPosition, closeCashDays } from "../cash/position";
import { spreadsheetText as cell } from "../csv";
import { tryText } from "../ledger/export";
import { compareText } from "../ledger/model";
import { CommandError } from "./model";

export const receiptDependencyRules = "CASH-RECEIPT-DEPENDENCY-TRY-1";
export const receiptTracks = ["base", "stress"] as const;
export type ReceiptTrack = typeof receiptTracks[number];
type ExpectedLine = Extract<ScheduleLine, { kind: "payout" | "receipt" }> & { confidence: "expected" };
export type ReceiptCandidate = { line: ExpectedLine; base: CashFlow; stress: CashFlow; evidence: PayoutBasis | null };
export type ReceiptNeed =
  | { status: "not_needed"; amount: 0; day: null }
  | { status: "within_plan"; amount: number; day: string }
  | { status: "opening_below" | "before_receipt" | "not_counted" | "above_plan"; amount: null; day: string };

/** Test only already included expected receipts that are still upcoming in the plan's base track. */
export function receiptCandidates(report: CashReport, today: string): ReceiptCandidate[] {
  if (report.rules !== cashRules || today < report.settings.asOf || today > report.through) return [];
  return report.rows.flatMap(({ line, state, base, stress, evidence }): ReceiptCandidate[] =>
    (line.kind === "payout" || line.kind === "receipt") && line.confidence === "expected" && state === "included" &&
    base?.inHorizon && base.amount > 0 && stress && line.due >= today ? [{ line: { ...line, confidence: "expected" }, base, stress, evidence }] : []);
}

const credited = (flow: CashFlow) => flow.inHorizon ? flow.amount : 0;
const balanceAt = (d: BalanceDay, track: ReceiptTrack) => track === "base" ? d.baseBalance : d.stressBalance;
export function receiptBufferStatus(buffer: number, original: number, without: number) {
  if (without >= buffer) return "meets_buffer";
  if (original >= buffer) return "new_breach";
  return without < original ? "wider_gap" : "unchanged_breach";
}
function omit(report: CashReport, r: ReceiptCandidate) {
  // Subtract only the credit actually counted in each track, on the existing projected dates.
  // Eligibility, other installments, committed receipts and all payments stay exactly as in the reviewed report.
  return closeCashDays(report.settings.opening, report.calendar.map((day) => ({ ...day,
    baseExpected: day.baseExpected - (day.date === r.base.date ? credited(r.base) : 0),
    stressExpected: day.stressExpected - (day.date === r.stress.date ? credited(r.stress) : 0),
  })));
}
function needed(without: BalanceTrack, flow: CashFlow, rate: number, asOf: string): ReceiptNeed {
  const first = without.firstBelow;
  if (first === null) return { status: "not_needed", amount: 0, day: null };
  if (first === asOf) return { status: "opening_below", amount: null, day: asOf };
  if (!credited(flow) || !rate) return { status: "not_counted", amount: null, day: first };
  if (first < flow.date) return { status: "before_receipt", amount: null, day: first };
  if (without.gap > credited(flow)) return { status: "above_plan", amount: null, day: without.minDay };
  // Each subsequent close gets a single credit: floor(x * rate / 100). One less kuruş than this minimum fails.
  return { status: "within_plan", amount: Math.ceil(without.gap * 100 / rate), day: without.minDay };
}
function project(report: CashReport, candidate: ReceiptCandidate) {
  const calendar = omit(report, candidate), settings = report.settings;
  const track = (name: ReceiptTrack) => {
    const original = report.tracks[name], without = cashPosition(settings, calendar, name), flow = candidate[name];
    const firstAffected = calendar.find((day, i) => balanceAt(day, name) < settings.floor && balanceAt(day, name) < balanceAt(report.calendar[i], name))?.date ?? null;
    return { original, without, firstAffected, flow, removed: credited(flow), need: needed(without, flow, name === "base" ? 100 : settings.rate, settings.asOf),
      addedGap: without.gap - original.gap, addedDays: without.daysBelow - original.daysBelow };
  };
  const tracks = { base: track("base"), stress: track("stress") };
  const minimum = tracks.base.need.amount === null || tracks.stress.need.amount === null ? null : Math.max(tracks.base.need.amount, tracks.stress.need.amount);
  return { candidate, calendar, tracks, minimum };
}
export type ReceiptTrial = ReturnType<typeof project>;

/** Each row is an independent one-receipt trial, not a combined stress scenario. */
export function rankReceiptDependencies(report: CashReport, candidates: readonly ReceiptCandidate[]) {
  return candidates.map((r) => {
    const { tracks } = project(report, r);
    const { base, stress } = tracks;
    const impactTrack: ReceiptTrack | "both" = base.addedGap === stress.addedGap ? "both" : base.addedGap > stress.addedGap ? "base" : "stress";
    return { line: r.line, addedGap: Math.max(base.addedGap, stress.addedGap), addedDays: Math.max(base.addedDays, stress.addedDays), impactTrack };
  }).sort((a, b) => b.addedGap - a.addedGap || b.addedDays - a.addedDays || compareText(a.line.due, b.line.due) || compareText(a.line.id, b.line.id));
}

export function compareReceiptDependency(report: CashReport, today: string, id: string): ReceiptTrial {
  const candidate = receiptCandidates(report, today).find(({ line }) => line.id === id);
  if (!candidate) throw new CommandError("Choose an upcoming expected receipt already included in this forecast.");
  return project(report, candidate);
}

export function receiptDependencyCsv(report: CashReport, trial: ReceiptTrial, mode: "synthetic" | "private" | "private-preview", planId?: string) {
  const r = trial.candidate, { line } = r, { settings: s } = report;
  const header = ["source_mode", "trial_rules", "cash_rules", "ledger_version", "saved_plan", "as_of", "through", "opening_try", "buffer_try", "stress_delay_days", "stress_receipt_pct",
    "receipt_id", "receipt_type", "receipt_label", "channel", "payout_reference", "scheduled_day", "scheduled_try", "section", "track", "date", "metric", "unit", "original_plan", "without_receipt", "without_minus_original", "status", "minimum_required_try"];
  const prefix = [mode, receiptDependencyRules, report.rules, report.ledger.version, planId ? cell(planId) : "", s.asOf, report.through, tryText(s.opening), tryText(s.floor), s.delay, s.rate,
    cell(line.id), line.kind, cell(line.label), line.kind === "payout" ? cell(line.channel) : "", line.kind === "payout" ? cell(line.batch) : "", line.due, tryText(line.amount)];
  const money = (name: string, date: string, before: number, after: number, status = "") => [date, name, "TRY", tryText(before), tryText(after), tryText(after - before), status, ""];
  const rows = [
    ["summary", "both", "", "minimum_scheduled_receipt", "TRY", "", "", "", trial.minimum === null ? "not_within_plan" : trial.minimum ? "within_plan" : "not_needed", tryText(trial.minimum)],
    ...receiptTracks.flatMap((t) => {
      const { original, without, firstAffected, flow, removed, need } = trial.tracks[t];
      return [
        ["summary", t, ...money("counted_receipt", flow.date, removed, 0, !flow.inHorizon ? "outside_window" : removed ? "included" : "rounded_or_haircut_to_zero")],
        ["summary", t, ...money("minimum_cash", "", original.minimum, without.minimum)],
        ["summary", t, "", "minimum_cash_day", "date", original.minDay, without.minDay, "", "", ""],
        ["summary", t, "", "first_below", "date", original.firstBelow ?? "", without.firstBelow ?? "", "", "", ""],
        ["summary", t, firstAffected ?? "", "first_buffer_impact", "date", "", "", "", firstAffected ? "affected" : "unchanged", ""],
        ["summary", t, "", "forecast_days_below_buffer", "days", original.daysBelow, without.daysBelow, without.daysBelow - original.daysBelow, "", ""],
        ["summary", t, ...money("maximum_buffer_gap", "", original.gap, without.gap)],
        ["summary", t, ...money("ending_close", report.through, original.closing, without.closing)],
        ["summary", t, need.day ?? "", "minimum_scheduled_receipt", "TRY", "", "", "", need.status, tryText(need.amount)],
        ["day", t, ...money("close", s.asOf, s.opening, s.opening, "opening")],
        ...trial.calendar.map((day, i) => {
          const before = balanceAt(report.calendar[i], t), after = balanceAt(day, t);
          return ["day", t, ...money("close", day.date, before, after, receiptBufferStatus(s.floor, before, after))];
        }),
      ];
    }),
  ];
  return `\uFEFF${[header, ...rows.map((row) => [...prefix, ...row])].map((row) => row.join(",")).join("\r\n")}\r\n`;
}
