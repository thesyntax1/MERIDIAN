"use client";

import { useCallback, useEffect, useId, useRef, useState, type FormEvent } from "react";
import { ArrowLeft, Download, GitCompareArrows } from "lucide-react";
import type { CashReceipt } from "@/lib/cash/model";
import { bridgeKeys, bridgeTerms, comparisonTracks, loadRunwayComparison, runwayComparisonBasis, runwayComparisonCsv, runwayComparisonOutcomes, runwayOutcomeDelta, type ComparedLine, type ComparisonTrack, type ComparisonValue, type RunwayComparison, type ScheduleChange } from "@/lib/command/runway-comparison";
import { runwayKindText, runwayLineStateText, type RunwayTransport } from "@/lib/command/runway";
import { batchEnglish, customerChannels, enDate, enInt, enMoney } from "@/lib/customer";
import { paginate } from "@/lib/ledger/view";
import { downloadText, err, Pager } from "./ui";

const names = { base: "Base", stress: "Stress" };
const kinds = { added: "Added", removed: "Removed", changed: "Changed" };
const changes = { schedule: "Schedule inputs", label: "Label", treatment: "Forecast treatment", payout_evidence: "Payout evidence" };
const mismatchLabels = { window: "forecast window", ledger: "ledger version", rules: "calculation rules" };
const range = (r: CashReceipt) => `${enDate(r.asOf)} – ${enDate(r.through)}`;
const option = (r: CashReceipt) => `${r.id.slice(0, 8)} · ${enDate(r.asOf)} · v${r.version} · ${enMoney(r.stressMin)} stress low`;

function format(row: ComparisonValue, value: ComparisonValue["baseline"]) {
  if (value === null) return "—";
  if (typeof value === "string") return row.unit === "date" ? enDate(value) : value;
  if (row.key === "ledger_version") return value ? `v${value}` : "No ledger (v0)";
  return row.unit === "TRY" ? enMoney(value) : `${enInt(value)}${row.unit === "days" ? " days" : row.unit === "%" ? "%" : ""}`;
}
function CompareTable({ label, rows, deltaFor, markChanges = false }: { label: string; rows: ComparisonValue[]; deltaFor?: (key: string) => boolean; markChanges?: boolean }) {
  return <table className={`runway-compare-table ${deltaFor ? "runway-compare-deltas" : ""}`}>
    <caption className="en-sr">{label}</caption>
    <thead><tr><th scope="col">Measure</th><th scope="col">Baseline</th><th scope="col">Alternative</th>{deltaFor && <th scope="col">Difference</th>}</tr></thead>
    <tbody>{rows.map((row) => {
      const delta = deltaFor?.(row.key) && typeof row.baseline === "number" && typeof row.alternative === "number" ? row.alternative - row.baseline : null;
      return <tr key={row.key} className={markChanges && row.baseline !== row.alternative ? "runway-compare-changed" : undefined}><th scope="row">{row.label}</th><td>{format(row, row.baseline)}</td><td>{format(row, row.alternative)}</td>{deltaFor && <td>{delta === null ? "—" : `${delta > 0 ? "+" : ""}${format(row, delta)}`}</td>}</tr>;
    })}</tbody>
  </table>;
}

