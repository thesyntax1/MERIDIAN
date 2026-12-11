"use client";

import { useRef, useState, type ChangeEvent, type FormEvent } from "react";
import { ArrowRightLeft, Calculator, Download, FileUp, FlaskConical, Plus, RotateCcw } from "lucide-react";
import { number, percent } from "@/lib/commerce";
import { decisionFilename, maxSheetBytes, priceCsv, readPriceSheet, writePriceSheet, type PriceContext } from "@/lib/decision/exports";
import { comparePrices, parsePriceInput, planDraft, priceChoices, priceFields, priceLimits, priceRules, samplePriceInput, volumeDraft, volumeFields, type PriceComparison, type PriceDraft, type PriceInput, type PriceProjection, type VolumeDraft } from "@/lib/decision/price";
import { amount, LedgerErrorNote, signed } from "../ledger/common";
import { SectionTitle } from "../ui";
import { downloadBlob } from "../workspace";
import { SaveTrial } from "../trials/save";

const contextMessage = "Planlar gerçekleşen kayıtlardan ayrı; fiyat, sipariş ya da defter satırı değiştirmez.";
const volumesLabel = { low: "Düşük", base: "Baz", high: "Yüksek" };
const inputUnit = { units: "adet", money: "TL", rate: "%" };
function Fields<K extends string>({ schema, values, group, onEdit }: { schema: Record<K, { label: string; kind: keyof typeof inputUnit }>; values: Record<K, string>; group: string; onEdit: (key: K, value: string) => void }) {
  return <div className="price-fields">{(Object.keys(schema) as K[]).map((key) => {
    const { label, kind } = schema[key];
    return <label className="field-label price-field" key={key}><span>{label}</span><span className="price-field-control"><input className="ledger-select" inputMode={kind === "units" ? "numeric" : "decimal"} aria-label={`${group} · ${label}`} value={values[key]}
      placeholder={kind === "units" ? "0" : "0,00"} maxLength={12} onChange={(event) => onEdit(key, event.target.value)} /><span>{inputUnit[kind]}</span></span></label>;
  })}</div>;
}
function Threshold({ item, format }: { item: PriceProjection["targetPrice"]; format: (n: number) => string }) {
  return item.value === null ? <span className="price-notice">Bu varsayımlarla ulaşılamaz</span> : <>{format(item.value)}{item.outside && <small className="price-notice">Model sınırının dışında</small>}</>;
}
function Projection({ plan, goal, view }: { plan: "A" | "B"; goal: number; view: PriceProjection }) {
  return <div className="price-projection" aria-label={`Plan ${plan} sonuçları`}>
    <div className="price-projection-head"><div><span className="badge badge-neutral">PLAN {plan} · VARSAYIM</span><h3>Baz adet sonucu</h3></div><strong className={view.quantities.base.earnings < 0 ? "negative-text" : ""}>{signed(view.quantities.base.earnings)}</strong></div>
    <dl className="detail-list"><div><dt>İndirim sonrası fiyat / adet</dt><dd>{amount(view.evaluatedUnitPrice)}</dd></div><div><dt>Oransal kesinti / adet</dt><dd>{amount(view.deductionUnit)}</dd></div>
      <div><dt>Ürün, kargo ve diğer gider / adet</dt><dd>{amount(view.variable)}</dd></div><div><dt>Sabit gider öncesi katkı / adet</dt><dd>{signed(view.contribution)}</dd></div>
      <div><dt>Baz adette başabaş liste fiyatı</dt><dd><Threshold item={view.breakEvenPrice} format={amount} /></dd></div>
      <div><dt>Bu fiyatta başabaş satış adedi</dt><dd><Threshold item={view.breakEvenUnits} format={(n) => `${number(n)} adet`} /></dd></div>
      <div><dt>{amount(goal)} hedef için liste fiyatı (baz adet)</dt><dd><Threshold item={view.targetPrice} format={amount} /></dd></div>
      <div><dt>{amount(goal)} hedef için satış adedi (bu fiyat)</dt><dd><Threshold item={view.targetUnits} format={(n) => `${number(n)} adet`} /></dd></div>
    </dl>
    <ul className="price-volumes" aria-label={`Plan ${plan} hacim senaryoları`}>{priceChoices.map((key) => {
      const q = view.quantities[key];
      return <li key={key} data-volume={key}><div><strong>{volumesLabel[key]}</strong><small>{number(q.units)} adet</small></div>
        <div><strong className={q.earnings < 0 ? "negative-text" : ""}>{signed(q.earnings)}</strong><small>Model marjı {q.margin === null ? "—" : percent(q.margin)}</small></div></li>;
    })}</ul>
  </div>;
}

