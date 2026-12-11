"use client";

import { useId, useRef, useState, type FormEvent, type RefObject } from "react";
import { BadgePercent, BarChart3, Calculator, ChevronDown, Download } from "lucide-react";
import { customerChannels, enDate, enMoney } from "@/lib/customer";
import { blankHurdle, calculateVolumeHurdle, exampleHurdle, hurdleFields, hurdleKeys, readHurdleDraft, volumeHurdleCsv, type GuardCheck, type HurdleDraft, type HurdleExportBasis, type VolumeHurdle } from "@/lib/command/volume-hurdle";
import { priceLimits } from "@/lib/decision/price";
import { GuardPrice } from "./guard-price";
import { downloadText, err } from "./ui";

const formatCount = new Intl.NumberFormat("en-US");
const n = (value: number) => formatCount.format(value);
const units = (value: number) => `${n(value)} ${value === 1 ? "unit" : "units"}`;
const signedMoney = (amount: number | null) => `${amount !== null && amount > 0 ? "+" : ""}${enMoney(amount)}`;

type Track = VolumeHurdle["base"];
function HurdleCard({ title, track, limit, planned }: { title: string; track: Track; limit: number; planned: number }) {
  const required = track.required;
  const condition = required === null ? track.unit < 0 ? "Each sold unit adds to the loss. More volume cannot reach the goal."
    : "Zero unit contribution cannot cover the goal and one-off cost."
    : track.status === "outside_model" ? `Needed quantity is above the ${units(priceLimits.units)} model limit.`
    : required > limit ? `${units(required - limit)} above the entered volume limit.`
    : track.unit === 0 ? "Fits the limit at zero contribution, not a profit."
    : required > planned ? `${units(required - planned)} more than planned; fits the entered limit.`
    : "At or below the planned units and within the entered limit.";
  return <div className={`sig-hurdle-track ${track.status === "within_capacity" ? "" : "sig-hurdle-warning"} ${track.status === "negative_unit" ? "sig-hurdle-loss" : ""}`}>
    <h4>{title}</h4><strong>{required === null ? "Not reachable" : units(required)}</strong><p>{condition}</p>
  </div>;
}

function HurdleResult({ report, basis, blocked, priceId, openPrice }: { report: VolumeHurdle; basis: HurdleExportBasis; blocked: boolean; priceId: string; openPrice: () => void }) {
  const { base, stress, goal, currentTotal, planOverLimit, guard, input } = report;
  const { capacity, baseline } = input, planned = guard.input.units;
  const line = (title: string, base: string, stress: string) => <tr><th scope="row">{title}</th><td>{base}</td><td>{stress}</td></tr>;
  return <section className="sig-panel sig-hurdle-result" aria-label="Volume hurdle results">
    <div className="runway-card-head"><div><p className="en-kicker">02 / CONTRIBUTION HURDLE</p><h3>How many units do you need?</h3></div><span className="en-chip">Model only</span></div>
    <dl className="sig-hurdle-basis"><div><dt>Without campaign · {units(baseline)}</dt><dd>{enMoney(currentTotal)}</dd></div><div><dt>Total contribution goal</dt><dd>{enMoney(goal)}</dd></div><div><dt>Volume limit</dt><dd>{units(capacity)}</dd></div></dl>
    {currentTotal < 0 && <p className="sig-quiet">The no-campaign contribution is negative, so the campaign goal is zero rather than repeating the loss.</p>}
    {planOverLimit && <p className="sig-note sig-amber">The plan calls for {units(planned)} but your volume limit is {units(capacity)}. The planned result below is hypothetical outside that limit.</p>}
    <div className="sig-hurdle-tracks"><HurdleCard title="Base costs" track={base} limit={capacity} planned={planned} /><HurdleCard title="Stress costs" track={stress} limit={capacity} planned={planned} /></div>
    <table className="sig-hurdle-table"><caption className="en-sr">Campaign contribution outcomes, including the one-off cost at each quantity</caption>
      <thead><tr><th scope="col">Contribution check</th><th scope="col">Base</th><th scope="col">Stress</th></tr></thead><tbody>
        {line("Per unit, before one-off cost", enMoney(base.unit), enMoney(stress.unit))}
        {line(`At the planned ${units(planned)}`, enMoney(base.atPlan), enMoney(stress.atPlan))}
        {capacity > 0 && <>{line(`If all ${n(capacity)} limit units sell`, enMoney(base.atCapacity), enMoney(stress.atCapacity))}
        {line("At limit minus goal", signedMoney(base.deltaAtCap), signedMoney(stress.deltaAtCap))}</>}
        {line("Guard unit margin target", base.meetsMargin ? "Meets target" : "Below target", stress.meetsMargin ? "Meets target" : "Below target")}
      </tbody>
    </table>
    <p className="sig-quiet">{capacity === 0 && "A zero volume limit leaves no campaign launch to model. "}Launched campaign totals deduct the {enMoney(input.setup)} one-off cost once. Selling more units cannot fix a below-target unit margin.</p>
    <div className="sig-actions">
      {capacity > 0 && <button type="button" className="en-btn en-btn-green en-btn-sm" disabled={blocked} onClick={openPrice} aria-controls={priceId}><BadgePercent size={15} aria-hidden="true" /> Find minimum campaign price</button>}
      <button type="button" className="en-btn en-btn-plain en-btn-sm" disabled={blocked} onClick={() => downloadText(`meridian-volume-hurdle-${basis.source}.csv`, volumeHurdleCsv(report, basis), "text/csv;charset=utf-8")}><Download size={15} aria-hidden="true" /> Download volume check CSV</button>
    </div>
  </section>;
}

