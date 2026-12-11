"use client";

import { useId, useMemo, useState, type RefObject } from "react";
import { ArrowRight, CalendarRange, ChevronDown } from "lucide-react";
import type { BalanceTrack, CashReport } from "@/lib/cash/model";
import { comparePaymentTiming, type movablePayments, type PaymentDateMove } from "@/lib/command/payment-timing";
import { enDate, enMoney } from "@/lib/customer";

function TrackCell({ track }: { track: BalanceTrack }) {
  return <td><strong>{enMoney(track.minimum)}</strong><small>{track.firstBelow ? `Below from ${enDate(track.firstBelow)}` : "No breach"}</small></td>;
}

type Props = {
  report: CashReport; today: string; choices: ReturnType<typeof movablePayments>; busy: boolean;
  panel: RefObject<HTMLDetailsElement | null>; id: string; useDraft: (move: PaymentDateMove) => void;
};

export function RunwayTiming({ report, today, choices, busy, panel, id, useDraft }: Props) {
  const formId = useId();
  const [paymentId, setPayment] = useState(""), [chosenDay, setDay] = useState("");
  const payment = choices.find((p) => p.id === paymentId);
  const dates = payment ? report.calendar.filter((day) => day.date > payment.due) : [];
  const to = dates.find((day) => day.date === chosenDay)?.date ?? dates[0]?.date;
  const trial = useMemo(() => to ? comparePaymentTiming(report, today, { id: paymentId, to }) : null, [report, today, paymentId, to]);
  const before = report.tracks;
  const gap = trial ? Math.max(trial.tracks.base.gap, trial.tracks.stress.gap) : 0;
  const oldDayStress = trial && report.calendar.find((day) => day.date === trial.payment.due)?.stressBalance;
  const trialOldDayStress = trial && trial.calendar.find((day) => day.date === trial.payment.due)?.stressBalance;
  return <details id={id} ref={panel} className="sig-panel runway-timing">
    <summary className="runway-timing-head"><span className="runway-timing-icon"><CalendarRange size={19} aria-hidden="true" /></span><span><strong>Payment timing</strong><small>Compare one later due date without changing your plan.</small></span><span className="runway-timing-disclose"><span className="en-chip">What-if</span><ChevronDown size={16} aria-hidden="true" /></span></summary>
    <div className="runway-timing-body">
      <p className="sig-quiet">Choose an open payment whose date may be flexible. Only its date changes; the amount, receipts and forecast window stay fixed. Verify any date with the payee.</p>
      <div className="runway-timing-fields">
        <div className="sig-field"><label htmlFor={`${formId}-item`}>Payment to test</label><select id={`${formId}-item`} disabled={busy} value={payment?.id ?? ""} onChange={(e) => { setPayment(e.target.value); setDay(""); }}><option value="">Choose an upcoming payment</option>{choices.map((item) => <option key={item.id} value={item.id}>{item.label} · {enMoney(item.amount)} · {enDate(item.due)} · {item.id}</option>)}</select></div>
        <div className="sig-field"><label htmlFor={`${formId}-date`}>Proposed payment date</label><select id={`${formId}-date`} disabled={busy || !payment} value={to ?? ""} onChange={(e) => setDay(e.target.value)}>{dates.length ? dates.map(({ date }) => <option key={date} value={date}>{enDate(date)}</option>) : <option value="">Choose a payment first</option>}</select></div>
      </div>
      {trial && to && <>
        <div className={`sig-note runway-timing-result ${gap ? "sig-amber" : ""}`} role="status">
          <strong>{gap ? `${enMoney(gap)} modeled gap remains` : "Both tracks meet the buffer"}</strong>
          <p>{enMoney(trial.payment.amount)} moved in the trial from {enDate(trial.payment.due)} to {enDate(to)}.</p>
        </div>
        <table className="runway-timing-table"><caption className="en-sr">Original and proposed date projections, in TRY</caption><thead><tr><th scope="col">Cash outlook</th><th scope="col">Original plan</th><th scope="col">Proposed date</th></tr></thead><tbody>
          <tr><th scope="row">Base low</th><TrackCell track={before.base} /><TrackCell track={trial.tracks.base} /></tr>
          <tr><th scope="row">Stress low</th><TrackCell track={before.stress} /><TrackCell track={trial.tracks.stress} /></tr>
          <tr><th scope="row">Stress days below buffer</th><td>{before.stress.daysBelow}</td><td>{trial.tracks.stress.daysBelow}</td></tr>
          {oldDayStress !== undefined && oldDayStress !== null && trialOldDayStress !== undefined && trialOldDayStress !== null && <tr><th scope="row">Stress close on {enDate(trial.payment.due)}</th><td>{enMoney(oldDayStress)}</td><td>{enMoney(trialOldDayStress)}</td></tr>}
        </tbody></table>
        <div className="runway-timing-first"><div><strong>{trial.firstWithinBuffer ? `First later date that meets the buffer: ${enDate(trial.firstWithinBuffer)}` : "No later date keeps both tracks at the buffer or above"}</strong><p className="sig-quiet">Checks the opening balance and every closing day through {enDate(report.through)}. Ending balances are unchanged; excluded receipts stay excluded.</p></div>
          {trial.firstWithinBuffer && trial.firstWithinBuffer !== to && <button type="button" className="en-btn en-btn-sm en-btn-plain" disabled={busy} onClick={() => setDay(trial.firstWithinBuffer!)}>Test {enDate(trial.firstWithinBuffer)}</button>}
        </div>
        {report.purchase ? <p className="sig-note sig-amber">This plan includes a linked stock payment. Use this comparison for review only; an English draft cannot carry that payment.</p> : <div className="sig-actions"><button className="en-btn en-btn-sm en-btn-plain" type="button" disabled={busy} onClick={() => useDraft({ id: trial.payment.id, to })}>Use this date in a draft <ArrowRight size={14} aria-hidden="true" /></button></div>}
        <p className="sig-quiet">End-of-day model only. No payment is rescheduled, approved, or sent. Saving and tracking are separate steps.</p>
      </>}
    </div>
  </details>;
}