function LineSide({ title, item }: { title: string; item: ComparedLine | null }) {
  if (!item) return <div className="runway-compare-leg"><strong>{title}</strong><p>Not in this plan</p></div>;
  const { row: { line, state, evidence, base, stress }, file } = item;
  const flow = (x: typeof base) => x ? `${enDate(x.date)} · ${enMoney(x.amount)}${x.inHorizon ? "" : " (outside window)"}` : "Not included";
  return <div className="runway-compare-leg">
    <strong>{title} · {line.label}</strong><p>{runwayKindText[line.kind]} · {line.confidence === "expected" ? "Expected" : "Committed"}</p>
    <p>Scheduled {enDate(line.due)} · {enMoney(line.amount)}</p>
    <p><b>{runwayLineStateText[state]}</b></p>
    {(base || stress) && <p>Base: {flow(base)}<br />Stress: {flow(stress)}</p>}
    {line.kind === "payout" && <p>{customerChannels[line.channel]} · {line.batch} · Statement {enMoney(evidence?.posted ?? null)} · Bank {enMoney(evidence?.bank ?? null)}</p>}
    {evidence && <p>{batchEnglish[evidence.status]} · First record {enDate(evidence.from)} · Payout ceiling {enMoney(evidence.eligible)}</p>}
    {file && line.record !== null && <small>{file} · record {line.record}</small>}
  </div>;
}
function ScheduleDiff({ report }: { report: RunwayComparison }) {
  const id = useId(), [filter, setFilter] = useState<"all" | ScheduleChange["type"]>("all"), [page, setPage] = useState(1);
  const rows = paginate(report.rows.filter((row) => filter === "all" || row.type === filter), page, 6);
  return <section className="runway-compare-section" aria-labelledby={`${id}-heading`}>
    <div className="runway-card-head"><div><p className="en-kicker">03 / SCHEDULE DIFFERENCES</p><h4 id={`${id}-heading`}>What changed in the saved entries?</h4><p className="sig-quiet">Matched by schedule ID, not proof of payment identity. File and record-number changes alone don't count.</p></div>
      <div className="sig-field"><label htmlFor={`${id}-filter`}>Change filter</label><select id={`${id}-filter`} value={filter} onChange={(e) => { setFilter(e.target.value as typeof filter); setPage(1); }}><option value="all">All differences ({report.rows.length})</option>{Object.entries(kinds).map(([k, text]) => <option key={k} value={k}>{text} ({report.counts[k as keyof typeof kinds]})</option>)}</select></div></div>
    {rows.items.length ? <ul className="runway-compare-rows">{rows.items.map((row) => <li key={row.id}>
      <div className="runway-compare-row-head"><strong>{row.id}</strong><span className="en-chip">{kinds[row.type]}</span>{row.differences.length > 0 && <p>{row.differences.map((x) => changes[x]).join(" · ")}</p>}</div>
      <div className="runway-compare-legs"><LineSide title="Baseline" item={row.baseline} /><LineSide title="Alternative" item={row.alternative} /></div>
    </li>)}</ul> : <p className="sig-note">{report.rows.length ? "No entries match this filter." : "No schedule or payout evidence differences between these snapshots."}</p>}
    <Pager view={rows} label="Schedule difference pages" change={setPage} />
  </section>;
}

