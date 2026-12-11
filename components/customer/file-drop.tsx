"use client";

import { useId, useRef, useState } from "react";
import { AlertCircle, Check, FileSpreadsheet, UploadCloud, X } from "lucide-react";
import type { DropReview } from "@/lib/close-intake";
import { customerFileLabels, enInt } from "@/lib/customer";

export function TemplateDrop({ view, choose, clear, busy, reading, sample }: {
  view: DropReview | null; choose: (files: File[]) => void; clear: () => void; busy: boolean; reading: boolean; sample: boolean;
}) {
  const [dragging, setDragging] = useState(false);
  const input = useRef<HTMLInputElement>(null), id = useId();
  const blocked = !!view && !view.files;
  return <div className="cw-drop-block">
    <div className="cw-drop-zone" data-active={dragging && !busy ? "true" : undefined} onDragOver={(e) => { e.preventDefault(); if (!busy && e.dataTransfer.types.includes("Files")) setDragging(true); }}
      onDragLeave={(e) => { if (!(e.relatedTarget instanceof Node) || !e.currentTarget.contains(e.relatedTarget)) setDragging(false); }}
      onDrop={(e) => { e.preventDefault(); setDragging(false); if (!busy && e.dataTransfer.files.length) choose(Array.from(e.dataTransfer.files)); }}>
      <span className="cw-drop-icon"><UploadCloud size={24} aria-hidden="true" /></span>
      <div className="cw-drop-copy"><strong>Drop {sample ? "the practice CSV" : "your template CSVs"} here</strong><p id={`${id}-help`}>{sample ? "One supplied synthetic statement. No upload." : "One to six files. Meridian matches the header, not the file name."}</p></div>
      <input ref={input} type="file" aria-label={sample ? "Practice CSV file" : "Template CSV files"} accept=".csv,text/csv" multiple={!sample} hidden disabled={busy} onChange={(e) => { const files = Array.from(e.currentTarget.files ?? []); e.currentTarget.value = ""; if (files.length) choose(files); }} />
      <button className="en-btn en-btn-sm en-btn-plain" type="button" disabled={busy} aria-describedby={`${id}-help`} onClick={() => input.current?.click()}>{view ? "Replace files" : sample ? "Choose CSV" : "Choose CSVs"}</button>
    </div>
    {reading && <p className="cw-subline" role="status">Reading file headers locally…</p>}
    {view && <div className="cw-drop-review">
      <div className="cw-drop-head"><p role={blocked ? "alert" : "status"}>{blocked ? view.issue ?? "Check the marked file before continuing." : `${view.entries.length === 1 ? "1 template matched" : `${enInt(view.entries.length)} templates matched`}. Nothing has been sent or saved.`}</p>
        <button className="en-btn en-btn-sm en-btn-plain" type="button" disabled={busy} onClick={clear}><X size={14} aria-hidden="true" /> Clear files</button></div>
      {view.entries.length > 0 && <ul className="cw-drop-files" aria-label="File matches">{view.entries.map(({ name, kind, records, issue }, i) => <li key={i} data-issue={issue ? "true" : undefined}>
        <span className="cw-drop-file-icon">{issue ? <AlertCircle size={17} aria-hidden="true" /> : <FileSpreadsheet size={17} aria-hidden="true" />}</span>
        <div><strong className="cw-drop-name">{name.replace(/[\p{Cc}\p{Cf}\p{Cs}]/gu, "�").slice(0, 170)}</strong>
          <p>{kind ? customerFileLabels[kind].label : "No template match"}{records !== null && ` · ${enInt(records)} ${records === 1 ? "record" : "records"}`}</p>
          {issue && <p className="cw-drop-issue">{issue.record !== undefined && <strong>Record {issue.record}{issue.field && <> · <code>{issue.field}</code></>}: </strong>}{issue.message}</p>}
        </div><span className="en-chip cw-drop-state">{issue ? "Blocked" : <><Check size={12} aria-hidden="true" /> Matched</>}</span>
      </li>)}</ul>}
    </div>}
  </div>;
}
