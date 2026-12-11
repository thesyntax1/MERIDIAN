import { calendarDate, calendarLine, calendarText, calendarTime } from "../calendar";
import { addDays } from "../commerce";
import type { Page } from "../ledger/contracts";
import { compareText } from "../ledger/model";
import { paginate } from "../ledger/view";
import type { Digest } from "./daily";
import { CommandError, type TaskItem, type TaskSource } from "./model";

export const agendaRules = "MERIDIAN-FOLLOW-UP-1";
export const agendaWindows = [7, 14, 30, 90] as const;
export const agendaDefault = 14;
export const agendaPageSize = 8;
export const agendaFilters = ["all", "past", "today", "future", "returns"] as const;
export type AgendaDays = typeof agendaWindows[number];
export type AgendaFilter = typeof agendaFilters[number];
export type AgendaMode = "synthetic" | "private";
export type AgendaScope = { days: AgendaDays; stamp: string };
export type AgendaPick = { days: AgendaDays; filter: AgendaFilter; stamp: string | null; page: number };
export type AgendaDate = "snooze" | "stock" | "purchase" | "runway" | "source";
export type AgendaRow = {
  key: string; title: string; subject: string; next: string; source: TaskSource; changed: boolean;
  day: string; dateKind: AgendaDate; underlying: { day: string; dateKind: Exclude<AgendaDate, "snooze"> } | null;
};
type Counts = { past: number; today: number; future: number; returns: number; later: number; undated: number };
type AgendaMeta = { rules: typeof agendaRules; mode: AgendaMode; today: string; through: string; head: number; scope: AgendaScope; counts: Counts };
export type AgendaView = AgendaMeta & { filter: AgendaFilter; rows: Page<AgendaRow> };
export type AgendaTransport = {
  read: (pick: AgendaPick, signal: AbortSignal) => Promise<AgendaView>;
  calendar: (scope: AgendaScope, signal: AbortSignal) => Promise<string>;
};

type Context = { today: string; head: number; mode: AgendaMode; namespace: string };
type Snooze = { at: string; revision: number };
type Entry = { row: AgendaRow; fingerprint: string; snooze: Snooze | null };
function sourceDate(source: TaskSource): Exclude<AgendaDate, "snooze"> {
  return source.type === "stock" || source.type === "runway" || source.type === "purchase" ? source.type : "source";
}

/** Project the effective queue, never raw journal dates. Snoozing replaces a source date rather than making a duplicate row. */
export function buildAgenda(tasks: readonly TaskItem[], { today, head, mode, namespace }: Context, days: AgendaDays, digest: Digest) {
  const through = addDays(today, days), counts: Counts = { past: 0, today: 0, future: 0, returns: 0, later: 0, undated: 0 };
  const entries: Entry[] = [];
  for (const { task, state, until, last, changed, fingerprint } of tasks) {
    if (state !== "open" && state !== "snoozed") continue;
    const snooze = state === "snoozed" && last?.status === "snoozed" && until ? { at: last.at, revision: last.revision } : null;
    const day = state === "snoozed" ? (snooze ? until : null) : task.due;
    if (day === null) { counts.undated++; continue; }
    if (day > through) { counts.later++; continue; }
    counts[day < today ? "past" : day === today ? "today" : "future"]++;
    if (snooze) counts.returns++;
    const { key, title, subject, next, source } = task;
    entries.push({ row: { key, title, subject, next, source, changed, day, dateKind: snooze ? "snooze" : sourceDate(source),
      underlying: snooze && task.due ? { day: task.due, dateKind: sourceDate(source) } : null }, fingerprint, snooze });
  }
  entries.sort((a, b) => compareText(a.row.day, b.row.day) || compareText(a.row.key, b.row.key));
  // No persisted export or mutable page cursor. The stamp is a scoped precondition, not a workspace selector.
  const stamp = digest(JSON.stringify([agendaRules, mode, namespace, today, head, days, counts, entries]));
  const meta: AgendaMeta = { rules: agendaRules, mode, today, through, head, scope: { days, stamp }, counts };
  return { meta, entries, namespace };
}
export type Agenda = ReturnType<typeof buildAgenda>;

function requireStamp(agenda: Agenda, stamp: string | null) {
  if (stamp !== null && stamp !== agenda.meta.scope.stamp) throw new CommandError("This agenda changed. Refresh it to review the current dates before continuing.", 409);
}
export function agendaPage(agenda: Agenda, { stamp, page, filter }: Pick<AgendaPick, "stamp" | "page" | "filter">): AgendaView {
  requireStamp(agenda, stamp);
  const { today } = agenda.meta;
  const entries = filter === "all" ? agenda.entries : agenda.entries.filter(({ row, snooze }) =>
    filter === "returns" ? snooze !== null : filter === "past" ? row.day < today : filter === "today" ? row.day === today : row.day > today);
  const rows = paginate(entries, page, agendaPageSize);
  return { ...agenda.meta, filter, rows: { ...rows, items: rows.items.map(({ row }) => row) } };
}

export function agendaCalendar(agenda: Agenda, stamp: string, digest: Digest) {
  requireStamp(agenda, stamp);
  if (!agenda.meta.counts.returns) throw new CommandError("There are no snooze returns in this range to add to a calendar.");
  const { mode } = agenda.meta;
  const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//MERIDIAN//Follow-up Agenda//EN", "CALSCALE:GREGORIAN"];
  for (const { row: { key, day }, snooze } of agenda.entries) {
    if (!snooze) continue;
    // Stable across ranges and revisions, opaque and distinct across workspaces. No task text or raw IDs leave in the calendar.
    const uid = digest(JSON.stringify([agendaRules, "calendar", mode, agenda.namespace, key]));
    lines.push("BEGIN:VEVENT", `UID:${uid}@meridian.local`, `DTSTAMP:${calendarTime(snooze.at)}`, `SEQUENCE:${snooze.revision}`,
      `DTSTART;VALUE=DATE:${calendarDate(day)}`, `DTEND;VALUE=DATE:${calendarDate(addDays(day, 1))}`, "CLASS:PRIVATE", "TRANSP:TRANSPARENT",
      `SUMMARY:${mode === "synthetic" ? "Synthetic Meridian follow-up" : "Meridian follow-up"}`,
      `DESCRIPTION:${calendarText("Return to a snoozed task in Daily Command. This calendar copy does not sync.")}`, "END:VEVENT");
  }
  return [...lines, "END:VCALENDAR"].map(calendarLine).join("\r\n") + "\r\n";
}

export function agendaParams(scope: AgendaPick, format?: "json"): URLSearchParams;
export function agendaParams(scope: AgendaScope, format: "ics"): URLSearchParams;
export function agendaParams(scope: AgendaPick | AgendaScope, format: "json" | "ics" = "json") {
  const q = new URLSearchParams({ agenda: "1", days: String(scope.days) });
  if (scope.stamp !== null) q.set("stamp", scope.stamp);
  if (format === "ics") q.set("format", format);
  else if ("page" in scope) {
    if (scope.page > 1) q.set("page", String(scope.page));
    if (scope.filter !== "all") q.set("filter", scope.filter);
  }
  return q;
}
