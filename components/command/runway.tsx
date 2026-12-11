"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { ArrowRight, CalendarClock, FlaskConical, GitCompareArrows, Pin, Plus, RefreshCw, Save, ShieldCheck } from "lucide-react";
import { readSchedule, scheduleFileFromLines } from "@/lib/cash/input";
import { maxScheduleBytes, type CashPreview, type CashReport, type ScheduleFile } from "@/lib/cash/model";
import { addDays } from "@/lib/commerce";
import { enDate, enMoney } from "@/lib/customer";
import { paymentTimingSchedule, type PaymentDateMove } from "@/lib/command/payment-timing";
import { inlineScheduleLimit, quickSchedule, runwaySettings, runwayStatus, type RunwayFields, type RunwayInput, type RunwayPick, type RunwayTransport, type RunwayView, type ScheduleDraft } from "@/lib/command/runway";
import { RunwayCompare, type RunwayCompareExample } from "./runway-compare";
import { RunwayEditor } from "./runway-editor";
import { RunwayReport } from "./runway-report";
import { err } from "./ui";

const freshFields = (today: string): RunwayFields => ({ asOf: addDays(today, -1), opening: "", floor: "", horizon: 30, delay: 7, rate: 75 });
export type RunwayExample = { fields: RunwayFields; items: ScheduleDraft[]; comparison: RunwayCompareExample };
type Props = { transport: RunwayTransport; today: string; head: number; owner?: string; sample?: RunwayExample; pick?: RunwayPick; updated: () => void; goDaily: () => void };

