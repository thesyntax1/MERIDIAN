"use client";

import { useEffect, useId, useRef, useState } from "react";
import Link from "next/link";
import { ArrowLeft, ArrowRight, ArrowUpRight, CalendarDays, CalendarPlus, RefreshCw } from "lucide-react";
import { agendaDefault, agendaFilters, agendaWindows, type AgendaDays, type AgendaFilter, type AgendaPick, type AgendaRow, type AgendaTransport, type AgendaView } from "@/lib/command/agenda";
import type { TaskSource } from "@/lib/command/model";
import { enDate, enInt } from "@/lib/customer";
import { downloadText, err, Pager, sourceHref } from "./ui";

const filters: Record<AgendaFilter, string> = { all: "All dates", past: "Past dates", today: "Today", future: "Upcoming", returns: "Snooze returns" };
const dateLabels = { snooze: "Snooze return", stock: "Modeled stock shortage", purchase: "Recorded arrival date", runway: "Modeled cash breach", source: "Source date" };

function AgendaEntry({ row, today, owner, openSource }: { row: AgendaRow; today: string; owner?: string; openSource: (source: TaskSource) => void }) {
  const { day, dateKind, source, underlying, title, subject, next, changed } = row;
  const href = sourceHref(source, owner);
  const open = source.type === "recovery" ? "Open evidence" : source.type === "guard" ? "Open campaign" : source.type === "runway" ? "Open cash plan" : null;
  const modeled = dateKind === "stock" || dateKind === "runway";
  return <li className="sig-agenda-entry">
    <div className="sig-agenda-date"><span>{day < today ? "Past date" : day === today ? "Today" : "Upcoming"}</span><time dateTime={day}>{enDate(day)}</time></div>
    <div className="sig-agenda-entry-copy">
      <div className="sig-agenda-row-tags"><span className={`en-chip ${modeled ? "sig-agenda-model" : dateKind === "snooze" ? "sig-agenda-return" : ""}`}>{dateLabels[dateKind]}</span>{changed && <span className="en-chip sig-agenda-model">Evidence changed</span>}</div>
      <h4>{title}</h4><p>{subject}</p><p><strong>Next check:</strong> {next}</p>
      {underlying && <p className="sig-quiet">{dateLabels[underlying.dateKind]}: <time dateTime={underlying.day}>{enDate(underlying.day)}</time>. The task returns on the snooze date above.</p>}
    </div>
    {href ? <Link href={href} prefetch={false} className="en-btn en-btn-plain en-btn-sm">Open source <span lang="tr">(Türkçe)</span><ArrowUpRight size={14} aria-hidden="true" /></Link>
      : open && <button type="button" onClick={() => openSource(source)} className="en-btn en-btn-plain en-btn-sm">{open}<ArrowRight size={14} aria-hidden="true" /></button>}
  </li>;
}

