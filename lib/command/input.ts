import { isLedgerDate, maxLedgerEvents } from "../ledger/model";
import { agendaDefault, agendaFilters, agendaWindows, type AgendaFilter, type AgendaPick, type AgendaScope } from "./agenda";
import type { TaskHistoryPick } from "./history";
import type { PayoutComparisonPick } from "./payout-comparison";
import { guardPosition } from "./guard";
import { casePattern, CommandError, focuses, initialDesk, recoveryFilters, statementLineFilters, taskFilters, taskPattern, taskStates, type DeskEdit, type DeskQuery, type ReviewLocation, type StatementLineFilter, type TaskState } from "./model";

const keysOf = (raw: Record<string, unknown>, keys: string[]) => Object.keys(raw).length === keys.length && keys.every((k) => Object.hasOwn(raw, k));
export const maxRevision = 100;
const revisionOk = (v: unknown): v is number => typeof v === "number" && Number.isSafeInteger(v) && v >= 0 && v <= maxRevision;
const requestOk = (id: unknown): id is string => typeof id === "string" && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id);
const digestPattern = /^[0-9a-f]{64}$/;
function integer(q: URLSearchParams, key: string, fallback: number, max = 30_000) {
  const raw = q.get(key);
  if (raw === null) return fallback;
  if (!/^[1-9]\d{0,4}$/.test(raw) || Number(raw) > max) throw new CommandError("Choose a valid page or ledger version.");
  return Number(raw);
}
function parameters(q: URLSearchParams, allowed: string[]) {
  for (const key of q.keys()) if (!allowed.includes(key) || q.getAll(key).length !== 1) throw new CommandError("Invalid or repeated decision desk filter.");
}
export function readDeskQuery(q: URLSearchParams): DeskQuery {
  parameters(q, ["recoveryFilter", "recoveryPage", "taskFilter", "taskPage", "focus", "product"]);
  const recoveryFilter = (q.get("recoveryFilter") ?? initialDesk.recoveryFilter) as DeskQuery["recoveryFilter"];
  const taskFilter = (q.get("taskFilter") ?? initialDesk.taskFilter) as DeskQuery["taskFilter"];
  const focus = (q.get("focus") ?? initialDesk.focus) as DeskQuery["focus"];
  if (!recoveryFilters.includes(recoveryFilter) || !taskFilters.includes(taskFilter) || !focuses.includes(focus)) throw new CommandError("Choose a valid decision desk filter.");
  const product = (q.get("product") ?? "").trim().normalize("NFC");
  if (product.length > 80 || /[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}]/u.test(product)) throw new CommandError("Enter a product name or SKU of up to 80 characters.");
  return { recoveryFilter, taskFilter, focus, product, recoveryPage: integer(q, "recoveryPage", 1), taskPage: integer(q, "taskPage", 1) };
}
export function readReviewLocation(q: URLSearchParams, today: string): ReviewLocation & { format: "json" | "brief" | "csv" } {
  parameters(q, ["review", "version", "to", "lineFilter", "linePage", "proofPage", "format"]);
  const key = q.get("review") ?? "", to = q.get("to") ?? "", format = q.get("format");
  const version = integer(q, "version", 0, maxLedgerEvents), lineFilter = (q.get("lineFilter") ?? "all") as StatementLineFilter;
  if (!casePattern.test(key) || !version || !isLedgerDate(to) || to > today || format !== null && format !== "brief" && format !== "csv") throw new CommandError("Choose a valid payout and fixed ledger cutoff.");
  if (!statementLineFilters.includes(lineFilter)) throw new CommandError("Choose a valid statement-line filter.");
  if (format === "csv" && ["lineFilter", "linePage", "proofPage"].some((name) => q.has(name))) throw new CommandError("Download all statement lines without a filter or page.");
  return { key, version, to, lineFilter, linePage: integer(q, "linePage", 1), proofPage: integer(q, "proofPage", 1), format: format ?? "json" };
}
export function readPayoutComparison(q: URLSearchParams, today: string): PayoutComparisonPick & { csv: boolean } {
  parameters(q, ["compare", "before", "after", "to", "page", "format"]);
  const key = q.get("compare") ?? "", to = q.get("to") ?? "", format = q.get("format");
  const before = integer(q, "before", 0, maxLedgerEvents), after = integer(q, "after", 0, maxLedgerEvents);
  if (!casePattern.test(key) || !before || before >= after || !isLedgerDate(to) || to > today ||
    format !== null && (format !== "csv" || q.has("page"))) throw new CommandError("Choose a payout, two different ledger versions in order, and a valid date cutoff.");
  return { key, before, after, to, page: integer(q, "page", 1), csv: format === "csv" };
}
export function readAgenda(q: URLSearchParams): (AgendaPick & { format: "json" }) | (AgendaScope & { format: "ics" }) {
  parameters(q, ["agenda", "days", "stamp", "page", "filter", "format"]);
  const rawDays = q.get("days"), days = rawDays === null ? agendaDefault : agendaWindows.find((n) => String(n) === rawDays);
  const stamp = q.get("stamp"), format = q.get("format"), page = integer(q, "page", 1);
  const filter = (q.get("filter") ?? "all") as AgendaFilter;
  if (q.get("agenda") !== "1" || days === undefined || !agendaFilters.includes(filter) || (stamp !== null && !digestPattern.test(stamp)) || (page > 1 && !stamp)) throw new CommandError("Choose a valid agenda range and page.");
  if (format === null) return { format: "json", days, page, stamp, filter };
  if (format === "ics" && stamp && !q.has("page") && !q.has("filter")) return { format, days, stamp };
  throw new CommandError("Load an agenda before downloading its calendar. Do not include a page or filter in the download.");
}
export function readTaskHistory(q: URLSearchParams): TaskHistoryPick & { csv: boolean } {
  parameters(q, ["history", "through", "page", "format"]);
  const key = q.get("history") ?? "", through = integer(q, "through", 0, maxRevision), format = q.get("format");
  if (!taskPattern.test(key) || !through || format !== null && (format !== "csv" || q.has("page"))) throw new CommandError("Choose a task and a saved decision revision.");
  return { key, through, page: integer(q, "page", 1, maxRevision), csv: format === "csv" };
}
export function readDeskEdit(raw: Record<string, unknown>): DeskEdit {
  const { revision, requestId } = raw;
  if (!revisionOk(revision) || !requestOk(requestId)) throw new CommandError("A current revision and operation reference are required.");
  if (raw.action === "guard" && keysOf(raw, ["action", "position", "revision", "requestId"])) return { action: "guard", position: guardPosition(raw.position), revision, requestId: requestId.toLowerCase() };
  if (raw.action === "task" && keysOf(raw, ["action", "key", "revision", "fingerprint", "status", "until", "note", "requestId"])) {
    const { key, fingerprint, status, until } = raw;
    const note = typeof raw.note === "string" ? raw.note.trim().normalize("NFC") : "";
    if (typeof key !== "string" || !taskPattern.test(key) || typeof fingerprint !== "string" || !digestPattern.test(fingerprint) || !taskStates.includes(status as TaskState)) throw new CommandError("Choose a valid task and status.");
    if (status === "snoozed" ? typeof until !== "string" || !isLedgerDate(until) : until !== null) throw new CommandError("A valid date is required only when snoozing.");
    const length = [...note].length;
    if (length < 4 || length > 320 || /[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}]/u.test(note)) throw new CommandError("Write a short reason or outcome (4–320 characters, one line). Do not include personal data.");
    return { action: "task", key, revision, fingerprint, status: status as TaskState, until: until as string | null, note, requestId: requestId.toLowerCase() };
  }
  throw new CommandError("Choose a supported decision desk operation.");
}
