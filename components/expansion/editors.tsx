"use client";

import { useId, useState, type FormEvent, type ReactNode } from "react";
import { Check, ClipboardCheck, Globe2, Settings2, Trash2, UserRound } from "lucide-react";
import { Dialog } from "../ui";
import { checks, cleanText, currencies, emptyProofs, expansionLimits, inputDecimal, newPlan, planDay, readLaunchAction, readMarket, readPlan, regions, routes, scaledNumber, suggestedCurrency, todayForPlan, updatedProofs, type Currency, type ExpansionPlan, type LaunchAction, type Market, type Region } from "@/lib/expansion/model";
import { proofLabels } from "@/lib/expansion/presentation";

export function Field({ name, label, children, help }: { name: string; label: string; children: (id: string) => ReactNode; help?: string }) {
  const id = `${useId()}-${name}`;
  return <div className="exp-field"><label htmlFor={id}>{label}</label>{children(id)}{help && <small>{help}</small>}</div>;
}
function Text({ name, label, value = "", max = 80, auto = false, type = "text", readOnly }: { name: string; label: string; value?: string; max?: number; auto?: boolean; type?: "text" | "date"; readOnly?: boolean }) {
  return <Field name={name} label={label}>{(id) => <input id={id} name={name} type={type} defaultValue={value} maxLength={max} readOnly={readOnly} data-dialog-autofocus={auto ? "" : undefined} />}</Field>;
}
function Decimal({ name, label, value, digits, help, readOnly }: { name: string; label: string; value?: number; digits: number; help?: string; readOnly?: boolean }) {
  return <Field name={name} label={label} help={help}>{(id) => <input id={id} name={name} type="text" inputMode={digits ? "decimal" : "numeric"} defaultValue={value === undefined ? "" : inputDecimal(value, digits)} maxLength={20} readOnly={readOnly} />}</Field>;
}
function CurrencyOptions() { return Object.keys(currencies).map((code) => <option value={code} key={code}>{code}</option>); }
const formValue = (data: FormData, name: string) => String(data.get(name) ?? "");
const displayError = (error: unknown) => error instanceof Error ? error.message : "Plan değişikliği uygulanamadı.";

function Editor({ run, children, dismiss, action = "Değişiklikleri uygula", extra }: { run: (data: FormData) => void; children: ReactNode; dismiss: () => void; action?: string; extra?: ReactNode }) {
  const [error, setError] = useState("");
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    try { run(new FormData(event.currentTarget)); } catch (e) { setError(displayError(e)); }
  }
  return <form noValidate className="exp-editor" onSubmit={submit}>
    {children}
    {error && <div className="exp-feedback exp-error" role="alert">{error}</div>}
    <div className="exp-editor-actions">{extra}<button type="button" className="button button-neutral" onClick={dismiss}>Vazgeç</button><button className="button button-primary" type="submit"><Check size={16} aria-hidden="true" />{action}</button></div>
  </form>;
}

