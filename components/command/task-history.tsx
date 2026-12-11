"use client";

import { useEffect, useRef, useState, type RefObject } from "react";
import Link from "next/link";
import { ArrowLeft, ArrowUpRight, Download, History, RefreshCw } from "lucide-react";
import { customerChannels, enDate } from "@/lib/customer";
import type { HistoryDecision, TaskHistory, TaskHistoryScope, TaskHistoryTransport } from "@/lib/command/history";
import type { TaskSource, TaskState } from "@/lib/command/model";
import { downloadText, err, Pager, sourceHref } from "./ui";

const recorded: Record<TaskState, string> = { open: "Open", snoozed: "Snoozed", done: "Done", dismissed: "Dismissed" };
const basisLabels = { first: "First saved basis", unchanged: "Same basis", changed: "Basis changed" };
const dateTime = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "medium", timeZone: "UTC" });
function describeSource(source: TaskSource, privateMode: boolean) {
  if (source.type === "recovery") return `Payout evidence · ledger v${source.version} through ${enDate(source.to)}`;
  if (source.type === "guard") {
    const { version, sku, channel, costSource } = source.position;
    return `Campaign model · ${sku} · ${customerChannels[channel]} · ledger v${version} · ${costSource === "ledger" ? "recorded cost" : "manual cost"}`;
  }
  if (source.type === "cost") return `Product cost · ledger v${source.version} · ${enDate(source.from)} to ${enDate(source.to)}`;
  if (source.type === "purchase") return `Purchase register · revision ${source.revision} · ${source.sku}`;
  if (source.type === "stock") return `${privateMode ? "Saved" : "Synthetic"} stock plan · ${source.sku} · model`;
  return `Saved cash plan · ${source.day ? `${enDate(source.day)} · ` : ""}model`;
}
function HistoryRow({ entry, owner, openSource }: { entry: HistoryDecision; owner?: string; openSource: (source: TaskSource) => void }) {
  const { task, revision, status, until, note, at, evidence } = entry;
  const href = sourceHref(task.source, owner), { type } = task.source;
  const action = type === "recovery" ? "Open recorded payout" : type === "guard" ? "Open pinned campaign" : type === "runway" ? "Open saved cash plan" : null;
  return <li className="sig-history-entry">
    <div className="sig-history-revision"><span>REVISION</span><strong>{revision}</strong></div>
    <div className="sig-history-entry-copy">
      <div className="sig-history-entry-head"><div><h4>{recorded[status]}</h4><time dateTime={at}>{dateTime.format(new Date(at))} UTC</time></div><span className={`en-chip ${evidence === "changed" ? "sig-history-changed" : ""}`}>{basisLabels[evidence]}</span></div>
      <p className="sig-history-note">{note}</p>
      {until && <p className="sig-quiet">Snooze date recorded: <time dateTime={until}>{enDate(until)}</time> UTC</p>}
      <div className="sig-history-source"><div><strong>{task.title}</strong><p>{describeSource(task.source, !!owner)}</p></div>
        {href ? <Link href={href} prefetch={false} className="en-btn en-btn-sm en-btn-plain">Open source <span lang="tr">(Türkçe)</span><ArrowUpRight size={13} aria-hidden="true" /></Link>
          : action && <button type="button" className="en-btn en-btn-sm en-btn-plain" onClick={() => openSource(task.source)}>{action}<ArrowUpRight size={13} aria-hidden="true" /></button>}
      </div>
    </div>
  </li>;
}

