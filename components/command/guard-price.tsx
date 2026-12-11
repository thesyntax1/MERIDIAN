"use client";

import { useId, useState, type FormEvent, type ReactNode, type RefObject } from "react";
import { BadgePercent, Calculator, ChevronDown, Download } from "lucide-react";
import { calculateCampaignPrice, campaignPriceCsv, readPriceTrialDraft, type CampaignPriceTrial, type PriceThreshold, type PriceTrialDraft } from "@/lib/command/campaign-price";
import type { HurdleExportBasis, VolumeHurdle } from "@/lib/command/volume-hurdle";
import { enInt, enMoney } from "@/lib/customer";
import { priceLimits } from "@/lib/decision/price";
import { downloadText, err } from "./ui";

const blank: PriceTrialDraft = { units: "", ceiling: "" };
const trackNames = { base: "Base", stress: "Stress" };
const quantity = (n: number) => `${enInt(n)} ${n === 1 ? "unit" : "units"}`;
const moneyDelta = (n: number) => `${n > 0 ? "+" : ""}${enMoney(n)}`;
const reason = (status: PriceThreshold["status"]) => ({
  within_ceiling: "Within ceiling",
  above_ceiling: "Above ceiling",
  no_retention: "Fees and reserve leave no retained price",
  outside_model: "No price within the model limit",
  margin_unreachable: "Unit margin cannot reach the target with these terms",
})[status];
const display = (p: PriceThreshold) => p.price === null ? "Not reachable" : enMoney(p.price);

function PriceResult({ report, basis, busy }: { report: CampaignPriceTrial; basis: HurdleExportBasis; busy: boolean }) {
  const { base, stress, input, volume } = report, { guard, goal } = volume;
  const target = `${guard.input.target / 100}%`, pick = stress.joint;
  const row = (name: string, b: ReactNode, s: ReactNode) => <tr><th scope="row">{name}</th><td>{b}</td><td>{s}</td></tr>;
  const cell = (p: PriceThreshold) => <><strong>{display(p)}</strong><small className={p.status === "within_ceiling" ? undefined : "sig-price-warning"}>{reason(p.status)}</small></>;
  const rounding = (["base", "stress"] as const).filter((t) => report[t].joint.status === "within_ceiling" && !report[t].atCeiling.meetsMargin).map((t) => trackNames[t]);
  const priceVerdict = pick.status === "within_ceiling" ? "Stress price fits the ceiling" : pick.status === "above_ceiling" ? "Stress price exceeds the ceiling" : "Stress cannot meet both checks in the model";
  return <section className="sig-panel sig-price-result" aria-label="Fixed-volume price results">
    <div className="runway-card-head"><div><p className="en-kicker">02 / MINIMUM PRICE</p><h4>What price works at {quantity(input.units)}?</h4></div><span className="en-chip">After discounts</span></div>
    <div className={`sig-note sig-price-verdict ${pick.status === "within_ceiling" ? "" : "sig-amber"}`}>
      <strong>{priceVerdict}</strong>
      <p>{pick.status === "within_ceiling" ? `${enMoney(pick.price)} is the first price that meets both the total contribution goal and the unit margin target in stress. It also meets both in base.`
        : pick.status === "above_ceiling" ? `At this quantity, ${enMoney(pick.price)} is the first stress price that meets both checks, ${enMoney(pick.price - input.ceiling)} above your ceiling.`
        : `${reason(pick.status)}. No matching stress price is offered.`}</p>
    </div>
    <table className="sig-hurdle-table sig-price-table"><caption className="en-sr">Exact minimum prices and comparisons at the checked price and price ceiling</caption>
      <thead><tr><th scope="col">Price check</th><th scope="col">Base costs</th><th scope="col">Stress costs</th></tr></thead><tbody>
        {row("First price for contribution goal", cell(base.contribution), cell(stress.contribution))}
        {row(`First price for goal + ${target} unit margin`, cell(base.joint), cell(stress.joint))}
        {row(`Total at checked price · ${enMoney(guard.input.proposed)}`, enMoney(base.atChecked.total), enMoney(stress.atChecked.total))}
        {row(`Total at ceiling · ${enMoney(input.ceiling)}`, enMoney(base.atCeiling.total), enMoney(stress.atCeiling.total))}
        {row("At ceiling minus goal", moneyDelta(base.atCeiling.delta), moneyDelta(stress.atCeiling.delta))}
        {row("Unit margin at ceiling", base.atCeiling.meetsMargin ? "Meets target" : "Below target", stress.atCeiling.meetsMargin ? "Meets target" : "Below target")}
      </tbody></table>
    {rounding.length > 0 && <p className="sig-note sig-amber">{rounding.join(" and ")}: a lower price meets both checks, but the ceiling price misses the unit margin because of fee rounding.</p>}
    <p className="sig-quiet">Goal: {enMoney(goal)}, after the one-off cost of {enMoney(volume.input.setup)}. Unit margin excludes that one-off cost. Because fees round to kuruş, check any different price on its own.</p>
    <div className="sig-actions"><button type="button" className="en-btn en-btn-sm en-btn-plain" disabled={busy} onClick={() => downloadText(`meridian-campaign-price-${basis.source}.csv`, campaignPriceCsv(report, basis), "text/csv;charset=utf-8")}><Download size={14} aria-hidden="true" /> Download price check CSV</button></div>
  </section>;
}