const choose = (days: AgendaDays = agendaDefault, filter: AgendaFilter = "all"): AgendaPick => ({ days, filter, stamp: null, page: 1 });
type Props = { transport: AgendaTransport; back: () => void; owner?: string; openSource: (source: TaskSource) => void };
export function FollowUpAgenda({ transport, back, owner, openSource }: Props) {
  const id = useId(), heading = useRef<HTMLHeadingElement>(null);
  const [request, setRequest] = useState(() => choose()), [result, setResult] = useState<AgendaView | null>(null);
  const [loading, setLoading] = useState(true), [readingError, setReadingError] = useState(""), [exportError, setExportError] = useState("");
  const [exporting, setExporting] = useState(false), exportRequest = useRef<AbortController | null>(null);
  useEffect(() => { heading.current?.focus(); return () => exportRequest.current?.abort(); }, []);
  useEffect(() => {
    const controller = new AbortController();
    transport.read(request, controller.signal)
      .then((next) => { if (!controller.signal.aborted) setResult(next); })
      .catch((error) => { if (!controller.signal.aborted) setReadingError(err(error)); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [request, transport]);
  function read(next: AgendaPick, clear = false) {
    if (loading || exporting) return;
    setReadingError(""); setExportError(""); setLoading(true);
    if (clear) setResult(null);
    setRequest(next);
  }
  async function exportDates() {
    if (!result || loading || readingError || exportError || !result.counts.returns || exportRequest.current) return;
    const controller = new AbortController(); exportRequest.current = controller; setExporting(true);
    try {
      const ics = await transport.calendar(result.scope, controller.signal);
      if (!controller.signal.aborted) downloadText(`meridian-follow-ups-${result.mode}-${result.today}-${result.scope.days}d.ics`, ics, "text/calendar;charset=utf-8");
    } catch (error) { if (!controller.signal.aborted) setExportError(err(error)); }
    finally { if (exportRequest.current === controller) exportRequest.current = null; if (!controller.signal.aborted) setExporting(false); }
  }
  const disabled = loading || exporting, error = readingError || exportError;
  const changeFilter = (filter: AgendaFilter) => { if (result && filter !== result.filter) read({ ...result.scope, filter, page: 1 }); };
  return <section className="sig-panel sig-agenda" aria-labelledby={`${id}-heading`}>
    <div className="sig-agenda-head"><div className="sig-agenda-title"><span className="sig-agenda-icon"><CalendarDays size={22} aria-hidden="true" /></span><div><p className="en-kicker">DAILY COMMAND / DATED TASKS</p><h3 ref={heading} id={`${id}-heading`} tabIndex={-1}>Follow-up agenda</h3><p>See what comes back from snooze and what has a date in the underlying source.</p></div></div><button type="button" className="en-btn en-btn-plain en-btn-sm" onClick={back}><ArrowLeft size={15} aria-hidden="true" /> Back to tasks</button></div>
    <div className="sig-agenda-tools"><div className="sig-field"><label htmlFor={`${id}-days`}>Agenda horizon</label><select id={`${id}-days`} value={request.days} disabled={disabled} onChange={(e) => read(choose(Number(e.target.value) as AgendaDays, request.filter), true)}>{agendaWindows.map((days) => <option value={days} key={days}>Next {days} days</option>)}</select></div>
      <button type="button" className="en-btn en-btn-plain en-btn-sm" disabled={disabled} onClick={() => read(choose(request.days, request.filter), true)}><RefreshCw size={14} aria-hidden="true" /> Refresh agenda</button>
      {result && <p className="sig-quiet sig-agenda-scope">As of <time dateTime={result.today}>{enDate(result.today)}</time> UTC · {result.head ? `Ledger v${result.head}` : "No ledger imported"} · Through <time dateTime={result.through}>{enDate(result.through)}</time>, including past dates.</p>}
    </div>
    {loading && <p role="status" className="sig-note">Reading dated follow-ups…</p>}
    {error && <p role="alert" className="sig-note sig-rose">{error}{result && " The last reviewed agenda is shown below. Refresh before using its dates."}</p>}
    <p className="en-sr" role="status">{result && !loading && !error ? `${result.rows.count} dated ${result.rows.count === 1 ? "task" : "tasks"} for ${filters[result.filter].toLowerCase()}.` : ""}</p>
    {result && <div className="sig-agenda-report" aria-busy={loading}>
      <div className="sig-agenda-snapshot"><span className="en-chip">{result.mode === "synthetic" ? "Synthetic agenda" : "Private agenda"}</span><p className="sig-quiet">Source dates can be modeled or historical. They are not appointments or payment instructions.</p></div>
      <div className="sig-switch sig-agenda-filters" role="group" aria-label="Dated follow-up filters">{agendaFilters.map((filter) => <button key={filter} type="button" aria-pressed={result.filter === filter} disabled={disabled || !!error} onClick={() => changeFilter(filter)}>{filters[filter]} <span>{enInt(filter === "all" ? result.counts.past + result.counts.today + result.counts.future : result.counts[filter])}</span></button>)}</div>
      <p className="sig-quiet sig-agenda-coverage">{enInt(result.counts.undated)} without a date · {enInt(result.counts.later)} after this window. Closed and inactive tasks are excluded.</p>
      <div className="sig-agenda-calendar"><div><strong>{enInt(result.counts.returns)} {result.counts.returns === 1 ? "snooze return" : "snooze returns"} for your calendar</strong><p className="sig-quiet">All snooze returns in the selected range, not only the current page or filter. The file contains generic all-day reminders, no task details, and does not sync.</p></div>
        <button type="button" className="en-btn en-btn-green en-btn-sm" disabled={disabled || !!error || !result.counts.returns} onClick={exportDates}><CalendarPlus size={15} aria-hidden="true" /> {exporting ? "Preparing calendar…" : "Download reminders (.ics)"}</button></div>
      {result.rows.items.length ? <ul className="sig-agenda-list" aria-label="Dated follow-ups">{result.rows.items.map((row) => <AgendaEntry key={row.key} row={row} today={result.today} owner={owner} openSource={openSource} />)}</ul> : <div className="sig-empty sig-agenda-empty"><CalendarDays size={24} aria-hidden="true" /><h4>{result.filter === "all" ? "No dated follow-ups in this range" : "No dates match this filter"}</h4><p>{result.filter === "all" ? "Choose another range or snooze a task to give it a return date." : "Choose another filter or return to all dates."}</p></div>}
      <Pager view={result.rows} label="Follow-up agenda pages" busy={disabled || !!error} change={(page) => read({ ...result.scope, filter: result.filter, page })} />
    </div>}
  </section>;
}
