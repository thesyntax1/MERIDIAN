"use client";

import { useId } from "react";
import { Download } from "lucide-react";
import { statementLineFilters, type ReviewLine, type StatementBridge, type StatementLineFilter } from "@/lib/command/model";
import { statementLineNames, statementLineNote, statementResidualNote } from "@/lib/command/statement-lines";
import { enInt, enMoney } from "@/lib/customer";
import type { Page } from "@/lib/ledger/contracts";
import { Pager } from "./ui";

const signed = (n: number | null) => `${n !== null && n > 0 ? "+" : ""}${enMoney(n)}`;
const lineCount = (n: number) => `${enInt(n)} ${n === 1 ? "line" : "lines"}`;

export function PayoutStatementBridge({ bridge }: { bridge: StatementBridge }) {
  const { lower, higher, net, offset, counts } = bridge;
  return <section className="sig-statement-bridge" aria-label="Statement line bridge">
    <div className="runway-card-head"><h4>Statement line bridge</h4><span className="en-chip">Statement only</span></div>
    {net === null ? <p className="sig-note sig-amber">Not comparable at this cutoff. Both expected allocations and the platform statement are needed. Missing evidence is not zero.</p> : <>
      <p className="sig-quiet">Lower and higher contributions add to statement minus expected. The bank check is separate.</p>
      <dl className="sig-statement-totals"><div><dt>Lower total</dt><dd><strong>{signed(lower)}</strong><small>{lineCount(counts.lower)}</small></dd></div>
        <div><dt>Higher total</dt><dd><strong>{signed(higher)}</strong><small>{lineCount(counts.higher)}</small></dd></div>
        <div><dt>Net difference</dt><dd><strong>{signed(net)}</strong></dd></div></dl>
      {offset !== null && offset > 0 && <p className="sig-note sig-amber"><strong>{enMoney(offset)} cancels out on each side.</strong> {net === 0 ? "The net is zero, but individual source amounts differ." : "The net hides part of the differences on both sides."} These are not confirmed losses or recoveries.</p>}
    </>}
    {counts.unpaired > 0 && <p className="sig-quiet">{lineCount(counts.unpaired)} {counts.unpaired === 1 ? "is" : "are"} missing a recorded amount or a usable source link.{net !== null && ` ${statementResidualNote}`}</p>}
  </section>;
}

type Props = {
  bridge: StatementBridge; filter: StatementLineFilter; lines: Page<ReviewLine> | null; failed: boolean; exporting: boolean; exportBusy: boolean;
  changeFilter: (filter: StatementLineFilter) => void; page: (n: number) => void; download: () => void;
};
export function PayoutStatementLines({ bridge, filter, lines, failed, exporting, exportBusy, changeFilter, page, download }: Props) {
  const filterId = useId();
  return <details className="sig-evidence sig-statement-lines" open>
    <summary>Compare source amounts <span>{enInt(bridge.counts.all)}</span></summary>
    <div className="sig-statement-tools">
      <div className="sig-field"><label htmlFor={filterId}>Statement line filter</label><select id={filterId} value={filter} onChange={(e) => changeFilter(e.target.value as StatementLineFilter)}>
        {statementLineFilters.map((f) => <option key={f} value={f}>{statementLineNames[f]} ({enInt(bridge.counts[f])})</option>)}
      </select></div>
      <div className="sig-actions"><button type="button" className="en-btn en-btn-sm en-btn-plain" disabled={exportBusy} onClick={download}><Download size={14} aria-hidden="true" /> {exporting ? "Preparing CSV…" : "Download statement lines CSV"}</button></div>
    </div>
    <p className="sig-quiet">Source-level comparisons, not raw rows. Unlinked entries may be grouped together. A dash means missing evidence; CSV includes every comparison, not just this view.</p>
    <p className="sig-statement-count" role="status">{lines ? `${lineCount(lines.count)} · ${statementLineNames[filter]}` : failed ? "This line view could not be read." : "Reading statement lines…"}</p>
    <div aria-busy={!lines && !failed ? true : undefined}>
      {lines && (lines.items.length ? <ul className="sig-proof-list">{lines.items.map((line) => <li key={line.key}><div><strong>{line.reference}</strong><small>{line.order ? `Order ${line.order}` : "No verified order link"} · {statementLineNote(line)}</small></div>
        <small className="sig-statement-amounts"><span>Expected {enMoney(line.expected)}</span>{" · "}<span>Posted {enMoney(line.posted)}</span>{" · "}<strong>Δ {signed(line.delta)}</strong></small></li>)}</ul> : <p className="sig-statement-empty">{bridge.counts.all ? "No source comparisons match this filter." : "No allocation or statement lines in this batch."}</p>)}
      {lines && <Pager view={lines} change={page} label="Comparison pages" />}
    </div>
  </details>;
}