type Props = { id: string; heading: RefObject<HTMLHeadingElement | null>; scope: TaskHistoryScope; subject: string; owner?: string; transport: TaskHistoryTransport; close: () => void; openSource: (source: TaskSource) => void };
export function TaskHistoryPanel({ id, heading, scope, subject, owner, transport, close, openSource }: Props) {
  const [request, setRequest] = useState({ page: 1, retry: 0 });
  const [result, setResult] = useState<TaskHistory | null>(null), [loading, setLoading] = useState(true), [failure, setFailure] = useState("");
  const [exporting, setExporting] = useState(false), [exportError, setExportError] = useState("");
  const downloadRequest = useRef<AbortController | null>(null);
  const { key, through } = scope;
  useEffect(() => { heading.current?.focus(); return () => downloadRequest.current?.abort(); }, [heading]);
  useEffect(() => {
    const controller = new AbortController();
    transport.read({ key, through, page: request.page }, controller.signal)
      .then((value) => { if (!controller.signal.aborted) setResult(value); })
      .catch((cause) => { if (!controller.signal.aborted) setFailure(err(cause)); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [key, through, request, transport]);
  function read(page: number) {
    setLoading(true); setFailure(""); setExportError("");
    setRequest((p) => ({ page, retry: p.retry + 1 }));
  }
  async function exportHistory() {
    if (!result || loading || downloadRequest.current) return;
    const controller = new AbortController(); downloadRequest.current = controller;
    setExporting(true); setExportError("");
    try {
      const csv = await transport.csv(result.scope, controller.signal);
      if (!controller.signal.aborted) downloadText(`meridian-task-history-${result.mode}-${key.replaceAll(":", "-")}-r${through}.csv`, csv, "text/csv;charset=utf-8");
    } catch (cause) { if (!controller.signal.aborted) setExportError(err(cause)); }
    finally { if (downloadRequest.current === controller) downloadRequest.current = null; if (!controller.signal.aborted) setExporting(false); }
  }
  return <section className="sig-panel sig-history" id={id} aria-labelledby={`${id}-heading`}>
    <div className="sig-history-head"><div className="sig-history-title"><span className="sig-history-icon"><History size={23} aria-hidden="true" /></span><div><p className="en-kicker">DAILY COMMAND / READ-ONLY JOURNAL</p><h3 id={`${id}-heading`} ref={heading} tabIndex={-1}>Decision history</h3><p>{result?.subject ?? subject}</p></div></div><button className="en-btn en-btn-sm en-btn-plain" type="button" onClick={close}><ArrowLeft size={15} aria-hidden="true" /> Back to tasks</button></div>
    <p className="sig-quiet">Fixed through revision {through}. This is the saved journal, not the current task status. New evidence or an elapsed snooze can reopen a live task without creating a decision.</p>
    {loading && <p className="sig-note" role="status">Reading saved decisions…</p>}
    {failure && <div className="sig-history-failure"><p role="alert" className="sig-note sig-rose">{failure}{result && " The last loaded page is shown below."}</p><button type="button" className="en-btn en-btn-sm en-btn-plain" onClick={() => read(request.page)}><RefreshCw size={14} aria-hidden="true" /> Retry history</button></div>}
    {result && <div className="sig-history-report" aria-busy={loading}>
      <dl className="sig-history-metrics"><div><dt>Saved through</dt><dd>Revision {result.scope.through}</dd></div><div><dt>Last recorded status</dt><dd>{recorded[result.recordedStatus]}</dd></div><div><dt>Basis changes</dt><dd>{result.basisChanges}</dd></div></dl>
      <div className="sig-history-list-head"><div><h4>{result.title}</h4><p className="sig-quiet">{result.decisions.count} saved {result.decisions.count === 1 ? "decision" : "decisions"} · newest first</p></div><span className="en-chip">{result.mode === "synthetic" ? "Synthetic journal" : "Private journal"}</span></div>
      <ul className="sig-history-entries" aria-label="Recorded task revisions">{result.decisions.items.map((entry) => <HistoryRow key={entry.revision} entry={entry} owner={owner} openSource={openSource} />)}</ul>
      <Pager view={result.decisions} label="Decision history pages" busy={loading || exporting} change={read} />
      <p className="sig-quiet">Basis labels compare the task fingerprint with the previous saved decision, not every intervening import. Notes are recorded explanations, not proof of payment or recovery.</p>
      <div className="sig-actions"><button type="button" className="en-btn en-btn-green en-btn-sm" disabled={loading || exporting} onClick={exportHistory}><Download size={15} aria-hidden="true" /> {exporting ? "Preparing CSV…" : "Download history CSV"}</button></div>
      {exportError && <p role="alert" className="sig-note sig-rose">{exportError}</p>}
      {result.mode === "private" && <p className="sig-quiet">This file includes saved notes and source references. Review it before sharing.</p>}
    </div>}
  </section>;
}