function ComparisonResult({ report, demo }: { report: RunwayComparison; demo: boolean }) {
  const id = useId(), [track, setTrack] = useState<ComparisonTrack>("stress"), [date, setDate] = useState("");
  const { baseline, alternative, bridge, mismatches } = report;
  const dated = bridge?.[track];
  const day = dated?.find((d) => d.date === (date || baseline.report.tracks[track].minDay)) ?? dated?.[0];
  const basis = runwayComparisonBasis(report), different = basis.filter((v) => v.baseline !== v.alternative).length;
  const mode = demo ? "synthetic" : "private";
  const assumptionChanges = basis.filter((v) => ["opening", "floor", "delay", "rate"].includes(v.key) && v.baseline !== v.alternative);
  const differentBuffers = baseline.report.settings.floor !== alternative.report.settings.floor;
  function exportComparison() {
    downloadText(`meridian-runway-comparison-${mode}-${baseline.receipt.id.slice(0, 8)}-${alternative.receipt.id.slice(0, 8)}.csv`, runwayComparisonCsv(report, mode), "text/csv;charset=utf-8");
  }
  return <section className="sig-panel runway-compare-result" aria-label="Saved plan comparison results">
    <div className="runway-compare-pair">{([["Baseline", baseline], ["Alternative", alternative]] as const).map(([role, plan]) => <div key={role}>
      <p className="en-kicker">{role}</p><h4>{range(plan.receipt)}</h4><p>Ledger v{plan.receipt.version} · plan {plan.receipt.id.slice(0, 8)}</p>
    </div>)}</div>
    <div className={`sig-note ${bridge ? "" : "sig-amber"}`}>
      <strong>{bridge ? "Matching window, ledger version and rules" : "Different saved bases: no balance deltas"}</strong>
      <p>{bridge ? "Differences below reflect all changed assumptions and schedule entries. Each difference is alternative minus baseline, not realized cash or the isolated effect of one edit."
        : `Different ${mismatches.map((x) => mismatchLabels[x]).join(", ")}. Read each result on its own basis. No daily bridge is calculated.`}</p>
      {assumptionChanges.length > 0 && <p><b>Changed assumptions:</b> {assumptionChanges.map((v) => v.label).join(", ")}.</p>}
    </div>
    <details className="sig-coverage runway-compare-basis"><summary>Plan basis and coverage · {different} {different === 1 ? "difference" : "differences"}</summary>
      <CompareTable label="Saved bases and input coverage" rows={basis} markChanges />
    </details>
    <section className="runway-compare-section" aria-labelledby={`${id}-outcome`}>
      <div className="runway-card-head"><div><p className="en-kicker">01 / CASH OUTLOOK</p><h4 id={`${id}-outcome`}>Compare each track</h4></div>
        <div className="sig-switch" role="group" aria-label="Comparison track">{comparisonTracks.map((t) => <button type="button" key={t} aria-pressed={track === t} onClick={() => setTrack(t)}>{names[t]}</button>)}</div></div>
      <CompareTable label={`${names[track]} outcome comparison`} rows={runwayComparisonOutcomes(report, track)} deltaFor={bridge ? (key) => runwayOutcomeDelta(report, key) : undefined} />
      <p className="sig-quiet">Lows and first breaches include the opening day. The day count excludes it. A dash for first breach means no modeled breach.</p>
      {differentBuffers && <p className="sig-note sig-amber">Different buffers. Each plan is tested against its own threshold; the days below and gap are not subtracted.</p>}
    </section>
    {day && dated && <section className="runway-compare-section" aria-labelledby={`${id}-bridge`}>
      <div className="runway-card-head"><div><p className="en-kicker">02 / BALANCE BRIDGE</p><h4 id={`${id}-bridge`}>What explains the {names[track].toLowerCase()} close?</h4></div><div className="sig-field"><label htmlFor={`${id}-date`}>Bridge date</label><select id={`${id}-date`} value={day.date} onChange={(e) => setDate(e.target.value)}>{dated.map((d, i) => <option value={d.date} key={d.date}>{enDate(d.date)}{i === 0 ? " · opening" : ""}</option>)}</select></div></div>
      <CompareTable label={`${names[track]} cumulative balance bridge on ${enDate(day.date)}`} rows={bridgeKeys.map((key) => ({ key, label: bridgeTerms[key], unit: "TRY", baseline: day.baseline[key], alternative: day.alternative[key] }))} deltaFor={() => true} />
      <p className="sig-quiet">Cumulative flows through the selected date. Differences are alternative minus baseline. Payments are shown as negative because they reduce the closing balance.</p>
    </section>}
    <ScheduleDiff report={report} />
    <div className="sig-actions"><button type="button" className="en-btn en-btn-green en-btn-sm" onClick={exportComparison}><Download size={15} aria-hidden="true" /> Download comparison CSV</button></div>
    <p className="sig-quiet">Saved models only. This comparison, including its export, does not change a plan, payment or tracking selection. {demo ? "The demo resets on reload." : "Check the plan labels and schedule references before sharing the file."}</p>
  </section>;
}

export type RunwayCompareExample = (signal: AbortSignal) => Promise<RunwayComparison>;
type CompareProps = { back: () => void } & (
  | { demo: boolean; receipts: CashReceipt[]; read: RunwayTransport["read"]; example?: never }
  | { demo: true; example: RunwayCompareExample; receipts?: never; read?: never }
);

