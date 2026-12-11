"use client";

import { useId, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { ArrowUpRight, CalendarRange, ChevronDown, CircleMinus, Download, TrendingDown } from "lucide-react";
import { cashCsv, type CashExport } from "@/lib/cash/export";
import type { CashDecision, CashReport, PayoutBasis, SavedCalendar } from "@/lib/cash/model";
import { customerChannels, enDate, enMoney } from "@/lib/customer";
import { ledgerHref } from "@/lib/ledger/order-links";
import { paginate } from "@/lib/ledger/view";
import { movablePayments, type PaymentDateMove } from "@/lib/command/payment-timing";
import { receiptCandidates } from "@/lib/command/receipt-dependency";
import { isExcludedRunwayPayout, runwayCsvContents, runwayKindText, runwayLineStateText, runwayRisk, runwayStatusText, type RunwayPick, type RunwayStatus } from "@/lib/command/runway";
import { RunwayReceipt } from "./runway-receipt";
import { RunwayTiming } from "./runway-timing";
import { downloadText, Pager } from "./ui";


function RunwayChart({ report }: { report: CashReport }) {
  const id = useId(), { settings, calendar } = report;
  const points = [{ baseBalance: settings.opening, stressBalance: settings.opening }, ...calendar];
  const low = Math.min(settings.floor, ...points.flatMap((p) => [p.baseBalance, p.stressBalance]));
  const high = Math.max(settings.floor, ...points.flatMap((p) => [p.baseBalance, p.stressBalance]));
  const pad = Math.max(1, (high - low) * .08), y = (v: number) => 12 + 132 * (high + pad - v) / (high - low + pad * 2);
  const x = (i: number) => 14 + i * 612 / (points.length - 1);
  const path = (key: "baseBalance" | "stressBalance") => points.map((p, i) => `${i === 0 ? "M" : "L"}${x(i).toFixed(1)},${y(p[key]).toFixed(1)}`).join(" ");
  return <figure className="runway-chart" aria-labelledby={`${id}-label`}>
    <figcaption id={`${id}-label`}><span><i className="runway-key runway-key-base" /> Base close</span><span><i className="runway-key runway-key-stress" /> Stress close</span><span><i className="runway-key runway-key-floor" /> Minimum buffer</span></figcaption>
    <svg viewBox="0 0 640 160" role="img" aria-labelledby={`${id}-title`} preserveAspectRatio="none">
      <title id={`${id}-title`}>{`Projected closing balances from ${enDate(settings.asOf)} through ${enDate(report.through)}. See the day details for amounts.`}</title>
      {[12, 56, 100, 144].map((v) => <line key={v} x1="14" y1={v} x2="626" y2={v} className="runway-gridline" />)}
      <line x1="14" x2="626" y1={y(settings.floor)} y2={y(settings.floor)} className="runway-floor-line" />
      <path d={path("baseBalance")} className="runway-base-line" />
      <path d={path("stressBalance")} className="runway-stress-line" />
    </svg>
    <div className="runway-chart-dates"><span>{enDate(settings.asOf)}</span><span>{enDate(report.through)}</span></div>
  </figure>;
}
const payoutLink = (report: CashReport, row: PayoutBasis, owner?: string) => ledgerHref({ version: report.ledger.version, from: row.from, to: report.settings.asOf, channel: row.channel }, owner ? { workspace: owner } : { demo: true }, { channel: row.channel, id: row.batch });

function EvidenceRow({ row, report, owner }: { row: CashDecision; report: CashReport; owner?: string }) {
  const { line, evidence, state, base, stress } = row;
  return <li className="runway-evidence-item"><div><strong>{line.label}</strong><p>{runwayKindText[line.kind]} · {enDate(line.due)} · {enMoney(line.amount)} · {line.id}</p></div>
    <span className={`en-chip ${state === "included" ? "" : "runway-warning-chip"}`}>{runwayLineStateText[state]}</span>
    <div className="runway-evidence-info"><p>{line.record && report.file ? `${report.file.name} · record ${line.record}` : "Saved stock-plan basis"}. {base ? `Base: ${enMoney(base.amount)} on ${enDate(base.date)}.` : "Not counted in either track."} {stress ? `Stress: ${enMoney(stress.amount)} on ${enDate(stress.date)}${stress.inHorizon ? "." : " (after this window)."}` : ""}</p>
      {evidence ? <p>{customerChannels[evidence.channel]} · <Link prefetch={false} className="en-inline" href={payoutLink(report, evidence, owner)}>{evidence.batch} <ArrowUpRight size={12} aria-hidden="true" /><span className="en-sr"> (payout evidence in Turkish)</span></Link> · Statement {enMoney(evidence.posted)} · Bank {enMoney(evidence.bank)} · Ceiling {enMoney(evidence.eligible)}</p> : line.kind === "payout" && <p>{customerChannels[line.channel]} · Payout reference {line.batch} · No matching basis in this cutoff.</p>}
    </div></li>;
}

type Props = { report: CashReport; saved?: SavedCalendar; status: RunwayStatus; owner?: string; synthetic: boolean; pick?: RunwayPick; today: string; busy: boolean; useTimingDraft: (move: PaymentDateMove) => void };
export function RunwayReport({ report, saved, status, owner, synthetic, pick, today, busy, useTimingDraft }: Props) {
  const { tracks, settings, calendar, totals } = report, { base, stress } = tracks;
  const [tab, setTab] = useState<"day" | "evidence">(pick?.evidence ? "evidence" : "day");
  const risk = runwayRisk(report), track = risk ? tracks[risk] : null, firstGap = track?.firstBelow ?? null;
  const [date, setDate] = useState(pick?.day ?? firstGap ?? calendar[0].date);
  const [filter, setFilter] = useState(pick?.evidence ? "excluded-payouts" : "all"), [number, setPage] = useState(1);
  const detailsTitle = useRef<HTMLHeadingElement>(null);
  const timingId = useId(), timingPanel = useRef<HTMLDetailsElement>(null), receiptId = useId(), receiptPanel = useRef<HTMLDetailsElement>(null);
  const payments = status === "current" ? movablePayments(report, today) : [];
  const receipts = useMemo(() => status === "current" ? receiptCandidates(report, today) : [], [status, report, today]);
  function openWhatIf(panel: HTMLDetailsElement | null) {
    if (!panel) return;
    panel.open = true;
    panel.querySelector("summary")?.focus();
  }
  const day = calendar.find((d) => d.date === date);
  const related = report.rows.filter((row) => row.base?.inHorizon && row.base.date === date || row.stress?.inHorizon && row.stress.date === date);
  const page = paginate(report.rows.filter((row) => {
    if (filter === "excluded-payouts") return isExcludedRunwayPayout(row);
    if (filter === "excluded") return !row.base && row.state !== "outside";
    if (filter === "adjusted") return row.state === "overdue_payment" || row.state === "outside";
    return true;
  }), number, 6);
  const statusLine = base.gap ? "The base plan falls below the buffer" : stress.gap ? "The buffer is breached in stress" : "No buffer breach in the entered plan";
  function download(mode: CashExport) {
    const source = synthetic ? "synthetic" : saved ? "private" : "private-preview";
    downloadText(`meridian-runway-${source}-${mode}-${settings.asOf}.csv`, runwayCsvContents(cashCsv(report, mode, saved), source), "text/csv;charset=utf-8");
  }
  return <div className="runway-report">
    <section className="sig-panel runway-outlook" aria-labelledby="runway-outlook-title">
      <div className="runway-card-head"><div><p className="en-kicker">CASH OUTLOOK / TRY</p><h3 id="runway-outlook-title">{statusLine}</h3></div><span className="en-chip">{saved ? "Saved snapshot" : "Reviewed preview"}</span></div>
      <p className="sig-quiet">{synthetic ? "Synthetic projection · " : "Projection · "}Opening {enDate(settings.asOf)} · {settings.horizon} days · Ledger v{report.ledger.version}</p>
      {status !== "current" && <p className="sig-note sig-amber">Historical basis. {runwayStatusText[status]}</p>}
      {firstGap && track && <div className="runway-gap"><TrendingDown size={20} aria-hidden="true" /><div><strong>First breach: {enDate(firstGap)} · {risk === "base" ? "Base" : "Stress"}</strong><p>That track reaches a low of {enMoney(track.minimum)} on {enDate(track.minDay)}. Maximum gap: {enMoney(track.gap)}.</p></div><button type="button" className="en-btn en-btn-sm en-btn-plain" onClick={() => { setDate(firstGap); setTab("day"); detailsTitle.current?.focus(); }}>Inspect day</button></div>}
      <dl className="runway-minima"><div><dt>Opening cash</dt><dd>{enMoney(settings.opening)}<small>Buffer {enMoney(settings.floor)}</small></dd></div><div><dt>Base minimum</dt><dd>{enMoney(base.minimum)}<small>{base.firstBelow ? `First below ${enDate(base.firstBelow)}` : "No breach"}</small></dd></div><div><dt>Stress minimum</dt><dd className={stress.gap ? "sig-negative" : undefined}>{enMoney(stress.minimum)}<small>{stress.firstBelow ? `First below ${enDate(stress.firstBelow)}` : "No breach"}</small></dd></div></dl>
      <RunwayChart report={report} />
      <p className="sig-quiet">Stress delays expected receipts by {settings.delay} days and counts {settings.rate}%. Committed inputs and payments are unchanged. End-of-day only; not a bank balance or payment approval.</p>
      {!report.rows.length && <p className="sig-note sig-amber">No dated cash flows were entered. This does not confirm that bills or receivables are absent.</p>}
      {totals.blocked > 0 && <p className="sig-note sig-amber">{totals.blocked} {totals.blocked === 1 ? "receipt is" : "receipts are"} excluded from both tracks. Check the row evidence before relying on the plan.</p>}
      {(payments.length > 0 || receipts.length > 0) && <div className="sig-actions">
        {payments.length > 0 && <button type="button" className="en-btn en-btn-sm en-btn-plain runway-timing-link" aria-controls={timingId} disabled={busy} onClick={() => openWhatIf(timingPanel.current)}><CalendarRange size={14} aria-hidden="true" /> Test a later payment date</button>}
        {receipts.length > 0 && <button type="button" className="en-btn en-btn-sm en-btn-plain" aria-controls={receiptId} disabled={busy} onClick={() => openWhatIf(receiptPanel.current)}><CircleMinus size={14} aria-hidden="true" /> Test a missing receipt</button>}
      </div>}
    </section>
    {payments.length > 0 && <RunwayTiming id={timingId} panel={timingPanel} report={report} today={today} choices={payments} busy={busy} useDraft={useTimingDraft} />}
    {receipts.length > 0 && <RunwayReceipt id={receiptId} panel={receiptPanel} report={report} today={today} candidates={receipts} busy={busy} saved={saved} synthetic={synthetic} />}
    <section className="sig-panel runway-detail" aria-labelledby="runway-evidence-title">
      <div className="runway-card-head"><h3 id="runway-evidence-title" tabIndex={-1} ref={detailsTitle}>Dates and evidence</h3><div className="sig-switch" role="group" aria-label="Cash evidence view"><button type="button" aria-pressed={tab === "day"} onClick={() => setTab("day")}>Day view</button><button type="button" aria-pressed={tab === "evidence"} onClick={() => setTab("evidence")}>Row evidence</button></div></div>
      {tab === "day" ? <><div className="sig-field"><label htmlFor="runway-day">Day to inspect</label><select id="runway-day" value={date} onChange={(e) => setDate(e.target.value)}><option value={settings.asOf}>{enDate(settings.asOf)} · Opening</option>{calendar.map((d) => <option key={d.date} value={d.date}>{enDate(d.date)}{d.stressBalance < settings.floor ? " · Below buffer in stress" : ""}</option>)}</select></div>
        {day ? <><dl className="runway-day-totals"><div><dt>Base receipts</dt><dd>{enMoney(day.committed + day.baseExpected)}</dd></div><div><dt>Stress receipts</dt><dd>{enMoney(day.committed + day.stressExpected)}</dd></div><div><dt>Payments</dt><dd>{enMoney(day.out)}</dd></div><div><dt>Base close</dt><dd>{enMoney(day.baseBalance)}</dd></div><div><dt>Stress close</dt><dd>{enMoney(day.stressBalance)}</dd></div></dl>
          {related.length ? <details className="sig-evidence"><summary>Cash flows on this day <span>{related.length}</span><ChevronDown size={14} aria-hidden="true" /></summary><ul className="runway-rows">{related.slice(0, 12).map((row) => <EvidenceRow row={row} key={row.line.id} report={report} owner={owner} />)}</ul>{related.length > 12 && <p>First 12 shown. See all rows in the evidence CSV.</p>}</details> : <p className="sig-quiet">No modeled cash flows on this day.</p>}
        </> : <p className="sig-quiet">User-entered closing balance: {enMoney(settings.opening)}. Earlier cash movements are not added.</p>}
      </> : <><div className="sig-field"><label htmlFor="runway-evidence-filter">Evidence filter</label><select id="runway-evidence-filter" value={filter} onChange={(e) => { setFilter(e.target.value); setPage(1); }}><option value="all">All dated items</option><option value="excluded">Excluded receipts</option><option value="excluded-payouts">Excluded payouts</option><option value="adjusted">Overdue or outside window</option></select></div>
        {page.items.length ? <ul className="runway-rows">{page.items.map((row) => <EvidenceRow row={row} key={row.line.id} report={report} owner={owner} />)}</ul> : <p className="sig-quiet">No rows match this filter.</p>}<Pager view={page} change={setPage} label="Cash evidence pages" />
      </>}
      <p className="sig-quiet">{totals.overduePayments} overdue payments modeled on day one · {totals.outside} dated items outside the horizon. A missing bank observation is not an observed zero or proof of an unpaid payout.</p>
      {report.exposure.count > 0 && <details className="sig-evidence"><summary>Statement amounts without eligible dates <span>{report.exposure.count}</span></summary><p>{enMoney(report.exposure.unscheduled)} of statement ceiling not dated. It does not enter the forecast.</p><ul className="runway-rows">{report.exposure.examples.map((r) => <li key={`${r.channel}:${r.batch}`} className="runway-undated"><Link prefetch={false} className="en-inline" href={payoutLink(report, r, owner)}>{r.batch} <ArrowUpRight size={12} aria-hidden="true" /></Link><span>{enMoney(r.undated)}</span></li>)}</ul></details>}
      <div className="sig-actions"><button type="button" className="en-btn en-btn-sm en-btn-plain" onClick={() => download("daily")}><Download size={14} aria-hidden="true" /> Days CSV</button><button type="button" className="en-btn en-btn-sm en-btn-plain" onClick={() => download("evidence")}><Download size={14} aria-hidden="true" /> Evidence CSV</button></div>
    </section>
  </div>;
}
