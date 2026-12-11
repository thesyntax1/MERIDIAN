import { freshCalendar } from "../cash/calendar";
import { scheduleHeader } from "../cash/input";
import { cashDelays, cashHorizons, cashRates, maxCashDate, type CashDecision, type CashFocus, type CashLineState, type CashPreview, type CashReport, type CashSettings, type CashView, type SavedCalendar, type ScheduleFile } from "../cash/model";
import { addDays, channels, type Channel } from "../commerce";
import { enDate } from "../customer";
import { compareText, identifierPattern, isLedgerDate, maxAmountCents, maxLedgerEvents } from "../ledger/model";
import { CommandError, type Signal } from "./model";

export const runwayOpeningDays = 3;
export const inlineScheduleLimit = 20;
export const runwayTemplate = `${scheduleHeader.join(",")}\n`;
export type RunwayStatus = "current" | "expired" | "old_opening" | "future_opening" | "new_ledger" | "later_bank" | "new_stock";
export type RunwaySummary = { status: RunwayStatus; firstBelow: string | null };
export type RunwayPick = { id: string; day: string | null; evidence: boolean };
export type RunwayView = Pick<CashView, "ledgerVersion" | "inventory" | "focus" | "history" | "selected"> & { today: string };
export type RunwayInput = { version: number; settings: CashSettings; file: ScheduleFile | null };
export type RunwaySaved = { calendar: SavedCalendar; duplicate: boolean };
export type RunwayTransport = {
  read: (id: string | null, signal: AbortSignal) => Promise<RunwayView>;
  preview: (input: RunwayInput, signal: AbortSignal) => Promise<CashPreview>;
  save: (input: RunwayInput, digest: string, signal: AbortSignal) => Promise<RunwaySaved>;
  track: (id: string | null, revision: number, signal: AbortSignal) => Promise<CashFocus>;
};

export function runwayStatus(report: CashReport, version: number, inventory: string | null, today: string): RunwayStatus {
  if (report.settings.asOf > today) return "future_opening";
  if (report.through < today) return "expired";
  if (report.ledger.version !== version) return "new_ledger";
  if (report.ledger.futureBankRows) return "later_bank";
  if (!freshCalendar(report, version, inventory)) return "new_stock";
  return report.settings.asOf < addDays(today, -runwayOpeningDays) ? "old_opening" : "current";
}
export const runwayLineStateText: Record<CashLineState, string> = {
  included: "Included", overdue_payment: "Overdue: placed on first forecast day", outside: "Outside the planning window",
  past_due: "Past-due receipt: date needs review", unknown_batch: "Payout reference isn't in this cut", missing_statement: "Platform statement missing",
  nonpositive_statement: "Statement has no positive ceiling", negative_bank: "Negative bank net: verify separately", fully_received: "No open amount supported", exceeds_balance: "Planned installments exceed the statement ceiling",
};
export const runwayKindText = { payout: "Expected platform payout", receipt: "Other receipt", payment: "Dated payment", purchase: "Stock-plan payment" };

