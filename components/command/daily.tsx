"use client";

import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { ArrowRight, ArrowUpRight, CalendarClock, CalendarDays, Check, ChartNoAxesCombined, ChevronDown, CircleAlert, ClipboardList, History, Package, ShieldCheck, Wallet } from "lucide-react";
import { addDays } from "@/lib/commerce";
import { enDate, enMoney } from "@/lib/customer";
import { focuses, taskFilters, type CommandDesk, type DeskEdit, type DeskQuery, type TaskItem, type TaskSource, type TaskState } from "@/lib/command/model";
import type { AgendaTransport } from "@/lib/command/agenda";
import type { TaskHistoryScope, TaskHistoryTransport } from "@/lib/command/history";
import { FollowUpAgenda } from "./agenda";
import { TaskHistoryPanel } from "./task-history";
import { err, Pager, sourceHref } from "./ui";

const goals = { balanced: "Balanced", cash: "Protect cash", margin: "Protect margin", supply: "Keep stock available" };
const filters = { inbox: "To do", snoozed: "Snoozed", closed: "Closed" };
const states = { open: "To do", snoozed: "Snoozed", done: "Done", dismissed: "Dismissed", inactive: "Source no longer flags" };
const confidence = { compared: "Compared records", model: "Modeled", missing: "Missing evidence", recorded: "Recorded evidence" };
const icons = { recovery: Wallet, guard: ShieldCheck, cost: ClipboardList, stock: Package, purchase: CalendarClock, runway: ChartNoAxesCombined };
const commands: Record<TaskState, string> = { done: "Mark done", dismissed: "Dismiss", snoozed: "Snooze", open: "Reopen" };

type OpenHistory = (item: TaskItem, origin: HTMLButtonElement) => void;
function TaskCard({ item, data, owner, busy, openSource, save, openHistory, historyId }: { item: TaskItem; data: CommandDesk; owner?: string; busy: boolean; openSource: (source: TaskSource) => void; save: (edit: DeskEdit) => Promise<void>; openHistory: OpenHistory; historyId?: string }) {
  const [action, setAction] = useState<TaskState | null>(null), [until, setUntil] = useState(""), [note, setNote] = useState("");
  const [working, setWorking] = useState(false), [failure, setFailure] = useState("");
  const { task, state, priority } = item, Icon = icons[task.source.type], href = sourceHref(task.source, owner);
  const id = useId();
  const options: TaskState[] = state === "open" ? ["done", "snoozed", "dismissed"] : state === "snoozed" ? ["open", "snoozed", "done", "dismissed"] : state === "inactive" ? [] : ["open"];
  const historicalGuard = task.source.type === "guard" && task.source.position.version !== data.head;
  const recorded = item.last?.task.source;
  const priorReview = recorded?.type === "recovery" && task.source.type === "recovery" && recorded.key === task.source.key &&
    (recorded.version !== task.source.version || recorded.to !== task.source.to) ? recorded : null;
  async function apply(event: FormEvent) {
    event.preventDefault(); if (!action || working || busy) return;
    setWorking(true); setFailure("");
    try { await save({ action: "task", key: task.key, revision: item.revision, fingerprint: item.fingerprint, status: action, note, until: action === "snoozed" ? until : null, requestId: crypto.randomUUID() }); setAction(null); setNote(""); }
    catch (error) { setFailure(err(error)); }
    finally { setWorking(false); }
  }
  return <details className="sig-task"><summary><span className={`sig-task-icon sig-${task.source.type}`}><Icon size={20} aria-hidden="true" /></span><span className="sig-task-copy"><strong>{task.title}</strong><small>{task.subject}</small></span><span className="sig-task-tags"><span className="en-chip">{state === "open" ? confidence[task.confidence] : states[state]}</span>{task.due && state === "open" && <small>{task.due <= data.today ? "Due or past due" : `Due ${enDate(task.due)}`}</small>}{state === "snoozed" && item.until && <small>Until {enDate(item.until)}</small>}</span><span className="sig-score" aria-label={`Priority score ${priority.score}`}><span>{priority.score}</span><small>PRIORITY</small></span><ChevronDown className="sig-disclose" size={17} aria-hidden="true" /></summary>
    <div className="sig-task-body"><p>{task.why}</p><p><strong>Next check:</strong> {task.next}</p>
      {task.impact !== null && <p><strong>{task.source.type === "guard" ? "Modeled downside at planned volume" : task.source.type === "runway" ? "Maximum modeled buffer gap" : "Largest individual stage difference"}:</strong> {enMoney(task.impact)}. Not a verified loss.</p>}
      {item.changed && state !== "inactive" && <p className="sig-note sig-amber"><CircleAlert size={16} aria-hidden="true" /> Evidence changed. The previous decision is retained below, but the task reopened.</p>}
      {historicalGuard && <p className="sig-note sig-amber">Pinned to v{task.source.type === "guard" && task.source.position.version}. Review current costs before using it at ledger v{data.head}.</p>}
      <dl className="sig-priority-parts" aria-label="Priority components"><div><dt>Exposure</dt><dd>+{priority.impact}</dd></div><div><dt>Urgency</dt><dd>+{priority.urgency}</dd></div><div><dt>Evidence</dt><dd>+{priority.confidence}</dd></div><div><dt>Business focus</dt><dd>+{priority.goal}</dd></div></dl>
      {item.last && <p className="sig-last-note"><strong>Last decision:</strong> {states[item.last.status]} · {enDate(item.last.at)}. {item.last.note}</p>}
      <div className="sig-actions">{href ? <Link href={href} prefetch={false} className="en-btn en-btn-sm en-btn-plain">Open source <span lang="tr">(Türkçe)</span> <ArrowUpRight size={14} aria-hidden="true" /></Link> : (task.source.type === "guard" || task.source.type === "recovery" || task.source.type === "runway") && <button type="button" className="en-btn en-btn-sm en-btn-plain" onClick={() => openSource(task.source)}>{task.source.type === "guard" ? "Open campaign" : task.source.type === "runway" ? "Open cash plan" : "Open evidence"}<ArrowRight size={14} aria-hidden="true" /></button>}
        {priorReview && <button type="button" className="en-btn en-btn-sm en-btn-plain" onClick={() => openSource(priorReview)}>Open last decision’s payout review <ArrowRight size={14} aria-hidden="true" /></button>}
        {item.revision > 0 && <button type="button" className="en-btn en-btn-sm en-btn-plain" aria-controls={historyId} onClick={(e) => openHistory(item, e.currentTarget)}><History size={14} aria-hidden="true" /> Decision history</button>}
        {options.map((option) => <button key={option} type="button" aria-pressed={action === option} disabled={busy || working} className="en-btn en-btn-sm en-btn-plain" onClick={() => { setAction(action === option ? null : option); setFailure(""); setNote(""); setUntil(item.until ?? addDays(data.today, 1)); }}>{commands[option]}</button>)}</div>
      {action && <form className="sig-task-form" onSubmit={apply} aria-label={`${commands[action]} ${task.subject}`}>
        {action === "snoozed" && <label htmlFor={`${id}-due`}>Show again on (UTC)<input id={`${id}-due`} type="date" required min={addDays(data.today, 1)} max={addDays(data.today, 90)} value={until} onChange={(e) => setUntil(e.target.value)} disabled={working || busy} /></label>}
        <label htmlFor={`${id}-note`}>{action === "done" ? "Outcome note" : "Reason"}<input id={`${id}-note`} value={note} onChange={(e) => setNote(e.target.value)} minLength={4} maxLength={320} required placeholder="Record the check or reason, without personal data" disabled={working || busy} /></label>
        <button type="submit" className="en-btn en-btn-sm en-btn-green" disabled={working || busy}><Check size={15} aria-hidden="true" /> Save decision</button></form>}
      {failure && <p role="alert" className="sig-note sig-rose">{failure}</p>}
    </div></details>;
}