type Props = { id: string; panel: RefObject<HTMLDetailsElement | null>; volume: VolumeHurdle; basis: HurdleExportBasis; stale: boolean; busy: boolean };
export function GuardPrice({ id, panel, volume, basis, stale, busy }: Props) {
  const formId = useId(), [draft, setDraft] = useState<PriceTrialDraft>(blank), [trial, setTrial] = useState<CampaignPriceTrial | null>(null), [error, setError] = useState("");
  const { input: { capacity, stressCost }, goal } = volume, blocked = stale || busy;
  function edit(next: PriceTrialDraft) { setDraft(next); setTrial(null); setError(""); }
  function check(e: FormEvent) {
    e.preventDefault();
    if (blocked) return;
    setTrial(null); setError("");
    try { setTrial(calculateCampaignPrice(volume, readPriceTrialDraft(draft))); }
    catch (failure) { setError(err(failure)); }
  }
  return <details ref={panel} id={id} className="sig-panel sig-guard-price">
    <summary className="runway-timing-head"><span className="runway-timing-icon"><BadgePercent size={18} aria-hidden="true" /></span><span><strong>Price at a fixed volume</strong><small>Find the first price that meets your goals at one assumed quantity.</small></span><span className="runway-timing-disclose"><ChevronDown size={16} aria-hidden="true" /></span></summary>
    <div className="sig-price-body">
      {stale && <p className="sig-note sig-amber">The campaign basis changed. Recheck the campaign and volume before testing or exporting a price.</p>}
      <div className="sig-guard-volume-grid">
        <form aria-label="Fixed-volume price assumptions" className="sig-panel sig-price-form" onSubmit={check} aria-describedby={`${formId}-basis`}>
          <div><p className="en-kicker">01 / FIXED VOLUME</p><h4>Choose the test quantity and ceiling</h4></div>
          <p id={`${formId}-basis`} className="sig-quiet">Same {enMoney(goal)} contribution goal, {enMoney(stressCost)} extra stress cost per unit and checked volume limit of {quantity(capacity)}. Neither the limit nor the test quantity is a sales forecast.</p>
          <fieldset disabled={blocked}>
            <legend className="en-sr">Price check inputs</legend>
            <div className="sig-field"><label htmlFor={`${formId}-units`}>Fixed campaign units</label><input id={`${formId}-units`} inputMode="numeric" value={draft.units} maxLength={7} placeholder="Enter units" onChange={(e) => edit({ ...draft, units: e.target.value })} /></div>
            <button type="button" className="en-btn en-btn-sm en-btn-plain sig-price-use-limit" onClick={() => edit({ ...draft, units: String(capacity) })}>Use the {enInt(capacity)}-unit limit</button>
            <div className="sig-field"><label htmlFor={`${formId}-ceiling`}>Price ceiling / unit</label><div className="sig-input-with-unit"><input id={`${formId}-ceiling`} inputMode="decimal" value={draft.ceiling} maxLength={13} placeholder="After seller discounts" onChange={(e) => edit({ ...draft, ceiling: e.target.value })} /><span>TRY</span></div></div>
            <p className="sig-quiet">Enter an after-discount price up to {enMoney(priceLimits.unitCents)}. Every modeled unit sells at the same price.</p>
            <div className="sig-actions"><button type="submit" className="en-btn en-btn-sm en-btn-green"><Calculator size={14} aria-hidden="true" /> Check prices</button></div>
          </fieldset>
          {error && !stale && <p className="sig-note sig-rose" role="alert">{error}</p>}
          <p role="status" className="en-sr">{trial && !stale && `Price check ready. Stress price for both goals: ${display(trial.stress.joint)}. ${reason(trial.stress.joint.status)}.`}</p>
        </form>
        {trial && !stale ? <PriceResult report={trial} basis={basis} busy={blocked} /> : <div className="sig-panel sig-empty sig-hurdle-empty"><BadgePercent size={24} aria-hidden="true" /><h4>Separate contribution from unit margin</h4><p>See the lowest price for each check in base and stress. A price that covers the campaign goal can still miss the unit margin target.</p></div>}
      </div>
      <p className="sig-quiet">Model only. Neither the check nor its download changes a price, stock, the checked campaign or Daily Command.</p>
    </div>
  </details>;
}
