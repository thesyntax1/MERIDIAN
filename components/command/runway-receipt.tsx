"use client";

import { useId, useMemo, useState, type RefObject } from "react";
import { ChevronDown, CircleMinus, Download } from "lucide-react";
import type { CashReport, SavedCalendar } from "@/lib/cash/model";
import { compareReceiptDependency, rankReceiptDependencies, receiptBufferStatus, receiptDependencyCsv, receiptTracks, type ReceiptCandidate, type ReceiptNeed, type ReceiptTrack, type ReceiptTrial } from "@/lib/command/receipt-dependency";
import { customerChannels, enDate, enInt, enMoney } from "@/lib/customer";
import { paginate } from "@/lib/ledger/view";
import { downloadText, Pager } from "./ui";

const trackName = { base: "Base", stress: "Stress" };
const bufferLabel = { meets_buffer: "", new_breach: " · New breach", wider_gap: " · Wider gap", unchanged_breach: " · Still below buffer" };
const dateOrNone = (d: string | null) => d ? enDate(d) : "None";
const searchable = (s: string) => s.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").replace(/ı/g, "i");
function needText(need: ReceiptNeed) {
  if (need.status === "within_plan") return `${enMoney(need.amount)} scheduled · constrained by ${enDate(need.day)}`;
  if (need.status === "not_needed") return "No amount needed for the entered buffer.";
  if (need.status === "opening_below") return `Opening cash is below the buffer on ${enDate(need.day)}.`;
  if (need.status === "before_receipt") return `Below the buffer on ${enDate(need.day)}, before this receipt can count.`;
  if (need.status === "not_counted") return `This line adds no cash in this track. The buffer is breached on ${enDate(need.day)}.`;
  return `The full scheduled amount still leaves a gap on ${enDate(need.day)}.`;
}