export const runwayStatusText: Record<RunwayStatus, string> = {
  current: "Matches the current sources and opening-date window.", expired: "The planning window has ended. Start with a new closing balance and open schedule.",
  old_opening: "The opening balance is dated more than three days ago. Verify a newer closing balance.",
  future_opening: "The opening date has not occurred yet.", new_ledger: "New ledger records are available. Recheck which collections are still open.",
  later_bank: "Bank records exist after the opening date. Check a later closing balance to avoid counting cash twice.",
  new_stock: "The stock-plan basis changed. Recheck the planned payment.",
};
export function runwayRisk(report: CashReport) {
  const base = report.tracks.base.firstBelow, stress = report.tracks.stress.firstBelow;
  return base && (!stress || base <= stress) ? "base" : stress ? "stress" : null;
}
export function runwaySummary(saved: SavedCalendar | null, version: number, inventory: string | null, today: string): RunwaySummary | null {
  if (!saved) return null;
  const status = runwayStatus(saved.report, version, inventory, today), risk = runwayRisk(saved.report);
  return { status, firstBelow: status === "current" && risk ? saved.report.tracks[risk].firstBelow : null };
}
export function isExcludedRunwayPayout({ line, state }: CashDecision) {
  return line.kind === "payout" && state !== "included" && state !== "outside";
}
export function runwaySignals(saved: SavedCalendar | null, summary: RunwaySummary | null): Signal[] {
  if (!saved || !summary) return [];
  const { report, receipt } = saved, { settings } = report, subject = `Cash plan · ${enDate(settings.asOf)}`;
  const source = (day: string | null, evidence = false) => ({ type: "runway" as const, scenario: receipt.id, day, evidence });
  if (summary.status !== "current") return [{ task: {
    key: "cash:runway:refresh", source: source(null), title: "Refresh the cash plan", subject, why: runwayStatusText[summary.status],
    next: "Check a current closing balance and unpaid items, then save and track a new plan.", confidence: "missing", impact: null, urgency: 18, due: null,
  }, material: [report.rules, receipt.id, summary.status, settings.asOf] }];
  const result: Signal[] = [], track = runwayRisk(report);
  if (track) {
    const t = report.tracks[track];
    result.push({ task: {
      key: "cash:runway:buffer", source: source(t.firstBelow), title: track === "base" ? "Review a cash buffer shortfall" : "Review a cash buffer shortfall in stress",
      subject, why: track === "base" ? "The base plan falls below the chosen cash buffer." : "Slower or smaller receipts bring the stress plan below the buffer first. Check both tracks.",
      next: "Open the first day below the buffer. Verify the due payments and possible receipt delays before committing cash.",
      confidence: "model", impact: t.gap, urgency: report.tracks.base.gap ? 24 : 19, due: t.firstBelow,
    }, material: [report.rules, track, settings.asOf, settings.opening, settings.floor, ...(track === "stress" ? [settings.delay, settings.rate] : []),
      report.calendar.map((d) => [d.date, d.committed, d.out, track === "base" ? d.baseExpected : d.stressExpected]),
      report.rows.flatMap(({ line, evidence, base, stress }) => {
        const flow = track === "base" ? base : stress;
        return flow?.inHorizon ? [[line.id, line.kind, line.amount, line.due, evidence?.channel ?? null, evidence?.batch ?? null, evidence?.posted ?? null, evidence?.bank ?? null]] : [];
      })] });
  }
  const blocked = report.rows.filter(isExcludedRunwayPayout);
  if (blocked.length) result.push({ task: {
    key: "cash:runway:evidence", source: source(null, true), title: "Check excluded payout entries", subject,
    why: `${blocked.length} dated payout ${blocked.length === 1 ? "entry was" : "entries were"} excluded from both tracks. A planned receipt is not cash received.`,
    next: "Compare the due dates, statement and bank evidence with the open balance before counting those receipts.", confidence: "missing", impact: null, urgency: 15, due: null,
  }, material: [report.rules, settings.asOf, blocked.map(({ line, state, evidence }) => [line.id, line.due, line.amount, line.kind === "payout" ? [line.channel, line.batch] : null, state, evidence?.posted ?? null, evidence?.bank ?? null])] });
  return result;
}

