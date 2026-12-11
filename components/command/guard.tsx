"use client";

import { useId, useRef, useState, type FormEvent } from "react";
import { BarChart3, Calculator, CircleAlert, History, Plus, Search, ShieldCheck } from "lucide-react";
import { customerChannels, enDate, enMoney } from "@/lib/customer";
import { calculateGuard, guardDraft, guardFields, guardKey, guardKeys, guardRules, readGuardDraft, type GuardBasis, type GuardDraft, type GuardInput, type GuardPosition } from "@/lib/command/guard";
import { priceLimits } from "@/lib/decision/price";
import type { CommandDesk, DeskEdit } from "@/lib/command/model";
import { GuardVolume } from "./guard-volume";
import { err } from "./ui";

const flags = { loss: "Loss risk", below_target: "Below target", meets_target: "Meets target" };
const percent = (n: number) => `${new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 }).format(n)}%`;
const windowOf = (b: GuardBasis) => `${b.from}/${b.to}`;
type Recorded = { key: string; version: number; cost: number; window: string | null };

type Props = {
  data: CommandDesk; product: string; search: (query: string) => void; example?: GuardInput; restored?: GuardPosition;
  busy: boolean; save: (edit: DeskEdit) => Promise<void>;
};
export function GuardView({ data, product, search, example, restored, busy, save }: Props) {
  const exampleKey = data.bases.find((b) => b.sku === "SKU-T03")?.key ?? "";
  const [sku, setSku] = useState(restored ? guardKey(restored.channel, restored.sku) : example ? exampleKey : "");
  const [filter, setFilter] = useState(product);
  const initial = restored?.input ?? example;
  const [inputs, setInputs] = useState<GuardDraft>(() => guardDraft(initial));
  const [result, setResult] = useState(() => initial ? calculateGuard(initial) : null);
  const basis = data.bases.find((b) => b.key === sku);
  const [recorded, setRecorded] = useState<Recorded | null>(() => restored?.costSource === "ledger" ? {
    key: guardKey(restored.channel, restored.sku), version: restored.version, cost: restored.input.cost,
    window: basis?.version === restored.version ? windowOf(basis) : null,
  } : null);
  const [assessedAt, setAssessedAt] = useState(restored?.version ?? data.head);
  const [message, setMessage] = useState(""), [failure, setFailure] = useState(""), [saving, setSaving] = useState(false);
  const costValid = basis?.unitCost != null && basis.unitCost <= priceLimits.unitCents;
  const priceValid = !!basis && basis.observedPrice > 0 && basis.observedPrice <= priceLimits.unitCents;
  const costChanged = recorded !== null && (!basis || basis.key !== recorded.key || basis.version !== recorded.version || basis.unitCost !== recorded.cost || recorded.window !== null && windowOf(basis) !== recorded.window);
  const stale = assessedAt !== data.head || costChanged;
  const modeledRisk = result && result.gap !== "meets_target";
  const blank = guardKeys.filter((k) => !inputs[k].trim()).length;
  const volumeId = useId(), volume = useRef<HTMLDetailsElement>(null);
  function openVolume() {
    if (!volume.current) return;
    volume.current.open = true;
    volume.current.querySelector("summary")?.focus();
  }
  function clear() { setResult(null); setFailure(""); setMessage(""); }
  function reset() { setSku(""); setInputs(guardDraft()); setRecorded(null); clear(); }
  function mutate(key: keyof GuardDraft, value: string) { setInputs((p) => ({ ...p, [key]: value })); if (key === "cost") setRecorded(null); clear(); }
  function calculate(event: FormEvent) {
    event.preventDefault(); clear();
    try {
      if (costChanged) throw new Error("Reload the recorded basis or explicitly enter an updated cost.");
      setResult(calculateGuard(readGuardDraft(inputs))); setAssessedAt(data.head); setMessage("Campaign checked with the assumptions shown.");
    } catch (error) { setFailure(err(error)); }
  }
  function applyBasis() {
    if (!basis || !(costValid || priceValid)) return;
    clear();
    setInputs((v) => ({ ...v, ...(priceValid ? { current: (basis.observedPrice / 100).toFixed(2) } : {}), ...(costValid ? { cost: (basis.unitCost! / 100).toFixed(2) } : {}) }));
    if (costValid) setRecorded({ key: basis.key, version: basis.version, window: windowOf(basis), cost: basis.unitCost! });
    setMessage(costValid ? "Recorded cost copied. Check it still applies and confirm the other assumptions." : "Observed price copied. No cost was transferred.");
  }
  async function pin() {
    if (!result || !basis || stale || busy || saving || !modeledRisk) return;
    setFailure(""); setMessage(""); setSaving(true);
    try {
      await save({ action: "guard", position: { sku: basis.sku, channel: basis.channel, version: data.head, costSource: recorded ? "ledger" : "manual", input: result.input }, revision: data.guardRevisions[basis.key] ?? 0, requestId: crypto.randomUUID() });
    } catch (error) { setFailure(err(error)); }
    finally { setSaving(false); }
  }
  return <section aria-labelledby="guard-heading" className="sig-view">
    <div className="sig-section-head"><div><p className="en-kicker">03 / CAMPAIGN DECISIONS</p><h2 id="guard-heading">Profit Guard</h2><p>Check a price before committing. Separate your recorded cost basis from assumptions.</p></div><span className="en-chip"><ShieldCheck size={14} aria-hidden="true" /> Simulation only</span></div>
    <div className="sig-guard-grid">
      <div className="sig-panel sig-guard-editor">
        <div className="sig-guard-product">
          <form onSubmit={(e) => { e.preventDefault(); search(filter.trim()); }} className="sig-product-search">
            <div className="sig-field"><label htmlFor="product-search">Find a product</label><input id="product-search" type="search" value={filter} maxLength={80} placeholder="SKU or product name" onChange={(e) => setFilter(e.target.value)} /></div>
            <button type="submit" className="en-btn en-btn-sm en-btn-plain" disabled={busy}><Search size={14} aria-hidden="true" /> Search</button>
            {product && <button type="button" className="en-btn en-btn-sm en-btn-plain" onClick={() => { setFilter(""); search(""); }} disabled={busy}>Clear search</button>}
          </form>
          <div className="sig-field"><label htmlFor="guard-product">Product and channel</label><select id="guard-product" value={sku} disabled={busy} onChange={(e) => { reset(); setSku(e.target.value); }}>
            <option value="">Unlinked check · manual inputs</option>{sku && !basis && <option value={sku} disabled>Selected SKU not in this result</option>}
            {data.bases.map((b) => <option key={b.key} value={b.key}>{b.sku} · {b.product} · {customerChannels[b.channel]}</option>)}
          </select></div>
          {data.basisCount > data.bases.length && <p className="sig-quiet">Showing {data.bases.length} of {data.basisCount} matches. Search a more specific SKU or name.</p>}
          {product && !busy && !data.basisCount && <p className="sig-quiet">No matching SKU or product in the cost window.</p>}
          {basis ? <div className="sig-basis"><p><strong>Recorded basis · v{basis.version}</strong> · {enDate(basis.from)} to {enDate(basis.to)}</p><p>{basis.covered}/{basis.lines} sales lines have linked cost evidence. Observed average sale price {enMoney(basis.observedPrice)}. {costValid ? `Recorded unit cost ${enMoney(basis.unitCost)}.` : "No usable unit cost to transfer."}</p>
            {(costValid || priceValid) && <button type="button" className="en-btn en-btn-sm en-btn-plain" onClick={applyBasis} disabled={busy}><History size={14} aria-hidden="true" /> {costValid ? priceValid ? "Use recorded price and cost" : "Use recorded cost" : "Use recorded price only"}</button>}
          </div> : <p className="sig-quiet">Calculate manually without a product, or select a saved SKU to pin a follow-up.</p>}
          <div className="sig-actions">{example && <button type="button" className="en-btn en-btn-sm en-btn-plain" onClick={() => {
            if (!exampleKey && product) { setFilter(""); search(""); }
            setSku(exampleKey || "guard:ty:SKU-T03"); setInputs(guardDraft(example)); setRecorded(null); clear(); setMessage("Synthetic campaign assumptions loaded. They are not historical SKU costs.");
          }} disabled={busy}>Load synthetic assumptions</button>}<button type="button" className="en-btn en-btn-sm en-btn-plain" onClick={reset}>New check</button></div>
        </div>
        <form onSubmit={calculate} className="sig-guard-form" aria-label="Campaign assumptions" aria-describedby="guard-input-note"><div className="sig-fields">{guardKeys.map((key) => <div className="sig-field" key={key}>
          <label htmlFor={`guard-${key}`}>{guardFields[key].label}</label><div className="sig-input-with-unit"><input id={`guard-${key}`} inputMode={guardFields[key].unit === "units" ? "numeric" : "decimal"} value={inputs[key]} maxLength={13} placeholder="Enter value" onChange={(e) => mutate(key, e.target.value)} /><span>{guardFields[key].unit}</span></div>
        </div>)}</div>
        <p id="guard-input-note" className="sig-quiet">Enter comparable prices after seller discounts. The return reserve is expected return cost as a share of price, not the return rate. Blank inputs are unknown; enter 0 only for a known zero.</p>
        <button className="en-btn en-btn-green" type="submit"><Calculator size={16} aria-hidden="true" /> Check campaign</button></form>
        {message && <p className="sig-note" role="status">{message}</p>}{failure && <p className="sig-note sig-rose" role="alert">{failure}</p>}
      </div>
      <aside className="sig-panel sig-guard-output" aria-label="Profit Guard results">
        {!result ? <div className="sig-empty"><ShieldCheck size={26} aria-hidden="true" /><h3>Run a campaign check</h3><p>{blank ? `${blank} required ${blank === 1 ? "input is" : "inputs are"} blank. ` : ""}Check the assumptions to see unit contribution and the first price that meets your target.</p></div> : <>
          <div className={`sig-outcome ${result.gap === "loss" ? "sig-outcome-loss" : result.gap === "below_target" ? "sig-outcome-amber" : ""}`}><span className="en-chip"><CircleAlert size={13} aria-hidden="true" /> {flags[result.gap]}</span><strong>{enMoney(result.campaign)}</strong><p>Estimated contribution per campaign unit</p><small>{example ? "Synthetic example or edited assumptions" : recorded ? `Linked cost at v${recorded.version}; other inputs are assumptions` : "Manually entered assumptions"}</small></div>
          <dl className="sig-output-metrics"><div><dt>Current contribution / unit</dt><dd>{enMoney(result.current)}</dd></div><div><dt>Campaign margin</dt><dd>{percent(result.margin)}</dd></div><div><dt>Campaign result · {result.input.units} units</dt><dd>{enMoney(result.period)}</dd></div><div><dt>Change vs. current at same quantity</dt><dd>{enMoney(result.change)}</dd></div><div><dt>Break-even price</dt><dd>{enMoney(result.breakEven)}</dd></div><div><dt>First price meeting {percent(result.input.target / 100)}</dt><dd>{enMoney(result.targetPrice)}</dd></div></dl>
          <p className="sig-guard-next">{modeledRisk ? <><strong>Next check:</strong> Revisit price, per-unit costs or the return reserve before approving the campaign. {result.targetPrice === null && "No price within the model limits reaches this target."}</> : <><strong>Meets the stated target.</strong> Recheck the assumptions before using the price.</>}</p>
          <div className="sig-actions">
            <button type="button" className="en-btn en-btn-plain en-btn-sm" onClick={openVolume} disabled={stale || busy} aria-controls={volumeId}><BarChart3 size={15} aria-hidden="true" /> Test campaign volume</button>
            {modeledRisk && <button type="button" className="en-btn en-btn-plain en-btn-sm" disabled={!basis || stale || saving || busy} onClick={pin}><Plus size={15} aria-hidden="true" /> {saving ? "Saving…" : "Add to Daily Command"}</button>}
          </div>
        </>}
        {((result && stale) || costChanged) && <p className="sig-note sig-amber">The basis is no longer current or selected. Verify the assumptions and recheck before saving a follow-up.</p>}
        <p className="sig-method">{guardRules} · Commission and return reserve are rounded up together to the next kuruş. Product, shipping, ads and other unit costs are deducted separately. No fixed overhead or demand forecast. No prices are changed.</p>
      </aside>
    </div>
    {result && <GuardVolume key={`${sku}/${assessedAt}/${guardKeys.map((k) => result.input[k]).join("/")}`} id={volumeId} panel={volume} guard={result} stale={stale} busy={busy || saving}
      basis={{ source: example ? "synthetic" : "private", ledgerVersion: assessedAt, sku: basis?.sku, channel: basis?.channel, cost: recorded ? "ledger" : "manual",
        ...(recorded && basis && !costChanged ? { from: basis.from, to: basis.to } : {}) }} />}
  </section>;
}