type Props = { guard: GuardCheck; basis: HurdleExportBasis; stale: boolean; busy: boolean; id: string; panel: RefObject<HTMLDetailsElement | null> };
export function GuardVolume({ guard, basis, stale, busy, id, panel }: Props) {
  const fieldId = useId(), [draft, setDraft] = useState<HurdleDraft>(blankHurdle), [checked, setChecked] = useState<{ report: VolumeHurdle; basis: HurdleExportBasis } | null>(null), [error, setError] = useState("");
  const priceId = useId(), pricePanel = useRef<HTMLDetailsElement>(null), blocked = stale || busy;
  function openPrice() {
    const panel = pricePanel.current;
    if (blocked || !panel) return;
    panel.open = true;
    panel.querySelector("summary")?.focus();
  }
  const costNote = basis.cost === "ledger" && basis.from && basis.to
    ? `Recorded cost at v${basis.ledgerVersion} · ${enDate(basis.from)} to ${enDate(basis.to)}. Other terms are assumptions.`
    : basis.cost === "ledger" ? "Recorded cost on an older or unavailable basis."
    : basis.source === "synthetic" ? "Synthetic or edited cost assumption." : "Manually entered cost assumption.";
  function edit(next: HurdleDraft) { setDraft(next); setError(""); setChecked(null); }
  function testVolume(event: FormEvent) {
    event.preventDefault(); if (blocked) return;
    setError(""); setChecked(null);
    try { setChecked({ report: calculateVolumeHurdle(guard, readHurdleDraft(draft)), basis }); }
    catch (failure) { setError(err(failure)); }
  }
  return <details className="sig-panel sig-guard-volume" id={id} ref={panel}>
    <summary className="runway-timing-head"><span className="runway-timing-icon"><BarChart3 size={19} aria-hidden="true" /></span><span><strong>Volume hurdle</strong><small>See whether enough campaign units fit in your limit.</small></span><span className="runway-timing-disclose"><span className="en-chip">What-if</span><ChevronDown size={16} aria-hidden="true" /></span></summary>
    <div className="sig-guard-volume-body">
      <p className="sig-quiet">Use the same selling window for the no-campaign and campaign cases. The hurdle matches the current-price total contribution without allowing a campaign loss. This is not a demand forecast or a stock reservation.</p>
      {stale && <p className="sig-note sig-amber">The checked campaign is on an older basis. Verify the inputs and run the campaign check again before testing or exporting volume.</p>}
      {error && <p className="sig-note sig-rose" role="alert">{error}</p>}
      <p role="status" className="en-sr">{checked && !stale && `Volume check ready. Minimum units: base ${checked.report.base.required === null ? "not reachable" : n(checked.report.base.required)}, stress ${checked.report.stress.required === null ? "not reachable" : n(checked.report.stress.required)}.`}</p>
      <div className="sig-guard-volume-grid">
        <form className="sig-panel sig-hurdle-form" aria-label="Volume assumptions" aria-describedby={`${fieldId}-basis`} onSubmit={testVolume}>
          <div><p className="en-kicker">01 / VOLUME ASSUMPTIONS</p><h3>Set the comparison</h3></div>
          <div className="sig-hurdle-context" id={`${fieldId}-basis`}>
            {basis.sku && basis.channel && <p className="sig-quiet"><strong>{basis.sku} · {customerChannels[basis.channel]}</strong></p>}
            <p className="sig-quiet">Checked prices: {enMoney(guard.input.current)} → {enMoney(guard.input.proposed)} · {units(guard.input.units)} planned.</p>
            <p className="sig-quiet">{costNote}</p>
          </div>
          <fieldset disabled={blocked}>
            <legend className="en-sr">Volume and additional campaign costs</legend>
            <div className="sig-fields">{hurdleKeys.map((key) => <div className="sig-field" key={key}><label htmlFor={`${fieldId}-${key}`}>{hurdleFields[key].label}</label><div className="sig-input-with-unit"><input id={`${fieldId}-${key}`} inputMode={hurdleFields[key].unit === "units" ? "numeric" : "decimal"} value={draft[key]} maxLength={12} placeholder="Enter value" onChange={(e) => edit({ ...draft, [key]: e.target.value })} /><span>{hurdleFields[key].unit}</span></div></div>)}</div>
            <p className="sig-quiet">The limit is your assumption, up to {n(priceLimits.units)} units. Include only costs not already in the checked campaign. Stress adds the extra cost to every campaign unit. Use 0 only when known.</p>
            <div className="sig-actions"><button type="submit" className="en-btn en-btn-green en-btn-sm" disabled={blocked}><Calculator size={15} aria-hidden="true" /> Check required volume</button>{basis.source === "synthetic" && <button type="button" className="en-btn en-btn-plain en-btn-sm" disabled={blocked} onClick={() => edit(exampleHurdle)}>Use synthetic volume inputs</button>}</div>
          </fieldset>
        </form>
        {checked ? <HurdleResult report={checked.report} basis={checked.basis} blocked={blocked} priceId={priceId} openPrice={openPrice} /> : <div className="sig-panel sig-empty sig-hurdle-empty"><BarChart3 size={25} aria-hidden="true" /><h3>Compare base and stress volume</h3><p>Set a limit and check the needed units. If each unit loses money, selling more will not solve it.</p></div>}
      </div>
      {checked && checked.report.input.capacity > 0 && <GuardPrice id={priceId} panel={pricePanel} volume={checked.report} basis={checked.basis} stale={stale} busy={busy} />}
      <p className="sig-quiet">This check is temporary. The separate Daily Command pin still saves only the checked Profit Guard campaign inputs. No price, stock figure or task changes here.</p>
    </div>
  </details>;
}