export function RunwayCompare({ receipts, read, demo, example, back }: CompareProps) {
  const id = useId(), title = useRef<HTMLHeadingElement>(null), request = useRef<AbortController | null>(null);
  // Keep the visible references fixed for this comparison, even if the desk refreshes.
  const [options] = useState(receipts ?? []);
  const [baseline, setBaseline] = useState(options[1]?.id ?? ""), [alternative, setAlternative] = useState(options[0]?.id ?? "");
  const [result, setResult] = useState<RunwayComparison | null>(null), [pending, setPending] = useState(!!example), [failure, setFailure] = useState("");
  const execute = useCallback(async (load: RunwayCompareExample) => {
    if (request.current) return;
    const controller = new AbortController(); request.current = controller; setPending(true); setResult(null); setFailure("");
    try { const comparison = await load(controller.signal); if (!controller.signal.aborted) setResult(comparison); }
    catch (error) { if (!controller.signal.aborted) setFailure(err(error)); }
    finally { if (request.current === controller) request.current = null; if (!controller.signal.aborted) setPending(false); controller.abort(); }
  }, []);
  useEffect(() => {
    title.current?.focus();
    if (example) void execute(example);
    return () => { request.current?.abort(); request.current = null; };
  }, [example, execute]);
  const valid = !!baseline && !!alternative && baseline !== alternative;
  function edit(set: (value: string) => void, value: string) { set(value); setResult(null); setFailure(""); }
  function run(event: FormEvent) {
    event.preventDefault();
    if (read && valid) void execute((signal) => loadRunwayComparison(read, baseline, alternative, signal));
  }
  return <section className="runway-compare" aria-labelledby={`${id}-title`}>
    <div className="sig-recheck-head"><div><p className="en-kicker">CASH RUNWAY / {example ? "SYNTHETIC PAIR" : "SAVED PLANS"}</p><h3 ref={title} tabIndex={-1} id={`${id}-title`}>{example ? "Compare two example plans" : "Compare saved cash plans"}</h3><p>{example ? "The alternative moves the modeled inventory payment from 23 to 29 November. These example snapshots are separate from your saved scenarios." : "Read both projections without changing their inputs or which plan is tracked."}</p></div><button type="button" onClick={back} className="en-btn en-btn-plain en-btn-sm"><ArrowLeft size={14} aria-hidden="true" /> Back to Cash Runway</button></div>
    {!example && <form onSubmit={run} className="sig-panel runway-compare-form" aria-label="Saved plans to compare">
      <fieldset disabled={pending}><legend className="en-sr">Choose two saved snapshots</legend>
        <div className="sig-field"><label htmlFor={`${id}-baseline`}>Baseline plan</label><select id={`${id}-baseline`} value={baseline} onChange={(e) => edit(setBaseline, e.target.value)}>{options.map((r) => <option key={r.id} value={r.id}>{option(r)}</option>)}</select></div>
        <div className="sig-field"><label htmlFor={`${id}-alternative`}>Alternative plan</label><select id={`${id}-alternative`} value={alternative} onChange={(e) => edit(setAlternative, e.target.value)}>{options.map((r) => <option key={r.id} value={r.id}>{option(r)}</option>)}</select></div>
        <button type="submit" className="en-btn en-btn-green en-btn-sm" disabled={!valid || pending}><GitCompareArrows size={15} aria-hidden="true" /> Compare plans</button>
      </fieldset>
      {!valid && <p className="sig-quiet">Choose two different saved plans.</p>}
    </form>}
    {pending && <p className="sig-note" role="status">Reading the two {example ? "example" : "saved"} snapshots…</p>}
    {failure && <div className="sig-note sig-rose" role="alert">{failure}{example && <button type="button" className="en-btn en-btn-sm en-btn-plain" onClick={() => void execute(example)}>Retry example</button>}</div>}
    <p className="en-sr" role="status">{result ? `Comparison ready. ${result.rows.length} schedule differences.` : ""}</p>
    {result ? <ComparisonResult report={result} demo={demo} /> : !example && !pending && !failure && <div className="sig-panel sig-empty runway-placeholder"><GitCompareArrows size={25} aria-hidden="true" /><h4>Choose the two snapshots to compare</h4><p>Review their forecast lows, included flows, dates, and changed schedule entries.</p></div>}
  </section>;
}
