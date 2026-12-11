import { cashRules, type BalanceTrack, type CashDecision, type CashFlow, type CashReport, type PayoutBasis, type SavedCalendar } from "../cash/model";
import { spreadsheetText as cell } from "../csv";
import { tryText } from "../ledger/export";
import { compareText } from "../ledger/model";
import { CommandError } from "./model";
import type { RunwayTransport } from "./runway";

export const runwayComparisonRules = "CASH-RUNWAY-COMPARE-TRY-1";
export const comparisonTracks = ["base", "stress"] as const;
export type ComparisonTrack = typeof comparisonTracks[number];
export type ComparisonMismatch = "window" | "ledger" | "rules";
type Unit = "TRY" | "days" | "count" | "date" | "%" | "text";
type Value = number | string | null;
export type ComparisonValue = { key: string; label: string; unit: Unit; baseline: Value; alternative: Value };
export type ComparedLine = { row: CashDecision; file: string | null };
export type ScheduleChange = {
  id: string; type: "added" | "removed" | "changed"; differences: ("schedule" | "label" | "treatment" | "payout_evidence")[];
  baseline: ComparedLine | null; alternative: ComparedLine | null;
};
export const bridgeTerms = {
  opening: "Opening cash",
  committed: "Committed receipts",
  expected: "Expected receipts in this track",
  payments: "Payments deducted",
  close: "Projected close",
} as const;
export const bridgeKeys = Object.keys(bridgeTerms) as (keyof typeof bridgeTerms)[];
export type BridgePoint = Record<keyof typeof bridgeTerms, number>;
type BridgeDay = { date: string; baseline: BridgePoint; alternative: BridgePoint };

const flow = (item: CashFlow | null) => item && [item.date, item.amount, item.inHorizon];
const evidence = (basis: PayoutBasis | null) => basis && [basis.channel, basis.batch, basis.from, basis.status, basis.posted, basis.bank, basis.eligible];
const schedule = ({ line }: CashDecision) => [line.kind, line.due, line.amount, line.confidence, ...(line.kind === "payout" ? [line.channel, line.batch] : [])];
const treatment = (row: CashDecision) => [row.state, flow(row.base), flow(row.stress)];
const differs = (a: unknown, b: unknown) => JSON.stringify(a) !== JSON.stringify(b);
function changeRows(baseline: CashReport, alternative: CashReport) {
  const rowsById = (report: CashReport) => new Map(report.rows.map((row) => [row.line.id, { row, file: row.line.record !== null ? report.file?.name ?? null : null }]));
  const a = rowsById(baseline), b = rowsById(alternative);
  const rows = [...new Set([...a.keys(), ...b.keys()])].flatMap((id): ScheduleChange[] => {
    const x = a.get(id), y = b.get(id);
    if (!x || !y) return [{ id, type: x ? "removed" : "added", differences: [], baseline: x ?? null, alternative: y ?? null }];
    const differences: ScheduleChange["differences"] = [];
    if (differs(schedule(x.row), schedule(y.row))) differences.push("schedule");
    if (x.row.line.label !== y.row.line.label) differences.push("label");
    if (differs(treatment(x.row), treatment(y.row))) differences.push("treatment");
    if (differs(evidence(x.row.evidence), evidence(y.row.evidence))) differences.push("payout_evidence");
    return differences.length ? [{ id, type: "changed", differences, baseline: x, alternative: y }] : [];
  });
  return rows.sort((x, y) => compareText(x.id, y.id));
}

function cashPath(report: CashReport, track: ComparisonTrack) {
  const opening = report.settings.opening;
  const path: BridgePoint[] = [{ opening, committed: 0, expected: 0, payments: 0, close: opening }];
  let committed = 0, expected = 0, payments = 0;
  for (const day of report.calendar) {
    committed += day.committed;
    expected += track === "base" ? day.baseExpected : day.stressExpected;
    payments -= day.out;
    const close = track === "base" ? day.baseBalance : day.stressBalance;
    if (opening + committed + expected + payments !== close) throw new CommandError("The saved daily flows don't reconcile to their closing balances.", 409);
    path.push({ opening, committed, expected, payments, close });
  }
  return path;
}
function bridge(baseline: CashReport, alternative: CashReport, track: ComparisonTrack): BridgeDay[] {
  const a = cashPath(baseline, track), b = cashPath(alternative, track);
  return [baseline.settings.asOf, ...baseline.calendar.map((d) => d.date)].map((date, i) => ({ date, baseline: a[i], alternative: b[i] }));
}