export type RunwayFields = Omit<CashSettings, "opening" | "floor"> & { opening: string; floor: string };
export type ScheduleDraft = { id: string; due: string; amount: string; label: string; kind: "payment" | "committed" | "expected" | "payout"; channel: Channel; batch: string };
export function runwayMoney(raw: string, label: string, signed = false) {
  const text = raw.trim();
  if (!text) throw new CommandError(`${label} is missing. Use 0 only for a known zero.`);
  const matched = /^(-?)(\d{1,9})(?:[.,](\d{1,2}))?$/.exec(text);
  if (!matched || !signed && matched[1]) throw new CommandError(`${label}: enter ${signed ? "an amount" : "a nonnegative amount"} with up to two decimal places, without thousands separators.`);
  const amount = Number(matched[2]) * 100 + Number((matched[3] ?? "").padEnd(2, "0"));
  return amount ? (matched[1] ? -amount : amount) : 0;
}
function settingsOf(raw: unknown, today: string): CashSettings {
  if (!raw || typeof raw !== "object" || Array.isArray(raw) || Object.keys(raw).length !== 6) throw new CommandError("Provide a closing balance, buffer and forecast assumptions.");
  const { asOf, opening, floor, horizon, delay, rate } = raw as CashSettings;
  if (typeof asOf !== "string" || !isLedgerDate(asOf) || asOf > today) throw new CommandError("Choose an opening date that is not in the future.");
  if (!Number.isSafeInteger(opening) || Math.abs(opening) > maxAmountCents || !Number.isSafeInteger(floor) || floor < 0 || floor > maxAmountCents) throw new CommandError("Enter a supported opening balance and a nonnegative minimum buffer.");
  if (!cashHorizons.includes(horizon) || !cashDelays.includes(delay) || !cashRates.includes(rate) || addDays(asOf, horizon) > maxCashDate) throw new CommandError("Choose a supported horizon, stress delay and collection rate.");
  return { asOf, opening: opening || 0, floor: floor || 0, horizon, delay, rate };
}
export function runwaySettings(fields: RunwayFields, today: string) {
  return settingsOf({ ...fields, opening: runwayMoney(fields.opening, "Opening cash", true), floor: runwayMoney(fields.floor, "Minimum buffer") }, today);
}
export function runwayInput(raw: Record<string, unknown>, today: string): RunwayInput {
  const { version, settings, file } = raw;
  if (typeof version !== "number" || !Number.isInteger(version) || version < 0 || version > maxLedgerEvents) throw new CommandError("Choose a valid ledger version.");
  if (file !== null && (!file || typeof file !== "object" || Array.isArray(file) || Object.keys(file).length !== 2 || typeof (file as ScheduleFile).name !== "string" || typeof (file as ScheduleFile).csv !== "string")) throw new CommandError("Select a valid schedule CSV or remove the file.");
  return { version, settings: settingsOf(settings, today), file: file as ScheduleFile | null };
}
const quoted = (s: string) => `"${s.replaceAll('"', '""')}"`;
export function quickSchedule(rows: ScheduleDraft[]): ScheduleFile | null {
  if (!rows.length) return null;
  if (rows.length > inlineScheduleLimit) throw new CommandError("Use a schedule CSV for more than 20 dated entries.");
  const ids = new Set<string>();
  const csv = rows.map((r, index) => {
    const label = r.label.trim().normalize("NFC"), field = `Item ${index + 1}`;
    if (!identifierPattern.test(r.id) || ids.has(r.id)) throw new CommandError(`${field}: invalid or repeated reference.`);
    ids.add(r.id);
    if (!isLedgerDate(r.due)) throw new CommandError(`${field}: choose a due date.`);
    if (!label || [...label].length > 120 || /[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}]/u.test(label)) throw new CommandError(`${field}: write a short label without personal data.`);
    if (!["payment", "committed", "expected", "payout"].includes(r.kind)) throw new CommandError(`${field}: choose a cash flow type.`);
    const amount = runwayMoney(r.amount, `${field} amount`);
    if (amount <= 0) throw new CommandError(`${field}: enter a positive amount.`);
    const isPayout = r.kind === "payout";
    if (isPayout && (!channels.includes(r.channel) || !identifierPattern.test(r.batch))) throw new CommandError(`${field}: enter a valid channel and payout reference.`);
    return [r.id, r.due, isPayout ? "payout" : r.kind === "payment" ? "payment" : "receipt", (amount / 100).toFixed(2),
      isPayout || r.kind === "expected" ? "expected" : "committed", isPayout ? r.channel : "", isPayout ? r.batch : "", quoted(label)].join(",");
  });
  return { name: "meridian-dated-items.csv", csv: `${runwayTemplate}${csv.join("\n")}\n` };
}

export function runwayCsvContents(csv: string, source: "synthetic" | "private" | "private-preview") {
  // The shared cash export already escapes spreadsheet formulas; add an explicit mode without touching legacy exports.
  const rows = csv.replace(/^\uFEFF/, "").trimEnd().split("\r\n");
  return `\uFEFF${rows.map((row, i) => `${i === 0 ? "source_mode" : source},${row}`).join("\r\n")}\r\n`;
}
