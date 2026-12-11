import { spreadsheetText as cell } from "../csv";
import type { Page } from "../ledger/contracts";
import { paginate } from "../ledger/view";
import { CommandError, type Decision } from "./model";

export const historyRules = "MERIDIAN-TASK-HISTORY-1";
export const historyPageSize = 6;
export type TaskHistoryScope = { key: string; through: number };
export type TaskHistoryPick = TaskHistoryScope & { page: number };
type Mode = "synthetic" | "private";
type Evidence = "first" | "unchanged" | "changed";
export type HistoryDecision = Omit<Decision, "fingerprint"> & { evidence: Evidence };
type TaskJournal = {
  rules: typeof historyRules;
  mode: Mode;
  scope: TaskHistoryScope;
  title: string;
  subject: string;
  recordedStatus: Decision["status"];
  basisChanges: number;
  entries: HistoryDecision[];
};
export type TaskHistory = Omit<TaskJournal, "entries"> & { decisions: Page<HistoryDecision> };
export type TaskHistoryTransport = {
  read: (pick: TaskHistoryPick, signal: AbortSignal) => Promise<TaskHistory>;
  csv: (scope: TaskHistoryScope, signal: AbortSignal) => Promise<string>;
};
export function historyParams({ key, through }: TaskHistoryScope, output: number | "csv") {
  const q = new URLSearchParams({ history: key, through: String(through) });
  if (output === "csv") q.set("format", "csv");
  else q.set("page", String(output));
  return q;
}

/** Only recorded decisions become rows. Expiring a snooze and recalculating a live task are not journal events. */
export function buildTaskJournal(history: readonly Decision[], scope: TaskHistoryScope, mode: Mode): TaskJournal {
  const rows = history.filter((d) => d.task.key === scope.key && d.revision <= scope.through).sort((a, b) => a.revision - b.revision);
  const latest = rows.at(-1);
  if (!latest || latest.revision !== scope.through) throw new CommandError("That task revision is not in this workspace's decision history.", 404);
  if (rows.some((d, i) => d.revision !== i + 1)) throw new CommandError("The decision history at this revision is incomplete.", 409);
  let basisChanges = 0;
  const entries: HistoryDecision[] = rows.map(({ task, revision, status, until, note, at, fingerprint }, i) => {
    const evidence = i === 0 ? "first" : fingerprint === rows[i - 1].fingerprint ? "unchanged" : "changed";
    if (evidence === "changed") basisChanges++;
    return { task, revision, status, until, note, at, evidence };
  });
  return { mode, rules: historyRules, scope: { key: scope.key, through: scope.through }, title: latest.task.title, subject: latest.task.subject, recordedStatus: latest.status, basisChanges, entries };
}
export function taskHistoryPage({ entries, ...journal }: TaskJournal, page: number): TaskHistory {
  return { ...journal, decisions: paginate(entries.slice().reverse(), page, historyPageSize) };
}
export function taskHistoryCsv(journal: TaskJournal) {
  const head = ["source_mode", "rules", "task_key", "through_revision", "revision", "recorded_at_utc", "recorded_status", "snooze_until_utc", "basis_since_previous_decision", "task_title", "subject", "confidence", "source_type", "source_snapshot", "decision_note"];
  const { scope, mode, rules, entries } = journal;
  const rows = entries.map((d) => [mode, rules, cell(scope.key), scope.through, d.revision, cell(d.at), d.status, d.until ? cell(d.until) : "", d.evidence, cell(d.task.title), cell(d.task.subject), d.task.confidence, d.task.source.type, cell(JSON.stringify(d.task.source)), cell(d.note)]);
  return `\uFEFF${[head, ...rows].map((r) => r.join(",")).join("\r\n")}\r\n`;
}