/** Compare only the frozen reports. Do not re-evaluate either plan against today's ledger. */
export function compareSavedRunways(baseline: SavedCalendar, alternative: SavedCalendar) {
  if (baseline.receipt.id === alternative.receipt.id) throw new CommandError("Choose two different saved plans.");
  const a = baseline.report, b = alternative.report;
  const mismatches: ComparisonMismatch[] = [];
  if (a.settings.asOf !== b.settings.asOf || a.through !== b.through || a.calendar.length !== b.calendar.length || a.calendar.some((d, i) => d.date !== b.calendar[i].date)) mismatches.push("window");
  if (a.ledger.version !== b.ledger.version) mismatches.push("ledger");
  if (a.rules !== cashRules || b.rules !== cashRules) mismatches.push("rules");
  const rows = changeRows(a, b), counts = { added: 0, removed: 0, changed: 0 };
  for (const { type } of rows) counts[type]++;
  return { rules: runwayComparisonRules, baseline, alternative, mismatches, rows, counts,
    bridge: mismatches.length ? null : { base: bridge(a, b, "base"), stress: bridge(a, b, "stress") } };
}
export type RunwayComparison = ReturnType<typeof compareSavedRunways>;

/** Both explicit references use the existing tenant-scoped, read-only transport. */
export async function loadRunwayComparison(read: RunwayTransport["read"], baseline: string, alternative: string, signal: AbortSignal) {
  if (!baseline || !alternative || baseline === alternative) throw new CommandError("Choose two different saved plans.");
  signal.throwIfAborted();
  const [a, b] = await Promise.all([read(baseline, signal), read(alternative, signal)]);
  signal.throwIfAborted();
  if (!a.selected || !b.selected || a.selected.receipt.id !== baseline || b.selected.receipt.id !== alternative) throw new CommandError("The selected saved plans couldn't be loaded. Refresh the list and try again.", 404);
  return compareSavedRunways(a.selected, b.selected);
}

function value(key: string, label: string, unit: Unit, baseline: Value, alternative: Value): ComparisonValue {
  return { key, label, unit, baseline, alternative };
}
export function runwayComparisonBasis({ baseline, alternative }: RunwayComparison) {
  const a = baseline.report, b = alternative.report, x = a.settings, y = b.settings;
  return [
    value("opening_date", "Opening date", "date", x.asOf, y.asOf), value("through", "Through date", "date", a.through, b.through),
    value("horizon", "Forecast length", "days", x.horizon, y.horizon),
    value("ledger_version", "Ledger version", "count", a.ledger.version, b.ledger.version), value("cash_rules", "Cash rules", "text", a.rules, b.rules),
    value("opening", "Opening balance", "TRY", x.opening, y.opening), value("floor", "Minimum buffer", "TRY", x.floor, y.floor),
    value("delay", "Stress delay", "days", x.delay, y.delay), value("rate", "Expected receipts counted in stress", "%", x.rate, y.rate),
    value("stock_plan", "Linked stock plan", "text", a.purchase?.id ?? null, b.purchase?.id ?? null),
    value("stock_cost", "Linked stock payment", "TRY", a.purchase?.cost ?? null, b.purchase?.cost ?? null),
    value("stock_due", "Linked stock payment date", "date", a.purchase?.due ?? null, b.purchase?.due ?? null),
    value("stock_date", "Linked stock cutoff", "date", a.purchase?.stockDate ?? null, b.purchase?.stockDate ?? null),
    value("latest_bank", "Last recorded bank date at cutoff", "date", a.ledger.latestBank, b.ledger.latestBank),
    value("later_bank_rows", "Bank records dated after opening", "count", a.ledger.futureBankRows, b.ledger.futureBankRows),
    value("blocked", "Blocked schedule entries", "count", a.totals.blocked, b.totals.blocked),
    value("outside", "Entries outside the window", "count", a.totals.outside, b.totals.outside),
    value("unscheduled", "Unscheduled payout ceiling (not in cash)", "TRY", a.exposure.unscheduled, b.exposure.unscheduled),
  ];
}
const outcomeFields: { key: keyof BalanceTrack; label: string; unit: Unit }[] = [
  { key: "minimum", label: "Lowest cash balance", unit: "TRY" }, { key: "minDay", label: "Date of lowest balance", unit: "date" },
  { key: "firstBelow", label: "First below buffer", unit: "date" }, { key: "daysBelow", label: "Forecast days below own buffer", unit: "count" },
  { key: "gap", label: "Maximum buffer gap", unit: "TRY" }, { key: "closing", label: "Ending cash balance", unit: "TRY" },
  { key: "expectedIn", label: "Modeled expected receipts", unit: "TRY" },
];
export function runwayComparisonOutcomes({ baseline, alternative }: RunwayComparison, track: ComparisonTrack) {
  return outcomeFields.map(({ key, label, unit }) => value(key, label, unit, baseline.report.tracks[track][key], alternative.report.tracks[track][key]));
}

