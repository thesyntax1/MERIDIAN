import type { SavedCalendar } from "../cash/model";
import { openBook } from "../ledger/book";
import { readLedgerPackage } from "../ledger/input";
import { sampleFiles } from "../ledger/sample";
import { parsePlanFiles } from "../replenishment/input";
import { buildStockPlan } from "../replenishment/plan";
import { samplePlanFiles, sampleSettings, sampleStock, sampleStockDate } from "../replenishment/sample";
import { agendaCalendar, agendaPage, buildAgenda, type AgendaDays, type AgendaTransport } from "./agenda";
import { commandDesk, fingerprint, guardCandidate, makeDeskModel, mergeTasks, stockCommandSignals, validateTaskChange } from "./daily";
import { guardSignal, type GuardInput } from "./guard";
import { maxRevision, readDeskEdit, readPayoutComparison } from "./input";
import { CommandError, type Decision, type DeskEdit, type DeskQuery, type ReviewLocation, type ReviewScope } from "./model";
import { buildPayoutComparison, comparisonParams, payoutComparisonCsv, payoutComparisonPage, type PayoutComparisonPick, type PayoutComparisonTransport } from "./payout-comparison";
import { reviewBrief, reviewDetail, reviewStatementCsv } from "./recovery";
import { runwaySignals, runwaySummary } from "./runway";

export const commandDay = sampleStockDate;
export const commandGuardExample: GuardInput = { current: 100000, proposed: 75000, cost: 56000, shipping: 6000, advertising: 3000, other: 700, commission: 1400, returns: 400, target: 1000, units: 40 };
const exampleBook = openBook(readLedgerPackage(sampleFiles).rows.map((row) => ({ ...row, version: 1 })));
const planner = buildStockPlan(sampleStock, commandDay, parsePlanFiles(samplePlanFiles, new Set(sampleStock.map((r) => r.sku)), commandDay).inputs, sampleSettings);
const example = makeDeskModel(exampleBook, 1, commandDay, "ready", 0, stockCommandSignals(planner, null, commandDay));
// Demo state is ephemeral. This non-cryptographic ID is never accepted as private evidence.
const sampleDigest = (s: string) => {
  let out = 2166136261;
  for (let n = 0; n < s.length; n++) out = Math.imul(out ^ s.charCodeAt(n), 16777619);
  return (out >>> 0).toString(16).padStart(8, "0").repeat(8);
};
const withRunway = (tracked: SavedCalendar | null) => {
  const runway = runwaySummary(tracked, 1, null, commandDay);
  return { ...example, runway, candidates: [...example.candidates, ...runwaySignals(tracked, runway)] };
};
const demoTails = (journal: readonly Decision[]) => [...new Map(journal.map((d) => [d.task.key, d])).values()];
export const demoCommand = (query: DeskQuery, journal: readonly Decision[] = [], tracked: SavedCalendar | null = null) => commandDesk(withRunway(tracked), demoTails(journal), query, sampleDigest);
export function demoAgenda(journal: () => readonly Decision[], tracked: () => SavedCalendar | null): AgendaTransport {
  const current = (days: AgendaDays) => buildAgenda(mergeTasks(withRunway(tracked()), demoTails(journal()), "balanced", sampleDigest),
    { today: commandDay, head: example.head, mode: "synthetic", namespace: "sample-desk" }, days, sampleDigest);
  return {
    read: async (pick, signal) => { signal.throwIfAborted(); return agendaPage(current(pick.days), pick); },
    calendar: async (scope, signal) => { signal.throwIfAborted(); return agendaCalendar(current(scope.days), scope.stamp, sampleDigest); },
  };
}
function demoPayoutReview({ key, version, to }: ReviewScope) {
  const payout = version === 1 && to === example.to ? example.cash.entries.get(key) : undefined;
  if (!payout) throw new CommandError("That review is not part of the synthetic ledger.", 404);
  return payout;
}
export function demoReview(location: ReviewLocation, brief?: false): { review: ReturnType<typeof reviewDetail> };
export function demoReview(location: ReviewLocation, brief: true): { brief: string };
export function demoReview(location: ReviewLocation, brief = false) {
  const { item, batch } = demoPayoutReview(location);
  return brief ? { brief: reviewBrief(exampleBook, item, batch, true) } : { review: reviewDetail(exampleBook, item, batch, location) };
}
export function demoStatementLines(scope: ReviewScope) {
  const { item, batch } = demoPayoutReview(scope);
  return reviewStatementCsv(exampleBook, item, batch, "synthetic");
}
// A second, comparison-only fixture. The other decision tools keep their existing v1 basis.
function demoComparison(pick: PayoutComparisonPick) {
  const { csv: _csv, ...scope } = readPayoutComparison(comparisonParams(pick), commandDay);
  if (scope.after !== 2) throw new CommandError("This comparison example has only versions 1 and 2.", 404);
  const addendum = readLedgerPackage([{ kind: "transfer", name: "synthetic-bank-addendum.csv",
    csv: `event_id,date,channel,batch_id,amount\nDEMO-BANK-ADD,${commandDay},Trendyol,TY-1114-A,4.00\n` }]).rows;
  const book = openBook([...exampleBook.rows, ...addendum.map((row) => ({ ...row, version: 2 }))]);
  return buildPayoutComparison(book, scope);
}
export const demoPayoutComparison: PayoutComparisonTransport = {
  example: { head: 2, channel: "Trendyol", id: "TY-1114-A" },
  read: async (pick) => payoutComparisonPage(demoComparison(pick), pick.page),
  csv: async (pick) => payoutComparisonCsv(demoComparison(pick), "synthetic"),
};
export function demoChange(raw: DeskEdit, journal: readonly Decision[], tracked: SavedCalendar | null = null) {
  const input = readDeskEdit(raw), tails = demoTails(journal);
  if (input.revision >= maxRevision || journal.length >= 5_000) throw new CommandError("The demo journal limit was reached. Reload to start again.", 409);
  // Keep saved synthetic timestamps and snooze dates on the same sample clock.
  const at = new Date(Date.parse(`${commandDay}T09:00:00Z`) + journal.length * 1000).toISOString();
  if (input.action === "task") {
    const item = mergeTasks(withRunway(tracked), tails, "balanced", sampleDigest).find((t) => t.task.key === input.key);
    if (!item) throw new CommandError("That task is no longer visible.", 404);
    validateTaskChange(item, input, commandDay);
    return { saved: { task: item.task, fingerprint: item.fingerprint, revision: input.revision + 1, status: input.status, until: input.until, note: input.note, at }, duplicate: false };
  }
  const basis = guardCandidate(example, input), item = fingerprint(guardSignal(input.position, basis), sampleDigest);
  const prior = tails.find((p) => p.task.key === item.task.key);
  if ((prior?.revision ?? 0) !== input.revision) throw new CommandError("The campaign changed. Refresh the desk before trying again.", 409);
  if (prior?.fingerprint === item.fingerprint) throw new CommandError("This campaign is already in Daily Command. Reopen its task if you want to review it again.", 409);
  return { saved: { ...item, revision: input.revision + 1, status: "open" as const, until: null, note: "Campaign assumptions pinned for review.", at }, duplicate: false };
}
