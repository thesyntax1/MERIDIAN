import { addDays } from "../commerce";
import type { LedgerBook } from "../ledger/book";
import { compareText, type StoredRow } from "../ledger/model";
import { paginate } from "../ledger/view";
import { overdueRows } from "../purchases/journal";
import { purchaseRef, type PurchaseDetail } from "../purchases/model";
import type { StockPlan } from "../replenishment/model";
import { guardBasis, guardKey, type GuardBasis } from "./guard";
import { CommandError, commandRules, laneCodes, type CommandDesk, type Decision, type DeskEdit, type DeskQuery, type Fingerprinted, type Focus, type Priority, type Signal, type Task, type TaskEdit, type TaskFilter, type TaskItem, type TaskState } from "./model";
import { recoveryCases, recoveryItems, recoverySignal } from "./recovery";
import type { RunwaySummary } from "./runway";

const maxGuardOptions = 120;
const foldProduct = (text: string) => text.trim().toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").replace(/ı/g, "i");
export type DeskModel = ReturnType<typeof makeDeskModel>;
export const fingerprintMaterial = ({ task, material }: Signal) => JSON.stringify([commandRules, task.key, material]);
export type Digest = (s: string) => string;
export const fingerprint = (signal: Signal, digest: Digest): Fingerprinted => ({ task: signal.task, fingerprint: digest(fingerprintMaterial(signal)) });
const daysUntil = (due: string, today: string) => Math.round((Date.parse(due) - Date.parse(today)) / 86_400_000);
export function priority(task: Task, goal: Focus, today: string): Priority {
  // Monetary bands bound a single review/model exposure, not a recoverable value.
  const exposure = task.impact ?? 0;
  const impact = exposure >= 1_000_000 ? 26 : exposure >= 100_000 ? 20 : exposure >= 10_000 ? 13 : exposure > 0 ? 7 : 0;
  const days = task.due ? daysUntil(task.due, today) : null;
  const urgency = task.urgency + (days === null ? 0 : days <= 0 ? 31 : days <= 2 ? 26 : days <= 7 ? 15 : 4);
  const confidence = { compared: 17, recorded: 17, model: 10, missing: 5 }[task.confidence];
  const kind = task.source.type;
  const alignment = goal === "cash" && (kind === "recovery" || kind === "runway") || goal === "margin" && (kind === "guard" || kind === "cost") || goal === "supply" && (kind === "stock" || kind === "purchase") ? 16 : 0;
  return { impact, urgency, confidence, goal: alignment, score: impact + urgency + confidence + alignment };
}
export function stockCommandSignals(plan: StockPlan, id: string | null, today: string): Signal[] {
  if (plan.asOf > today) return [];
  return plan.rows.flatMap((row): Signal[] => {
    if (!row.firstShort || !row.earlyShort || addDays(plan.asOf, row.horizon) < today) return [];
    return [{ task: { key: `stock:plan:${row.sku}`, source: { type: "stock", sku: row.sku, plan: id },
      title: "Check a modeled stock shortage", subject: `${row.product} · ${row.sku}`, due: row.firstShort, impact: null,
      why: `The saved plan expects a shortage of ${row.earlyShort} units before modeled replenishment on ${row.arrival}.`,
      next: "Verify stock on hand and the earliest confirmed receipt before changing an order.", confidence: "model", urgency: 13,
    }, material: [plan.rules, id, plan.asOf, row.firstShort, row.arrival, row.earlyShort, row.onHand] }];
  });
}
export function purchaseCommandSignals(orders: PurchaseDetail[], today: string): Signal[] {
  return orders.flatMap((order) => overdueRows(order, today).map((row): Signal => ({
    task: { key: `purchase:open:${order.seed.id}.${row.sku}`, source: { type: "purchase", sku: row.sku, order: order.seed.id, revision: order.revision },
      title: "Follow up an overdue purchase", subject: `${purchaseRef(order.seed.id)} · ${row.sku}`, due: row.eta, impact: null,
      why: `${row.remaining} units are still open past the confirmed arrival date.`, next: "Confirm the remaining units and revised date with the supplier.", confidence: "recorded", urgency: 12,
    }, material: [order.seed.id, row.sku, row.eta, row.remaining, row.received, row.cancelled, order.confirmation?.document],
  })));
}
function costSignal(basis: GuardBasis): Signal {
  return { task: { key: `cost:${laneCodes[basis.channel]}:${basis.sku}`, source: { type: "cost", sku: basis.sku, version: basis.version, from: basis.from, to: basis.to, channel: basis.channel },
    title: "Verify missing product cost", subject: `${basis.product} · ${basis.sku}`, why: `${basis.lines - basis.covered} of ${basis.lines} sales lines in the cost window lack linked cost evidence.`,
    next: "Import the missing cost evidence before using a historical cost to set a campaign price.", confidence: "missing", urgency: 8, due: null, impact: null,
  }, material: [basis.lines, basis.covered, basis.units, basis.from, basis.to] };
}
export function makeDeskModel(book: LedgerBook<StoredRow>, head: number, today: string, stock: CommandDesk["stock"], purchases: number, additional: Signal[], runway: RunwaySummary | null = null) {
  const to = book.rows.findLast(({ event }) => event.date <= today)?.event.date ?? null;
  const cash = recoveryCases(book, head, to ?? today), bases = guardBasis(book, head, today);
  const candidates = [...cash.entries.values()].map(({ batch, item }) => recoverySignal(book, item, batch));
  candidates.push(...bases.filter((b) => b.unitCost === null).map(costSignal), ...additional);
  return { today, head, to, stock, purchaseCount: purchases, cash, bases, candidates, runway };
}
function item(live: Fingerprinted, old: Decision | null, focus: Focus, today: string, active: boolean): TaskItem {
  const changed = !!old && old.fingerprint !== live.fingerprint;
  const effective = !active ? "inactive" : changed || !old || old.status === "snoozed" && old.until! <= today ? "open" : old.status;
  return { ...live, last: old, changed, state: effective, until: effective === "snoozed" ? old!.until : null, revision: old?.revision ?? 0, priority: priority(live.task, focus, today) };
}
export function mergeTasks(model: DeskModel, tails: Decision[], focus: Focus, digest: Digest) {
  const remaining = new Map(tails.map((d) => [d.task.key, d]));
  const active = model.candidates.map((signal) => {
    const old = remaining.get(signal.task.key); remaining.delete(signal.task.key);
    return item(fingerprint(signal, digest), old ?? null, focus, model.today, true);
  });
  for (const old of remaining.values()) active.push(item({ task: old.task, fingerprint: old.fingerprint }, old, focus, model.today, old.task.source.type === "guard"));
  return active;
}
const filterOf = ({ state }: TaskItem): TaskFilter => state === "open" ? "inbox" : state === "snoozed" ? "snoozed" : "closed";
export function commandDesk(model: DeskModel, tails: Decision[], query: DeskQuery, digest: Digest): CommandDesk {
  const { today, head, to, stock, purchaseCount, runway } = model;
  const tasks = mergeTasks(model, tails, query.focus, digest), counts = { inbox: 0, snoozed: 0, closed: 0 };
  for (const t of tasks) counts[filterOf(t)]++;
  const selected = tasks.filter((t) => filterOf(t) === query.taskFilter);
  selected.sort((a, b) => query.taskFilter === "closed" ? compareText(b.last?.at ?? "", a.last?.at ?? "") || compareText(a.task.key, b.task.key)
    : query.taskFilter === "snoozed" ? compareText(a.until ?? "", b.until ?? "") || compareText(a.task.key, b.task.key)
      : b.priority.score - a.priority.score || compareText(a.task.due ?? "9999", b.task.due ?? "9999") || compareText(a.task.key, b.task.key));
  const search = foldProduct(query.product);
  const matched = search ? model.bases.filter((b) => foldProduct(`${b.sku} ${b.product}`).includes(search)) : model.bases;
  return { today, head, to, stock, purchaseCount, runway, recovery: recoveryItems(model.cash.items, query.recoveryFilter, query.recoveryPage), recoveryTotals: model.cash.summary,
    tasks: paginate(selected, query.taskPage, 8), counts, bases: matched.slice(0, maxGuardOptions), basisCount: matched.length,
    guardRevisions: Object.fromEntries(tails.filter((d) => d.task.source.type === "guard").map((d) => [d.task.key, d.revision])),
  };
}
export function validateTaskChange(current: TaskItem, change: TaskEdit, today: string) {
  if (current.fingerprint !== change.fingerprint || current.revision !== change.revision || current.state === "inactive") throw new CommandError("The task or its evidence changed. Refresh and review the current task before updating it.", 409);
  const permitted: Record<TaskState, TaskState[]> = { open: ["snoozed", "done", "dismissed"], snoozed: ["open", "snoozed", "done", "dismissed"], done: ["open"], dismissed: ["open"] };
  if (!permitted[current.state].includes(change.status) || change.status === "snoozed" && current.until === change.until) throw new CommandError("That task change is not available.", 409);
  if (change.status === "snoozed" && (!change.until || change.until <= today || change.until > addDays(today, 90))) throw new CommandError("Choose a snooze date between tomorrow and 90 days from now.");
}
export function guardCandidate(model: DeskModel, edit: Extract<DeskEdit, {action: "guard"}>) {
  if (edit.position.version !== model.head) throw new CommandError("A new ledger version is available. Reload the product basis and recalculate before adding the follow-up.", 409);
  const key = guardKey(edit.position.channel, edit.position.sku), basis = model.bases.find((b) => b.key === key);
  if (!basis) throw new CommandError("This product is not in the current cost window for this workspace.", 404);
  return basis;
}