export function PricingDesk({ context, observedUnitPrice, product, hasBasis }: { context: PriceContext; observedUnitPrice: number | null; product: string; hasBasis: boolean }) {
  const sample = context.boundary.demo;
  const [volumes, setVolumes] = useState<VolumeDraft>(() => volumeDraft(sample ? samplePriceInput.volumes : undefined));
  const [a, setA] = useState<PriceDraft>(() => planDraft(sample ? samplePriceInput.a : undefined));
  const [b, setB] = useState<PriceDraft | null>(() => sample && samplePriceInput.b ? planDraft(samplePriceInput.b) : null);
  const [projection, setProjection] = useState<PriceComparison | null>(() => sample ? comparePrices(samplePriceInput) : null);
  const [error, setError] = useState(""), [message, setMessage] = useState(""), [reading, setReading] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  const resetResult = () => { setProjection(null); setError(""); setMessage(""); };
  function apply(input: PriceInput, note: string) {
    setVolumes(volumeDraft(input.volumes)); setA(planDraft(input.a)); setB(input.b && planDraft(input.b));
    setProjection(comparePrices(input)); setError(""); setMessage(note);
  }
  function submit(event: FormEvent) {
    event.preventDefault(); setError(""); setMessage("");
    try { setProjection(comparePrices(parsePriceInput(volumes, a, b))); setMessage("Fiyat planları hesaplandı."); }
    catch (failure) { setProjection(null); setError(failure instanceof Error ? failure.message : "Varsayımları denetleyin."); }
  }
  function store(kind: "csv" | "json") {
    if (!projection) return;
    const body = kind === "csv" ? priceCsv(context, projection.data) : writePriceSheet(context, projection.data);
    downloadBlob(decisionFilename("fiyat-planlari", context, kind), new Blob([body], { type: kind === "csv" ? "text/csv;charset=utf-8" : "application/json;charset=utf-8" }));
  }
  async function load(event: ChangeEvent<HTMLInputElement>) {
    const selected = event.target.files?.[0]; event.target.value = "";
    if (!selected) return;
    setReading(true); setError(""); setMessage("");
    try {
      if (selected.size > maxSheetBytes) throw new Error("Senaryo dosyası en fazla 12 KB olabilir.");
      apply(readPriceSheet(context, await selected.text()), "Senaryo aynı ürün ve kesim için açıldı; deftere yazılmadı.");
    } catch (failure) { setError(failure instanceof Error ? failure.message : "Dosya okunamadı."); }
    finally { setReading(false); }
  }
  const useObserved = observedUnitPrice !== null && observedUnitPrice > 0 && observedUnitPrice <= priceLimits.unitCents;
  return <section className="panel price-desk" id="fiyat-studyosu" aria-label="Fiyat Stüdyosu">
    <SectionTitle title="Fiyat Stüdyosu" caption={`${product} · ${context.focus.sku} · ${contextMessage}`}><span className="badge price-badge"><FlaskConical size={14} /> VARSAYIM</span></SectionTitle>
    <div className="price-intro"><p>{sample ? "A ve B, tarihsel SKU tutarları değil, sentetik örnek girdilerdir. " : "Boş alan sıfır değildir; uygulanmayan gider ve oranlar için 0 yazın. "}Aynı düşük, baz ve yüksek satış adedinde iki planı sınayın.</p>
      {useObserved && <button type="button" className="button button-neutral button-compact" disabled={reading} onClick={() => {
        resetResult(); setA((past) => ({ ...past, list: (observedUnitPrice / 100).toFixed(2).replace(".", ","), discount: "0" }));
        setMessage("A’da liste fiyatı, indirim sonrası ortalama oldu. İndirim 0; gider ve oranlar aktarılmadı.");
      }}><ArrowRightLeft size={14} /> {amount(observedUnitPrice)} ortalamayı A’ya al</button>}</div>
    <form className="price-form" aria-label="Fiyat varsayımları" onSubmit={submit}>
      <fieldset disabled={reading} className="price-common"><legend>Hacim ve hedef · iki plan için ortak</legend><Fields schema={volumeFields} values={volumes} group="Ortak" onEdit={(key, value) => { resetResult(); setVolumes((past) => ({ ...past, [key]: value })); }} /></fieldset>
      <div className={`price-plans${b ? " price-two" : ""}`}>
        <fieldset disabled={reading}><legend>Plan A</legend><Fields schema={priceFields} values={a} group="Plan A" onEdit={(key, value) => { resetResult(); setA((past) => ({ ...past, [key]: value })); }} /></fieldset>
        {b && <fieldset disabled={reading}><legend>Plan B</legend><Fields schema={priceFields} values={b} group="Plan B" onEdit={(key, value) => { resetResult(); setB((past) => past && ({ ...past, [key]: value })); }} /></fieldset>}
      </div>
      <div className="price-tools"><button type="submit" className="button button-primary" disabled={reading}><Calculator size={16} /> Planları hesapla</button>
        <button type="button" className="button button-neutral" disabled={reading} onClick={() => { resetResult(); setB(b ? null : { ...a }); }}>{!b && <Plus size={15} />}{b ? "Plan B’yi kaldır" : "A’dan Plan B oluştur"}</button>
        {sample ? <button type="button" className="text-link" disabled={reading} onClick={() => apply(samplePriceInput, "Sentetik varsayımlar geri yüklendi.")}><RotateCcw size={14} /> Örnek girdileri yükle</button>
          : <button type="button" className="text-link" disabled={reading} onClick={() => { resetResult(); setA(planDraft()); setB(null); setVolumes(volumeDraft()); }}><RotateCcw size={14} /> Girdileri temizle</button>}
      </div>
    </form>
    <div className="price-file-tools"><input ref={file} type="file" accept="application/json,.json" aria-label="Yerel senaryo JSON dosyası" hidden onChange={load} />
      <button type="button" className="button button-neutral button-compact" disabled={reading} onClick={() => file.current?.click()}><FileUp size={14} /> {reading ? "Dosya okunuyor…" : "Senaryo dosyası aç"}</button>
      <button type="button" className="button button-neutral button-compact" disabled={!projection || reading} onClick={() => store("json")}><Download size={14} /> Senaryoyu indir</button>
      <button type="button" className="button button-neutral button-compact" disabled={!projection || reading} onClick={() => store("csv")}><Download size={14} /> Fiyat raporu CSV</button>
    </div>
    {error && <div className="price-feedback"><LedgerErrorNote>{error}</LedgerErrorNote></div>}
    {message && <p className="price-feedback" role="status">{message}</p>}
    {projection ? <div className="price-results"><div className="price-results-head"><div><h3>Hacim duyarlılığı ve karar eşikleri</h3><small>Gerçek kazanım veya talep tahmini değil · {priceRules}</small></div>
      {projection.delta !== null && <div className="price-difference"><small>B − A · baz adet</small><strong>{signed(projection.delta)}</strong></div>}</div>
      <div className={`price-plans${projection.b ? " price-two" : ""}`}><Projection plan="A" goal={projection.data.volumes.goal} view={projection.a} />{projection.b && <Projection plan="B" goal={projection.data.volumes.goal} view={projection.b} />}</div></div>
      : <p className="price-feedback">Geçerli girdilerle hesaplandığında eşikler burada görünür.</p>}
    {projection && <SaveTrial context={context} projection={projection} product={product} hasBasis={hasBasis} />}
    <p className="price-method">Komisyon ve iade karşılığı indirim sonrası fiyattan, birlikte, adet başına yukarı kuruşa yuvarlanır. İade karşılığı bir gider varsayımıdır. Model marjı, plan sonucunun iade karşılığı öncesi indirimli ciroya oranıdır. En çok {number(priceLimits.units)} adet ve {amount(priceLimits.unitCents)} liste fiyatı modellenir. Kapsam veya ürün değişince taslak kapanır. Yerel dosyayı yalnız aynı SKU, kanal ve kesimde açabilirsiniz; sunucuya yüklenmez.</p>
  </section>;
}