function TrialResult({ result, report, saved, synthetic, busy }: { result: ReceiptTrial; report: CashReport; saved?: SavedCalendar; synthetic: boolean; busy: boolean }) {
  const dayId = useId(), [track, setTrack] = useState<ReceiptTrack>("stress"), [date, setDate] = useState("");
  const { candidate: { line }, tracks, minimum } = result, { original, without, firstAffected, flow, removed, addedGap, addedDays } = tracks[track];
  const day = date || firstAffected || without.firstBelow || without.minDay;
  const key = track === "base" ? "baseBalance" : "stressBalance";
  const beforeCash = report.calendar.find((d) => d.date === day)?.[key] ?? report.settings.opening;
  const afterCash = result.calendar.find((d) => d.date === day)?.[key] ?? report.settings.opening;
  const sign = addedGap ? `+${enMoney(addedGap)} maximum gap` : addedDays ? `+${enInt(addedDays)} below-buffer ${addedDays === 1 ? "day" : "days"}` : null;
  const tag = !without.gap ? "Buffer holds" : !original.gap ? "New modeled breach" : firstAffected ? "Existing shortfall worsens" : "Existing shortfall remains";
  const mode = synthetic ? "synthetic" : saved ? "private" : "private-preview";
  function download() {
    downloadText(`meridian-receipt-trial-${mode}-${report.settings.asOf}-${line.id}.csv`, receiptDependencyCsv(report, result, mode, saved?.receipt.id), "text/csv;charset=utf-8");
  }
  return <section className="runway-receipt-result" aria-label="Missing receipt result">
    <div className="runway-card-head"><div><p className="en-kicker">ONE RECEIPT OMITTED / TRY</p><h4>Without {line.label}</h4><p className="sig-quiet">{line.id} · {enMoney(line.amount)} scheduled for {enDate(line.due)}{line.kind === "payout" ? ` · ${customerChannels[line.channel]} / ${line.batch}` : ""}</p></div></div>
    <div className={`sig-note runway-receipt-minimum ${minimum === null ? "sig-amber" : ""}`}>
      <strong>{minimum === null ? "Not reachable with this scheduled amount" : minimum === 0 ? "Both tracks hold without this receipt" : `${enMoney(minimum)} minimum scheduled amount`}</strong>
      <p>{minimum === null ? "No amount from zero to the entered receipt keeps both tracks at the buffer for the whole window. Check timing and other flows, not only this receipt."
        : `With dates and every other flow fixed, ${minimum ? "this is the smallest amount that keeps" : "leaving it out still keeps"} both tracks at or above ${enMoney(report.settings.floor)}, including opening cash.`}</p>
      <ul aria-label="Same-date requirement by track">{receiptTracks.map((t) => <li key={t}><b>{trackName[t]}:</b> {needText(tracks[t].need)}</li>)}</ul>
    </div>
    <div className="runway-card-head runway-receipt-track"><div><h5>Compare the cash outlook</h5><p className="sig-quiet">Lows and first breaches include opening cash; days below count only forecast days.</p></div>
      <div className="sig-switch" role="group" aria-label="Receipt test track">{receiptTracks.map((t) => <button key={t} type="button" onClick={() => setTrack(t)} aria-pressed={t === track}>{trackName[t]}</button>)}</div></div>
    <p className={`sig-note ${without.gap ? "sig-amber" : ""}`} role="status"><strong>{trackName[track]} · {tag}</strong>{sign ? ` · ${sign}` : ""}<br />{!flow.inHorizon ? `The ${track} date ${enDate(flow.date)} is outside the window; no flow was removed in this track.` : removed ? `${enMoney(removed)} removed from the ${track} credit on ${enDate(flow.date)}.` : "This track counted zero for the receipt; no flow was removed here."}<br />{firstAffected ? `First buffer impact: ${enDate(firstAffected)}.` : "No change to buffer breaches in this track."}</p>
    <table className="runway-timing-table runway-receipt-table"><caption className="en-sr">{trackName[track]} outcomes with and without the selected receipt</caption><thead><tr><th scope="col">Cash outlook</th><th scope="col">Original</th><th scope="col">Without receipt</th></tr></thead>
      <tbody><tr><th scope="row">Lowest cash</th><td><strong>{enMoney(original.minimum)}</strong><small>{enDate(original.minDay)}</small></td><td><strong>{enMoney(without.minimum)}</strong><small>{enDate(without.minDay)}</small></td></tr>
        <tr><th scope="row">First below buffer</th><td>{dateOrNone(original.firstBelow)}</td><td>{dateOrNone(without.firstBelow)}</td></tr>
        <tr><th scope="row">Forecast days below</th><td>{enInt(original.daysBelow)}</td><td>{enInt(without.daysBelow)}</td></tr>
        <tr><th scope="row">Maximum buffer gap</th><td>{enMoney(original.gap)}</td><td>{enMoney(without.gap)}</td></tr>
        <tr><th scope="row">Ending close</th><td>{enMoney(original.closing)}</td><td>{enMoney(without.closing)}</td></tr></tbody></table>
    <div className="runway-receipt-day">
      <div className="sig-field"><label htmlFor={dayId}>Trial day to inspect</label><select id={dayId} value={day} onChange={(e) => setDate(e.target.value)}>
        <option value={report.settings.asOf}>{enDate(report.settings.asOf)} · Opening</option>
        {result.calendar.map((d, i) => <option key={d.date} value={d.date}>{enDate(d.date)}{bufferLabel[receiptBufferStatus(report.settings.floor, report.calendar[i][key], d[key])]}</option>)}
      </select></div>
      <dl aria-label={`${trackName[track]} balance on ${enDate(day)}`}><div><dt>Original</dt><dd>{enMoney(beforeCash)}</dd></div>
        <div className={afterCash < report.settings.floor ? "runway-receipt-below" : undefined}><dt>Without receipt</dt><dd>{enMoney(afterCash)}</dd></div></dl>
    </div>
    <div className="sig-actions"><button type="button" className="en-btn en-btn-sm en-btn-green" disabled={busy} onClick={download}><Download size={14} aria-hidden="true" /> Download receipt test CSV</button></div>
    <p className="sig-quiet">End-of-day projection, not an observed deposit or advice to pay. The trial cannot change the schedule, the saved report, or tracking.</p>
  </section>;
}