export function PlanEditor({ plan, onClose, onSave }: { plan: ExpansionPlan; onClose: () => void; onSave: (plan: ExpansionPlan) => void }) {
  const digits = currencies[plan.base], [detach, setDetach] = useState(false);
  const locked = !!plan.basis && !detach;
  return <Dialog title="Plan ayarları" description={`Rapor para birimi ${plan.base}. Başka bir rapor parası istiyorsanız ayrı bir plan açın.`} icon={Settings2} onClose={onClose}>
    <Editor dismiss={onClose} run={(data) => {
      const v = (name: string) => formValue(data, name), sku = locked ? plan.sku : cleanText(v("sku"), 80, "Ürün kodu");
      const changed = sku !== plan.sku, next = { ...plan };
      if (detach) delete next.basis;
      if (changed) delete next.followups;
      onSave(readPlan({ ...next, title: v("title"), sku, on: locked && plan.basis?.rate ? plan.on : v("on"),
        cost: locked ? plan.cost : scaledNumber(v("cost"), digits, "Birim ürün maliyeti", expansionLimits.price), budget: scaledNumber(v("budget"), digits, "Sermaye sınırı", expansionLimits.capital),
        capacity: scaledNumber(v("capacity"), 0, "Adet sınırı", expansionLimits.capacity), rateShockBps: scaledNumber(v("rateShock"), 2, "Kur düşüşü", 9_900),
        returnShockBps: scaledNumber(v("returnShock"), 2, "İade artışı", 10_000),
        ...(changed && { selected: [], markets: plan.markets.map((market) => ({ ...market, proofs: emptyProofs() })) }) }));
    }}>
      <div className="exp-fields"><Text name="title" label="Plan adı" value={plan.title} auto max={60} /><Text name="sku" label="Ürün kodu" value={plan.sku} readOnly={locked} /><Text name="on" label="Plan günü" type="date" value={plan.on} readOnly={locked && !!plan.basis?.rate} />
        <Decimal name="cost" label={`Birim ürün maliyeti (${plan.base})`} value={plan.cost} digits={digits} readOnly={locked} /><Decimal name="budget" label={`Sermaye sınırı (${plan.base})`} value={plan.budget} digits={digits} /><Decimal name="capacity" label="Adet sınırı" value={plan.capacity} digits={0} />
      </div>
      {plan.basis && <><p className="exp-editor-note">Maliyet ve SKU sabit kesime bağlı. {plan.basis.rate ? "Plan günü ve dönüşüm kuru, maliyet dayanağından birlikte düzenlenir." : ""}</p>
        <label className="exp-check-field"><input type="checkbox" checked={detach} onChange={(e) => setDetach(e.target.checked)} /> Bağlantıyı kaldır ve maliyeti elle yönet</label>
        {detach && <p className="exp-notice">Kaydederken tutar varsayım olarak işaretlenecek. Özel planın çalışma alanı sınırı korunur.</p>}</>}
      <p className="exp-editor-note">Ürün kodu değişirse sepet, takipler ve eski ürüne ait dayanaklar temizlenir.</p>
      <fieldset><legend>Stres varsayımları</legend><div className="exp-fields"><Decimal name="rateShock" label="Yabancı kur düşüşü (%)" value={plan.rateShockBps} digits={2} /><Decimal name="returnShock" label="İade artışı (yüzde puan)" value={plan.returnShockBps} digits={2} /></div></fieldset>
      <p className="exp-editor-note">Plan günü, kur teklifinin yaşını belirler. Stres, defteri veya fiilî satış fiyatını değiştirmez.</p>
    </Editor>
  </Dialog>;
}

export function NewPlanEditor({ onClose, onCreate }: { onClose: () => void; onCreate: (plan: ExpansionPlan) => void }) {
  return <Dialog title="Yeni plan" description="Açık planın yerini boş bir plan alır. Önceki planı saklamak için JSON olarak indirin veya bu cihaza kaydedin." onClose={onClose} icon={Globe2}>
    <Editor action="Boş planı aç" dismiss={onClose} run={(data) => onCreate(newPlan(formValue(data, "base") as Currency, todayForPlan()))}>
      <Field name="base" label="Rapor para birimi">{(id) => <select name="base" id={id} defaultValue="TRY" data-dialog-autofocus=""><CurrencyOptions /></select>}</Field>
    </Editor>
  </Dialog>;
}