export function DailyView({ data, query, update, busy, owner, save, openSource, history, agenda, go }: { data: CommandDesk; query: DeskQuery; update: (pick: DeskQuery) => void; busy: boolean; owner?: string; save: (edit: DeskEdit) => Promise<void>; openSource: (source: TaskSource) => void; history: TaskHistoryTransport; agenda: AgendaTransport; go: (type: "recovery" | "guard" | "runway") => void }) {
  const [picked, setPicked] = useState<{ scope: TaskHistoryScope; subject: string } | null>(null);
  const historyId = useId(), trigger = useRef<HTMLButtonElement | null>(null);
  const heading = useRef<HTMLHeadingElement>(null), historyHeading = useRef<HTMLHeadingElement>(null);
  const [agendaOpen, setAgendaOpen] = useState(false);
  const agendaTrigger = useRef<HTMLButtonElement>(null), restoreAgendaTrigger = useRef(false);
  useEffect(() => {
    if (!agendaOpen && restoreAgendaTrigger.current) { restoreAgendaTrigger.current = false; agendaTrigger.current?.focus(); }
  }, [agendaOpen]);
  function openAgenda() { setPicked(null); trigger.current = null; setAgendaOpen(true); }
  function closeAgenda() { restoreAgendaTrigger.current = true; setAgendaOpen(false); }
  const openHistory: OpenHistory = ({ task, revision }, origin) => {
    trigger.current = origin;
    if (picked?.scope.key === task.key && picked.scope.through === revision) { historyHeading.current?.focus(); return; }
    setPicked({ scope: { key: task.key, through: revision }, subject: task.subject });
  };
  function closeHistory() {
    setPicked(null);
    const origin = trigger.current; trigger.current = null;
    if (origin?.isConnected && origin.closest("details")?.open) origin.focus();
    else heading.current?.focus();
  }
  return <section aria-labelledby="daily-heading" className="sig-view">
    <div className="sig-section-head"><div><p className="en-kicker">01 / DAILY COMMAND</p><h2 id="daily-heading" ref={heading} tabIndex={-1}>Today’s priorities</h2><p>Work the items that matter, then record what you did. Task decisions don’t change the ledger.</p></div>
      <div className="sig-daily-controls" hidden={agendaOpen}><div className="sig-field"><label htmlFor="business-goal">Business focus</label><select id="business-goal" value={query.focus} onChange={(e) => update({ ...query, focus: e.target.value as DeskQuery["focus"], taskPage: 1 })}>{focuses.map((g) => <option value={g} key={g}>{goals[g]}</option>)}</select></div>
        <button type="button" className="en-btn en-btn-plain en-btn-sm" ref={agendaTrigger} onClick={openAgenda}><CalendarDays size={15} aria-hidden="true" /> Follow-up agenda</button></div></div>
    {agendaOpen && <FollowUpAgenda transport={agenda} back={closeAgenda} owner={owner} openSource={openSource} />}
    {picked && <TaskHistoryPanel key={`${picked.scope.key}:${picked.scope.through}`} id={historyId} heading={historyHeading} scope={picked.scope} subject={picked.subject} owner={owner} transport={history} close={closeHistory} openSource={openSource} />}
    <div className={agendaOpen ? undefined : "sig-daily-grid"} hidden={agendaOpen}><div className="sig-queue"><div className="sig-queue-head"><div className="sig-switch" role="group" aria-label="Task status">{taskFilters.map((state) => <button type="button" key={state} aria-pressed={query.taskFilter === state} onClick={() => update({ ...query, taskFilter: state, taskPage: 1 })}>{filters[state]} <span>{data.counts[state]}</span></button>)}</div></div>
      {data.tasks.items.length ? <div className="sig-task-list">{data.tasks.items.map((item) => <TaskCard key={`${item.task.key}:${item.revision}:${item.fingerprint}`} item={item} data={data} owner={owner} busy={busy} save={save} openSource={openSource} openHistory={openHistory} historyId={item.task.key === picked?.scope.key && item.revision === picked.scope.through ? historyId : undefined} />)}</div>
        : <div className="sig-empty"><ClipboardList size={25} aria-hidden="true" /><h3>{query.taskFilter === "inbox" ? "No open follow-ups here" : query.taskFilter === "snoozed" ? "No snoozed tasks" : "No closed decisions"}</h3><p>{query.taskFilter === "inbox" ? "A quiet list does not mean the books are complete. Import source records or check a campaign to create a follow-up." : "Task decisions will appear here as you make them."}</p></div>}
      <Pager view={data.tasks} change={(taskPage) => update({ ...query, taskPage })} busy={busy} label="Task pages" />
    </div><aside className="sig-daily-aside"><div className="sig-side-card sig-side-accent"><Wallet size={22} aria-hidden="true" /><h3>{data.recoveryTotals.cases} payout {data.recoveryTotals.cases === 1 ? "review" : "reviews"}</h3><p>Compare expected, statement and bank evidence separately.</p><button type="button" className="en-text-link" onClick={() => go("recovery")}>Open Money Recovery <ArrowRight size={15} aria-hidden="true" /></button></div>
      <div className="sig-side-card"><ShieldCheck size={22} aria-hidden="true" /><h3>Before the next campaign</h3><p>Price changes are scenarios, not live updates. Pin a risky scenario here for review.</p><button type="button" className="en-text-link" onClick={() => go("guard")}>Run Profit Guard <ArrowRight size={15} aria-hidden="true" /></button></div>
      <div className="sig-side-card"><ChartNoAxesCombined size={20} aria-hidden="true" /><h3>Cash Runway</h3><p>{data.runway?.status === "current" ? data.runway.firstBelow ? `Tracked plan: first modeled breach ${enDate(data.runway.firstBelow)}.` : "Tracked plan: no buffer breach in the entered assumptions." : data.runway ? "The tracked cash plan needs a fresh basis." : "Forecast cash with your closing balance and dated items."}</p><button type="button" className="en-text-link" onClick={() => go("runway")}>Open Cash Runway <ArrowRight size={15} aria-hidden="true" /></button></div>
      <div className="sig-sources"><strong>Source coverage</strong><ul><li>Ledger {data.head ? `v${data.head} · ${data.to ? enDate(data.to) : "no dated movements"}` : "not imported"}</li><li>Stock plan · {data.stock === "ready" ? "saved model in range" : data.stock === "stale" ? "refresh required" : "no saved plan"}</li><li>Purchases · {data.purchaseCount ? `${data.purchaseCount} orders overdue` : "no overdue records found"}</li></ul><p>Ranking adds urgency, evidence quality, monetary exposure and the selected focus. Blank sources never imply zero risk.</p></div></aside></div>
  </section>;
}