type Props = { id: string; panel: RefObject<HTMLDetailsElement | null>; report: CashReport; candidates: ReceiptCandidate[]; saved?: SavedCalendar; synthetic: boolean; today: string; busy: boolean };
export function RunwayReceipt({ id, panel, report, candidates, saved, synthetic, today, busy }: Props) {
  const searchId = useId(), [started, setStarted] = useState(false), [query, setQuery] = useState(""), [page, setPage] = useState(1), [picked, choose] = useState<string | null>(null);
  // Building the original report doesn't run every hypothetical. Rank only when the user opens the tool.
  const ranked = useMemo(() => started ? rankReceiptDependencies(report, candidates) : [], [started, report, candidates]);
  const selected = ranked.find((r) => r.line.id === picked) ?? ranked[0];
  const narrowed = query.trim() ? ranked.filter(({ line }) => searchable(`${line.label} ${line.id}${line.kind === "payout" ? ` ${line.batch} ${line.channel}` : ""}`).includes(searchable(query.trim()))) : ranked;
  const list = paginate(narrowed, page, 5);
  const selectedId = selected?.line.id;
  const result = useMemo(() => selectedId ? compareReceiptDependency(report, today, selectedId) : null, [report, today, selectedId]);
  return <details className="sig-panel runway-receipt" id={id} ref={panel} onToggle={(e) => { if (e.currentTarget.open) setStarted(true); }}>
    <summary className="runway-timing-head"><span className="runway-timing-icon"><CircleMinus size={19} aria-hidden="true" /></span><span><strong>Receipt dependency</strong><small>Check what depends on one expected receipt arriving.</small></span><span className="runway-timing-disclose"><span className="en-chip">What-if</span><ChevronDown size={16} aria-hidden="true" /></span></summary>
    {started && <div className="runway-timing-body runway-receipt-body">
      <p className="sig-quiet">Each test omits a single expected receipt already counted in the plan. Committed items, blocked payouts and every other flow stay fixed. This is a sensitivity check, not a prediction of nonpayment.</p>
      <div className="runway-card-head runway-receipt-list-head"><div><h4>Pick the receipt to test</h4><p className="sig-quiet">Ranked by the largest increase in maximum gap, then added days below.</p></div><div className="sig-field"><label htmlFor={searchId}>Find a receipt</label><input id={searchId} type="search" value={query} maxLength={120} disabled={busy} onChange={(e) => { setQuery(e.target.value); setPage(1); }} placeholder="Label or reference" /></div></div>
      {list.items.length ? <ul className="runway-receipt-list" aria-label="Eligible expected receipts">{list.items.map(({ line, addedGap, addedDays, impactTrack }) => <li key={line.id}><button type="button" disabled={busy} aria-pressed={line.id === selectedId} onClick={() => choose(line.id)}>
        <span><strong>{line.label}</strong><small>{line.id} · {enDate(line.due)} · {enMoney(line.amount)}</small></span>
        <span className={`en-chip ${addedGap || addedDays ? "runway-warning-chip" : ""}`}>{addedGap ? `${impactTrack === "both" ? "Both" : trackName[impactTrack]} +${enMoney(addedGap)} gap` : addedDays ? `+${enInt(addedDays)} ${addedDays === 1 ? "day" : "days"} below` : "Same max gap & days"}</span>
      </button></li>)}</ul> : <p className="sig-note">No receipts match this search. The open trial is unchanged.</p>}
      <Pager view={list} label="Receipt choice pages" busy={busy} change={setPage} />
      {result && <TrialResult key={result.candidate.line.id} result={result} report={report} saved={saved} synthetic={synthetic} busy={busy} />}
    </div>}
  </details>;
}