export function MarketEditor({ plan, seed, editId, onClose, onSave, onRemove }: { plan: ExpansionPlan; seed?: Market; editId?: string; onClose: () => void; onSave: (market: Market) => void; onRemove: () => void }) {
  const [region, setRegion] = useState<Region>(seed?.region ?? "DE");
  const [currency, setCurrency] = useState<Currency>(seed?.currency ?? suggestedCurrency[region]);
  const source = seed?.currency === currency ? seed : undefined;
  const quote = source?.rate;
  const digits = currencies[currency];
  const current = editId ? seed : undefined;
  const foreign = currency !== plan.base;
  const title = editId ? "Senaryoyu düzenle" : seed ? "Alternatif senaryo" : "Pazar senaryosu ekle";
  return <Dialog title={title} description="Oran ve ücretler senaryo girdisidir. Birebir geçerli vergi, kur veya kanal tarifesi değildir." variant="drawer" icon={Globe2} onClose={onClose}>
    <Editor action={editId ? "Senaryoyu güncelle" : "Senaryoyu ekle"} dismiss={onClose} extra={editId && <button type="button" className="button button-neutral exp-editor-delete" onClick={onRemove}><Trash2 size={15} aria-hidden="true" /> Kaldır</button>} run={(data) => {
      const v = (name: string) => formValue(data, name);
      const q = v("rate").trim(), ref = v("rateRef").trim();
      const rate = foreign && (q || ref) ? { micros: scaledNumber(q, 6, "Kur", expansionLimits.rate, 1), on: planDay(v("rateOn"), "Kur günü"), ref: cleanText(ref, 80, "Kur notu") } : null;
      const sal = (key: string, label: string, min = 0) => scaledNumber(v(key), digits, label, expansionLimits.price, min);
      const pct = (key: string, label: string) => scaledNumber(v(key), 2, label, 10_000);
      const raw = readMarket({ id: editId ?? `m-${globalThis.crypto.randomUUID()}`, name: v("name"), region, route: v("route"), currency, rate,
        units: scaledNumber(v("units"), 0, "Deneme adedi", expansionLimits.units, 1), price: sal("price", "Brüt birim fiyat", 1), taxBps: pct("tax", "Satış vergisi"),
        feeBps: pct("fee", "Kanal komisyonu"), returnBps: pct("returns", "İade oranı"), ship: sal("ship", "Sevkiyat"), duty: sal("duty", "Gümrük ve işlem"),
        acquisition: sal("acquisition", "Edinim"), returnCost: sal("returnCost", "İade işlem bedeli"),
        launch: scaledNumber(v("launch"), currencies[plan.base], "Tek seferlik kurulum", expansionLimits.capital), proofs: emptyProofs() }, plan.base);
      onSave({ ...raw, proofs: updatedProofs(current, raw) });
    }}>
      <div className="exp-fields">
        <Text name="name" label="Senaryo adı" value={seed ? editId ? seed.name : `${seed.name.slice(0, 47)} · Kopya` : ""} max={56} auto />
        <Field name="region" label="Pazar">{(id) => <select id={id} value={region} onChange={(event) => {
          const next = event.target.value as Region;
          setRegion(next);
          if (!seed) setCurrency(suggestedCurrency[next]);
        }}>{Object.entries(regions).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select>}</Field>
        <Field name="route" label="Satış yolu">{(id) => <select id={id} name="route" defaultValue={seed?.route ?? "store"}>{Object.entries(routes).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select>}</Field>
        <Field name="currency" label="Satış para birimi">{(id) => <select id={id} value={currency} onChange={(event) => setCurrency(event.target.value as Currency)}><CurrencyOptions /></select>}</Field>
      </div>
      <fieldset key={currency}><legend>Fiyat ve değişken giderler · {currency}</legend><div className="exp-fields">
        <Decimal name="price" label={`Brüt birim fiyat (${currency})`} value={source?.price} digits={digits} /><Decimal name="ship" label="Sevkiyat / adet" value={source?.ship ?? (!seed ? 0 : undefined)} digits={digits} />
        <Decimal name="duty" label="Gümrük ve işlem / adet" value={source?.duty ?? (!seed ? 0 : undefined)} digits={digits} /><Decimal name="acquisition" label="Edinim / adet" value={source?.acquisition ?? (!seed ? 0 : undefined)} digits={digits} />
        <Decimal name="returnCost" label="İade başına işlem" value={source?.returnCost ?? (!seed ? 0 : undefined)} digits={digits} />
        </div><p className="exp-editor-note">Vergi brüt fiyata dâhil varsayılır. Satış parası değişirse parasal girdileri yeniden yazın; kendiliğinden çevrilmez.</p>
      </fieldset>
      <fieldset><legend>Oranlar ve deneme hacmi</legend><div className="exp-fields">
        <Decimal name="tax" label="Varsayılan satış vergisi (%)" value={seed?.taxBps ?? 0} digits={2} /><Decimal name="fee" label="Brüt fiyattan komisyon (%)" value={seed?.feeBps ?? 0} digits={2} />
        <Decimal name="returns" label="Tam iadeli adet oranı (%)" value={seed?.returnBps ?? 0} digits={2} /><Decimal name="units" label="Deneme adedi" value={seed?.units ?? 30} digits={0} />
        <Decimal name="launch" label={`Tek seferlik kurulum (${plan.base})`} value={seed?.launch ?? 0} digits={currencies[plan.base]} />
      </div></fieldset>
      {foreign && <fieldset key={`rate-${currency}`}><legend>Tarihli kur · 1 {currency} kaç {plan.base}?</legend><div className="exp-fields">
        <Decimal name="rate" label={`1 ${currency} = ? ${plan.base}`} value={quote?.micros} digits={6} /><Text name="rateOn" label="Kur günü" type="date" value={quote?.on ?? plan.on} /><Text name="rateRef" label="Kur notu" value={quote?.ref} />
      </div><p className="exp-editor-note">Kur ve not boşsa hesap bekler. En çok 7 günlük, plan gününden ileri olmayan kur sepette kullanılabilir.</p></fieldset>}
    </Editor>
  </Dialog>;
}

export function ProofEditor({ market, plan, onClose, onSave }: { market: Market; plan: ExpansionPlan; onClose: () => void; onSave: (market: Market) => void }) {
  return <Dialog title="Hazırlık dayanakları" description={`${market.name}. Dayanağı gözden geçirdiyseniz kısa bir tanım ve tarih girin. Otomatik doğrulama değildir; belge veya kişisel bilgi eklemeyin.`} icon={ClipboardCheck} onClose={onClose}>
    <Editor action="Dayanakları uygula" dismiss={onClose} run={(data) => {
      const proofs = emptyProofs();
      for (const key of checks) {
        const text = formValue(data, key).trim();
        if (!text) continue;
        const on = planDay(formValue(data, `${key}-on`), "Dayanak günü");
        if (on > plan.on) throw new Error("Dayanak günü plan gününü aşamaz.");
        proofs[key] = { ref: cleanText(text, 80, "Dayanak notu"), on };
      }
      onSave({ ...market, proofs });
    }}>
      <div className="exp-proof-edit">{checks.map((key, i) => <fieldset key={key}><legend>{proofLabels[key]}</legend><div className="exp-fields">
        <Text name={key} label={`${proofLabels[key]} notu`} value={market.proofs[key]?.ref} auto={i === 0} /><Text name={`${key}-on`} type="date" label={`${proofLabels[key]} günü`} value={market.proofs[key]?.on ?? plan.on} />
      </div></fieldset>)}</div>
      <p className="exp-editor-note">Notu boş bırakmak kaydı kaldırır. İlgili varsayım değiştiğinde eski dayanak silinir.</p>
    </Editor>
  </Dialog>;
}

export function FollowupEditor({ market, plan, action, onClose, onSave }: { market: Market; plan: ExpansionPlan; action?: LaunchAction; onClose: () => void; onSave: (action: LaunchAction | null) => void }) {
  return <Dialog title="Pazar takibini düzenle" description={`${market.name}. Ekip ya da rol adı yazın; kişisel iletişim bilgisi eklemeyin. Bu kayıt bildirim veya görev ataması göndermez.`} icon={UserRound} onClose={onClose}>
    <Editor action="Takibi kaydet" dismiss={onClose} extra={action && <button type="button" className="button button-neutral exp-editor-delete" onClick={() => onSave(null)}>Takibi kaldır</button>} run={(data) => {
      const next = readLaunchAction({ lead: formValue(data, "lead"), due: formValue(data, "due") });
      if (next.due < plan.on) throw new Error("Takip günü plan gününden önce olamaz.");
      onSave(next);
    }}>
      <div className="exp-fields"><Text name="lead" label="Sorumlu ekip" value={action?.lead} max={48} auto /><Text name="due" label="Takip günü" value={action?.due ?? plan.on} type="date" /></div>
    </Editor>
  </Dialog>;
}