export function runwayOutcomeDelta(report: RunwayComparison, key: string) {
  if (!report.bridge) return false;
  return (key !== "daysBelow" && key !== "gap") || report.baseline.report.settings.floor === report.alternative.report.settings.floor;
}

export function runwayComparisonCsv(report: RunwayComparison, mode: "synthetic" | "private") {
  const { baseline, alternative, rules, mismatches, rows, bridge: dated } = report;
  const head = ["source_mode", "comparison_rules", "baseline_plan_id", "alternative_plan_id", "section", "track", "reference", "field", "unit", "baseline", "alternative", "alternative_minus_baseline", "note"];
  const scope = [mode, rules, cell(baseline.receipt.id), cell(alternative.receipt.id)];
  const csv = (v: Value, unit: Unit) => typeof v === "number" ? unit === "TRY" ? tryText(v) : v : v === null ? "" : cell(v);
  const line = (section: string, track: string, ref: string, field: ComparisonValue, delta = false, note = "") => [
    ...scope, section, track, ref ? cell(ref) : "", field.key, field.unit, csv(field.baseline, field.unit), csv(field.alternative, field.unit),
    delta && typeof field.baseline === "number" && typeof field.alternative === "number" ? csv(field.alternative - field.baseline, field.unit) : "", note,
  ];
  return `\uFEFF${[head,
    [...scope, "scope", "", "", "delta_basis", "text", "", "", "", mismatches.join("|") || "matching_window_ledger_rules"],
    line("scope", "", "", value("saved_at_utc", "Saved at", "text", baseline.receipt.createdAt, alternative.receipt.createdAt)),
    ...runwayComparisonBasis(report).map((field) => line("basis", "", "", field)),
    ...comparisonTracks.flatMap((track) => runwayComparisonOutcomes(report, track).map((field) => line("outcome", track, "", field, runwayOutcomeDelta(report, field.key),
      dated && (field.key === "daysBelow" || field.key === "gap") && !runwayOutcomeDelta(report, field.key) ? "different_buffers" : ""))),
    ...(dated ? comparisonTracks.flatMap((track) => dated[track].flatMap(({ date, baseline: a, alternative: b }) => bridgeKeys.map((key) =>
      line("bridge", track, date, value(key, bridgeTerms[key], "TRY", a[key], b[key]), true)))) : []),
    ...rows.map(({ id, type, differences, baseline: a, alternative: b }) => line("schedule", "", id,
      value(type, type, "text", a && JSON.stringify(a), b && JSON.stringify(b)), false, differences.join("|"))),
  ].map((r) => r.join(",")).join("\r\n")}\r\n`;
}