export function CashRunway({ transport, today, head, owner, sample, pick, updated, goDaily }: Props) {
  const synthetic = !!sample;
  const [selected, select] = useState<string | null>(pick?.id ?? null), [view, setView] = useState<RunwayView | null>(null);
  const [stamp, setStamp] = useState(0), [loading, setLoading] = useState(true), [working, setWorking] = useState(false);
  const [failure, setFailure] = useState(""), [readFailure, setReadFailure] = useState(""), [message, setMessage] = useState("");
  const [editor, setEditor] = useState<boolean | null>(null), [draft, setDraft] = useState<{ input: RunwayInput; preview: CashPreview } | null>(null);
  const [fields, setFields] = useState(() => sample?.fields ?? freshFields(today));
  const [rows, setRows] = useState<ScheduleDraft[]>(sample?.items ?? []), [file, setFile] = useState<{ file: ScheduleFile; count: number } | null>(null);
  const [agreed, setAgreed] = useState(false), [comparison, setComparison] = useState<"saved" | "example" | null>(null);
  const heading = useRef<HTMLHeadingElement>(null), compareTrigger = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!comparison && compareTrigger.current) {
      const button = compareTrigger.current; compareTrigger.current = null;
      (button.isConnected && !button.disabled ? button : heading.current)?.focus();
    }
  }, [comparison]);
  const action = useRef<AbortController | null>(null), sequence = useRef(0);
  const editorTitle = useRef<HTMLHeadingElement>(null), focusEditor = useRef(false);
  useEffect(() => {
    if (focusEditor.current) { focusEditor.current = false; editorTitle.current?.focus(); }
  }, [fields]);
  useEffect(() => () => action.current?.abort(), []);
  useEffect(() => {
    const c = new AbortController(); setLoading(true); setReadFailure("");
    transport.read(selected, c.signal).then((result) => { if (!c.signal.aborted) setView(result); })
      .catch((error) => { if (!c.signal.aborted) setReadFailure(err(error)); })
      .finally(() => { if (!c.signal.aborted) setLoading(false); });
    return () => c.abort();
  }, [head, today, selected, stamp, transport]);
  function dirty() { setDraft(null); setAgreed(false); setFailure(""); setMessage(""); }
  function reload() { setLoading(true); setStamp((n) => n + 1); }
  function openSaved(id: string) { dirty(); setEditor(false); if (selected !== id) { setLoading(true); select(id); } else reload(); }
  function start(useSample = false) {
    dirty(); setEditor(true); setFields(useSample && sample ? sample.fields : freshFields(view?.today ?? today));
    setRows(useSample && sample ? sample.items : []); setFile(null);
  }
  function copy(report: CashReport, move?: PaymentDateMove) {
    if (!view || busy || (move && runwayStatus(report, latestHead, view.inventory, view.today) !== "current")) return;
    const { settings, purchase } = report;
    try {
      const lines = move ? paymentTimingSchedule(report, view.today, move) : report.rows.flatMap(({ line }) => line.kind === "purchase" ? [] : [line]);
      const inline = lines.length <= inlineScheduleLimit;
      const file = inline ? null : { file: scheduleFileFromLines(lines), count: lines.length };
      if (file && new TextEncoder().encode(file.file.csv).length > maxScheduleBytes) throw new Error("The copied schedule exceeds 320 KB. Review and shorten the original schedule before copying it.");
      dirty(); setEditor(true); focusEditor.current = true;
      setFields({ ...settings, opening: (settings.opening / 100).toFixed(2), floor: (settings.floor / 100).toFixed(2) });
      setFile(file);
      setRows(inline ? lines.map((line): ScheduleDraft => ({
        id: line.id, due: line.due, amount: (line.amount / 100).toFixed(2), label: line.label,
        kind: line.kind === "payout" || line.kind === "payment" ? line.kind : line.confidence,
        channel: line.kind === "payout" ? line.channel : "Trendyol", batch: line.kind === "payout" ? line.batch : "",
      })) : []);
      setMessage(move ? `Proposed date ${enDate(move.to)} copied to the draft. Confirm the still-open items and calculate again before saving. Your saved plans and tracking are unchanged.` :
        purchase ? "Schedule copied without the linked stock-plan payment. Recheck it and include an open payment only if it still applies." :
        "Copied the saved plan’s assumptions. Verify the opening date, balance and open items again before calculating.");
    } catch (error) { setFailure(err(error)); }
  }
  async function run(task: (signal: AbortSignal) => Promise<void>) {
    if (action.current || loading || readFailure) return;
    const c = new AbortController(); action.current = c; setWorking(true); setFailure(""); setMessage("");
    try { await task(c.signal); }
    catch (error) { if (!c.signal.aborted) { setFailure(err(error)); if (typeof error === "object" && error && "status" in error && error.status === 409) reload(); } }
    finally { if (action.current === c) action.current = null; if (!c.signal.aborted) setWorking(false); }
  }
  function chooseFile(next?: File) {
    if (!next || synthetic) return;
    void run(async (signal) => {
      if (!/\.csv$/i.test(next.name) || next.size > maxScheduleBytes) throw new Error("Choose a schedule CSV up to 320 KB.");
      const bytes = await next.arrayBuffer();
      if (signal.aborted) return;
      try {
        const csv = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
        const parsed = readSchedule({ name: next.name, csv });
        dirty(); setRows([]); setFile({ file: parsed.file!, count: parsed.lines.length });
      } catch (error) {
        const row = err(error).match(/ · kayıt (\d+)/)?.[1];
        throw new Error(row ? `Invalid schedule record ${row}. Check the date, amount, kind and required references.` : "That CSV couldn't be read. Use the exact UTF-8 schedule template.");
      }
    });
  }
  function calculate(event: FormEvent) {
    event.preventDefault(); if (!view || !agreed) return;
    void run(async (signal) => {
      setDraft(null);
      const input = { version: view.ledgerVersion, settings: runwaySettings(fields, view.today), file: file?.file ?? quickSchedule(rows) };
      const preview = await transport.preview(input, signal);
      if (!signal.aborted) { setDraft({ input, preview }); setMessage("Forecast calculated. Nothing has been saved or tracked."); }
    });
  }
  const latestHead = Math.max(view?.ledgerVersion ?? 0, head);
  function save() {
    if (!draft || !view || !agreed || draft.input.version !== latestHead) return;
    void run(async (signal) => {
      const result = await transport.save(draft.input, draft.preview.digest, signal);
      if (!signal.aborted) {
        openSaved(result.calendar.receipt.id);
        setMessage(result.duplicate ? "This exact plan was already saved. Tracking has not changed." : "Plan saved as a fixed snapshot. Tracking has not started.");
      }
    });
  }
  function track(id: string | null) {
    if (!view) return;
    void run(async (signal) => {
      const focus = await transport.track(id, view.focus.revision, signal);
      if (!signal.aborted) {
        setView((prev) => prev ? { ...prev, focus } : prev);
        setMessage(id ? "Tracking started. Any buffer risk and excluded payouts are now in Daily Command." : "Tracking stopped. The saved snapshot is unchanged.");
        updated(); reload();
      }
    });
  }
  const busy = loading || working || !!readFailure;
  const editing = editor ?? !view?.selected;
  const saved = editing ? undefined : view?.selected ?? undefined;
  const report = editing ? draft?.preview.report : saved?.report;
  const status = report && view ? runwayStatus(report, latestHead, view.inventory, view.today) : null;
  const tracked = !!saved && saved.receipt.id === view?.focus.id;
  const draftChanged = !!draft && (draft.input.version !== latestHead);
  const reportKey = saved?.receipt.id ?? draft?.preview.digest;
  return <section className="sig-view runway-view" aria-labelledby="cash-runway-heading">
    <div className="sig-section-head"><div><p className="en-kicker">04 / LIQUIDITY PLANNING</p><h2 id="cash-runway-heading" ref={heading} tabIndex={-1}>Cash Runway</h2><p>Find the day your cash buffer could run short, and see which receipts and payments drive it.</p></div><span className="en-chip"><ShieldCheck size={14} aria-hidden="true" /> {synthetic ? "Synthetic assumptions" : "Projection only"}</span></div>
    {comparison === "saved" && view && <RunwayCompare demo={synthetic} receipts={view.history} read={transport.read} back={() => setComparison(null)} />}
    {comparison === "example" && sample && <RunwayCompare demo example={sample.comparison} back={() => setComparison(null)} />}
    <div className="runway-main" hidden={!!comparison}>
      {view && <div className="sig-panel runway-toolbar"><div className="sig-field"><label htmlFor="runway-history">Saved scenarios</label><select id="runway-history" value={saved?.receipt.id ?? ""} disabled={busy} onChange={(e) => e.target.value ? openSaved(e.target.value) : start()}><option value="">{view.history.length ? "New forecast" : "No saved plans yet"}</option>{view.history.map((r) => <option value={r.id} key={r.id}>{enDate(r.asOf)} · {enMoney(r.stressMin)} stress low · {r.id === view.focus.id ? "Tracked" : `v${r.version}`} · {r.id.slice(0, 8)}</option>)}</select></div><div className="sig-actions">
        <button type="button" className="en-btn en-btn-sm en-btn-plain" disabled={busy} onClick={() => start()}><Plus size={14} aria-hidden="true" /> New forecast</button>
        {view.focus.id && !tracked && <button type="button" className="en-btn en-btn-sm en-btn-plain" disabled={busy} onClick={() => openSaved(view.focus.id!)}><Pin size={14} aria-hidden="true" /> Open tracked plan</button>}
        <button type="button" className="en-btn en-btn-sm en-btn-plain" disabled={loading || working} onClick={reload}><RefreshCw size={14} aria-hidden="true" /> Refresh cash sources</button>
        <button type="button" className="en-btn en-btn-sm en-btn-plain" disabled={busy || view.history.length < 2} onClick={(e) => { compareTrigger.current = e.currentTarget; setComparison("saved"); }}><GitCompareArrows size={14} aria-hidden="true" /> Compare saved plans</button>
        {sample && <button type="button" className="en-btn en-btn-sm en-btn-plain" disabled={busy} onClick={(e) => { compareTrigger.current = e.currentTarget; setComparison("example"); }}><FlaskConical size={14} aria-hidden="true" /> Try example comparison</button>}
      </div>{view.history.length < 2 && <p className="sig-quiet runway-compare-entry-note">Save two scenarios to compare them. Neither plan needs to be tracked.</p>}</div>}
      {loading && <p className="sig-note" role="status">Reading cash plans…</p>}
      {readFailure && <div className="sig-note sig-rose" role="alert">{readFailure} <button type="button" className="en-btn en-btn-sm en-btn-plain" onClick={reload}>Retry cash plans</button></div>}
      {failure && <p className="sig-note sig-rose" role="alert">{failure}</p>}
      {message && <p className="sig-note" role="status">{message}</p>}
      {view && <div className={editing ? "runway-grid" : "runway-saved-grid"} aria-busy={working || loading}>
        {editing ? <RunwayEditor titleRef={editorTitle} fields={fields} setFields={(next) => { dirty(); setFields(next); }} today={view.today} busy={busy} demo={synthetic} rows={rows} file={file} agreed={agreed} consent={setAgreed}
          add={() => {
            dirty(); let id: string;
            do { id = `FLOW-${++sequence.current}`; } while (rows.some((r) => r.id === id));
            setRows([...rows, { id, amount: "", due: "", label: "", kind: "payment", channel: "Trendyol", batch: "" }]);
          }}
          edit={(id, next) => { dirty(); setRows((items) => items.map((item) => item.id === id ? { ...item, ...next } : item)); }} remove={(id) => { dirty(); setRows((items) => items.filter((r) => r.id !== id)); }}
          selectFile={chooseFile} removeFile={() => { dirty(); setFile(null); }} calculate={calculate} loadSample={() => start(true)} /> : saved && <aside className="sig-panel runway-saved-actions"><p className="en-kicker">02 / SAVED PLAN</p><h3>{tracked ? "Tracking this plan" : "Saved, not tracked"}</h3>
          <p className="sig-quiet">Tracking uses this snapshot for Daily Command. It replaces the active cash plan, including in the Turkish Operations desk. It does not post a payment.</p>
          <button type="button" className={`en-btn ${tracked ? "en-btn-plain" : "en-btn-green"}`} disabled={busy || (!tracked && status !== "current")} onClick={() => track(tracked ? null : saved.receipt.id)}><Pin size={16} aria-hidden="true" /> {tracked ? "Stop tracking" : "Track in Daily Command"}</button>
          <button type="button" className="en-btn en-btn-plain" disabled={busy} onClick={() => copy(saved.report)}>Edit a copy</button>
          <button type="button" className="en-btn en-btn-plain" onClick={goDaily}>Go to Daily Command <ArrowRight size={15} aria-hidden="true" /></button>
        </aside>}
        <div className="runway-output">
          {report && status ? <RunwayReport key={reportKey} report={report} saved={saved} status={status} owner={owner} synthetic={synthetic} today={view.today} busy={busy} useTimingDraft={(move) => copy(report, move)} pick={saved && pick?.id === saved.receipt.id ? pick : undefined} /> : <div className="sig-panel sig-empty runway-placeholder"><CalendarClock size={26} aria-hidden="true" /><h3>Forecast before committing cash</h3><p>Enter an opening balance and dated items. Review the first day below your minimum cash buffer in both tracks.</p></div>}
          {draft && <div className="sig-panel runway-save"><div><strong>Keep this reviewed scenario</strong><p className="sig-quiet">Saving keeps the inputs and outcome together. It does not create a task until you start tracking.</p>{draftChanged && <p className="sig-note sig-amber">Ledger version changed. Calculate against the new basis before saving.</p>}</div><button type="button" className="en-btn en-btn-green" disabled={busy || draftChanged || !agreed} onClick={save}><Save size={16} aria-hidden="true" /> Save reviewed scenario</button></div>}
        </div>
      </div>}
    </div>
  </section>;
}
