"use client";

import { useState, type FormEvent, type RefObject } from "react";
import { Calculator, Download, FileUp, Plus, Trash2 } from "lucide-react";
import { cashDelays, cashHorizons, cashRates, maxScheduleRows, type ScheduleFile } from "@/lib/cash/model";
import { channels } from "@/lib/commerce";
import { customerChannels } from "@/lib/customer";
import { inlineScheduleLimit, runwayTemplate, type RunwayFields, type ScheduleDraft } from "@/lib/command/runway";
import { downloadText } from "./ui";

const fieldTitles = { asOf: "Opening balance date", opening: "Opening cash (TRY)", floor: "Minimum buffer (TRY)", horizon: "Forecast window", delay: "Stress delay", rate: "Stress receipts" };
const types = { payment: "Payment due", committed: "Committed receipt", expected: "Expected receipt", payout: "Platform payout" };

type Props = {
  titleRef: RefObject<HTMLHeadingElement | null>;
  fields: RunwayFields; setFields: (f: RunwayFields) => void; today: string; busy: boolean; demo: boolean; rows: ScheduleDraft[];
  file: { file: ScheduleFile; count: number } | null; agreed: boolean; consent: (x: boolean) => void;
  add: () => void; edit: (id: string, next: Partial<ScheduleDraft>) => void; remove: (id: string) => void;
  selectFile: (file?: File) => void; removeFile: () => void; calculate: (event: FormEvent) => void; loadSample: () => void;
};
export function RunwayEditor({ titleRef, fields, setFields, today, busy, demo, rows, file, agreed, consent, add, edit, remove, selectFile, removeFile, calculate, loadSample }: Props) {
  const [expanded, show] = useState(false);
  return <form onSubmit={calculate} className="sig-panel runway-editor" aria-label="Cash plan setup">
    <div className="runway-card-head"><div><p className="en-kicker">01 / INPUTS</p><h3 ref={titleRef} tabIndex={-1}>Set the starting point</h3></div>{demo && <button type="button" className="en-btn en-btn-sm en-btn-plain" disabled={busy} onClick={loadSample}>Reset sample inputs</button>}</div>
    <div className="runway-fields">
      <div className="sig-field"><label htmlFor="runway-asOf">{fieldTitles.asOf}</label><input id="runway-asOf" required type="date" min="2000-01-01" max={today} disabled={busy} value={fields.asOf} onChange={(e) => setFields({ ...fields, asOf: e.target.value })} /></div>
      {(["opening", "floor"] as const).map((k) => <div className="sig-field" key={k}><label htmlFor={`runway-${k}`}>{fieldTitles[k]}</label><input id={`runway-${k}`} required maxLength={13} inputMode="decimal" value={fields[k]} onChange={(e) => setFields({ ...fields, [k]: e.target.value })} disabled={busy} placeholder={k === "opening" ? "Enter confirmed balance" : "Enter minimum"} /></div>)}
      {([["horizon", cashHorizons], ["delay", cashDelays], ["rate", cashRates]] as const).map(([k, values]) => <div className="sig-field" key={k}><label htmlFor={`runway-${k}`}>{fieldTitles[k]}</label><select id={`runway-${k}`} disabled={busy} value={fields[k]} onChange={(e) => setFields({ ...fields, [k]: Number(e.target.value) })}>{values.map((v) => <option key={v} value={v}>{v}{k === "rate" ? "%" : " days"}</option>)}</select></div>)}
    </div>
    <p className="sig-quiet">Use your end-of-day bank closing balance, not a sales or profit figure. Keep amounts in TRY. A known zero is allowed; a blank balance is not.</p>
    <div className="runway-schedule">
      <h4>Dated receipts and payments</h4>
      {file ? <div className="runway-file"><FileUp size={17} aria-hidden="true" /><span><strong>{file.file.name}</strong><small>{file.count} schedule rows selected</small></span><button type="button" className="en-btn en-btn-sm en-btn-plain" disabled={busy} onClick={removeFile}>Remove schedule</button></div> : <>
        {rows.length > 0 && <details className="runway-dated" open={expanded} onToggle={(e) => show(e.currentTarget.open)}><summary>Edit {rows.length} dated {rows.length === 1 ? "item" : "items"}</summary><div className="runway-input-rows">{rows.map((r, i) => <fieldset className="runway-dated-row" key={r.id} disabled={busy}><legend>Item {i + 1}</legend><div className="runway-fields">
          <div className="sig-field"><label htmlFor={`${r.id}-kind`}>Item type {i + 1}</label><select id={`${r.id}-kind`} value={r.kind} onChange={(e) => edit(r.id, { kind: e.target.value as ScheduleDraft["kind"] })}>{Object.entries(types).map(([key, text]) => <option key={key} value={key}>{text}</option>)}</select></div>
          <div className="sig-field"><label htmlFor={`${r.id}-due`}>Due date {i + 1}</label><input id={`${r.id}-due`} type="date" value={r.due} onChange={(e) => edit(r.id, { due: e.target.value })} /></div>
          <div className="sig-field"><label htmlFor={`${r.id}-amount`}>Amount (TRY) {i + 1}</label><input id={`${r.id}-amount`} maxLength={12} inputMode="decimal" value={r.amount} onChange={(e) => edit(r.id, { amount: e.target.value })} /></div>
          <div className="sig-field"><label htmlFor={`${r.id}-label`}>Short label {i + 1}</label><input id={`${r.id}-label`} maxLength={120} value={r.label} placeholder="No personal data" onChange={(e) => edit(r.id, { label: e.target.value })} /></div>
          {r.kind === "payout" && <><div className="sig-field"><label htmlFor={`${r.id}-channel`}>Channel {i + 1}</label><select id={`${r.id}-channel`} value={r.channel} onChange={(e) => edit(r.id, { channel: e.target.value as ScheduleDraft["channel"] })}>{channels.map((c) => <option key={c} value={c}>{customerChannels[c]}</option>)}</select></div><div className="sig-field"><label htmlFor={`${r.id}-batch`}>Payout reference {i + 1}</label><input id={`${r.id}-batch`} maxLength={80} value={r.batch} onChange={(e) => edit(r.id, { batch: e.target.value })} /></div></>}
        </div><button type="button" className="en-btn en-btn-sm en-btn-plain" onClick={() => remove(r.id)}><Trash2 size={13} aria-hidden="true" /> Remove item {i + 1}</button></fieldset>)}</div></details>}
        {!rows.length && <p className="sig-quiet">No dated items yet. Add open bills and expected collections; undated totals are never counted automatically.</p>}
        <button type="button" className="en-btn en-btn-sm en-btn-plain" disabled={busy || rows.length >= inlineScheduleLimit} onClick={() => { show(true); add(); }}><Plus size={14} aria-hidden="true" /> Add dated item</button>
      </>}
      {!demo && <details className="runway-csv-input"><summary>Use a schedule CSV instead</summary><p className="sig-quiet">One UTF-8 file, up to {maxScheduleRows.toLocaleString("en-US")} records. Selecting a valid file replaces the inline entries. Only approved, pseudonymous references.</p><div className="sig-field"><label htmlFor="runway-csv">Schedule CSV</label><input id="runway-csv" type="file" accept=".csv,text/csv" disabled={busy} onChange={(e) => { selectFile(e.target.files?.[0]); e.target.value = ""; }} /></div><button type="button" className="en-btn en-btn-sm en-btn-plain" disabled={busy} onClick={() => downloadText("meridian-cash-schedule-template.csv", runwayTemplate, "text/csv;charset=utf-8")}><Download size={14} aria-hidden="true" /> Get blank template</button></details>}
    </div>
    <label className="runway-consent"><input type="checkbox" checked={agreed} onChange={(e) => consent(e.target.checked)} disabled={busy} /><span>{demo ? "Use these synthetic opening and schedule assumptions." : "I checked that these items are still open and not already in the opening balance."}</span></label>
    <button type="submit" className="en-btn en-btn-green" disabled={busy || !agreed}><Calculator size={16} aria-hidden="true" /> Calculate cash runway</button>
  </form>;
}
