"use client";

import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { ArrowRight, BookOpenCheck, Check, ChevronDown, Coins, Database, Fingerprint, Layers3, Link2, LockKeyhole } from "lucide-react";
import { applyMarketCost, matchesSnapshot, startLinkedPlan, type AppliedCost, type MarketBasis } from "@/lib/expansion/basis";
import { basisParams, basisRepairHref, basisSourceHref, expansionPath, linkedExampleHref, type BasisLocation } from "@/lib/expansion/basis-location";
import { growthHref } from "@/lib/growth/query";
import { currencies, expansionLimits, inputDecimal, scaledNumber, todayForPlan, type Currency, type ExpansionPlan } from "@/lib/expansion/model";
import { displayDay, planInteger, planMoney, planRate } from "@/lib/expansion/presentation";
import { Dialog, TextLink } from "../ui";
import { useWorkspace } from "../workspace";
import { scopedClient } from "../workspace-client";
import { Field } from "./editors";

const formatError = (error: unknown) => error instanceof Error ? error.message : "Maliyet dayanağı okunamadı.";
const readCost = async ({ pin, boundary }: BasisLocation, invalidate: (id: string) => void, signal: AbortSignal): Promise<MarketBasis> => boundary.workspace
  ? (await scopedClient(boundary.workspace, invalidate)(`ledger/market-basis?${basisParams(pin)}`, { signal })).json()
  : (await import("@/lib/expansion/basis-sample")).readSampleMarketBasis(pin);
const scopeText = ({ scope, sku }: BasisLocation["pin"]) => `${sku} · ${scope.channel} · Defter v${scope.version} · ${displayDay(scope.from)} – ${displayDay(scope.to)}`;
const stateText = {
  recorded: "Kapsam tamam", missing: "Maliyet eksik", "no-sales": "Bu kesimde satış yok", negative: "Negatif satır maliyeti",
} as const;

export function ExpansionHeading({ children }: { children?: ReactNode }) {
  return <header className="exp-title-bar"><div><p className="exp-title-kicker"><Link2 size={15} aria-hidden="true" /> STRATEJİ MASASI <span>BAĞLI AKIŞ</span></p><h1>Pazar açılımı</h1><p>Ürün maliyetinden çok para birimli pazar denemesine.</p></div>
    {children && <div className="exp-inline-actions">{children}</div>}
  </header>;
}

export function BasisBoundaryNotice({ mode }: { mode: "loading" | "invalid" | "mismatch" }) {
  return <div className="page-flow expansion-desk"><ExpansionHeading />
    <section className="panel exp-card exp-boundary" aria-labelledby="exp-boundary-title"><span className="exp-round"><LockKeyhole size={20} aria-hidden="true" /></span><div>
      <p className="exp-step">MALİYET KÖPRÜSÜ</p><h2 id="exp-boundary-title">{mode === "loading" ? "Çalışma alanı kontrol ediliyor…" : mode === "mismatch" ? "Bu maliyet bağlantısı başka bir çalışma alanına bağlı" : "Geçerli bir maliyet bağlantısı gerekli"}</h2>
      {mode === "loading" ? <p role="status">Sabit defter kesimi henüz okunmadı.</p> : <><p>Bu bağlantıda özel maliyet veya yerine örnek veri gösterilmez.</p><div className="exp-inline-actions">{mode === "mismatch" && <TextLink href="/calisma-alani">Hesap ve oturum</TextLink>}<TextLink href={expansionPath}>Bağımsız pazar planını aç</TextLink></div></>}
    </div></section>
  </div>;
}

export function BasisGuide() {
  const { snapshot } = useWorkspace(), workspace = snapshot?.workspace.id;
  return <section className="panel exp-bridge-strip" aria-label="Defterden pazar planına"><span className="exp-round"><Link2 size={19} aria-hidden="true" /></span><div><strong>Ürün portföyünden maliyet alın</strong><p>Sabit defter kesimi → pazar kıyası → deneme sepeti → lansman hazırlığı. Kaynak satışlar plana eklenmez.</p></div>
    <div className="exp-inline-actions"><TextLink href={growthHref("portfolio", workspace ? { workspace } : { demo: true })}>Portföyden ürün seç</TextLink><TextLink href={linkedExampleHref}>Bağlı örneği dene</TextLink></div>
  </section>;
}

function ProofRows({ data }: { data: MarketBasis }) {
  if (!data.proofCount) return null;
  return <details className="exp-basis-proof"><summary><Fingerprint size={15} aria-hidden="true" /> Bağlı maliyet satırları · {planInteger(data.proofCount)} <ChevronDown size={16} aria-hidden="true" /></summary>
    {data.proofCount > data.proof.length && <p>İlk {data.proof.length} satır burada. Tüm kapsamı kaynak masadan inceleyin.</p>}
    <ul>{data.proof.map((row) => <li key={row.id}><div><strong>{row.id}</strong><small>Satış {row.sale} · {displayDay(row.on)} · v{row.version}</small></div><div><strong>{planMoney(row.cents, "TRY")}</strong><small>{row.file} · kayıt {row.record}</small></div></li>)}</ul>
  </details>;
}

export function BasisStart({ location, onStart }: { location: BasisLocation; onStart: (plan: ExpansionPlan, cost: MarketBasis) => void }) {
  const { invalidateWorkspace } = useWorkspace();
  const [state, setState] = useState<{ data?: MarketBasis; error?: string }>({}), [retry, setRetry] = useState(0), [open, setOpen] = useState(false);
  const { boundary, pin } = location, { data } = state;
  useEffect(() => {
    const controller = new AbortController();
    readCost(location, invalidateWorkspace, controller.signal).then((data) => { if (!controller.signal.aborted) setState({ data }); })
      .catch((error: unknown) => { if (!controller.signal.aborted) setState({ error: formatError(error) }); });
    return () => controller.abort();
  }, [location, invalidateWorkspace, retry]);
  const block = data && (data.state === "missing" ? `${planInteger(data.lines - data.covered)} satış kaleminde kesim gününe kadar maliyet kaydı yok. Bilinen kısım ortalama maliyet olarak aktarılamaz.` :
    data.state === "negative" ? "En az bir satışa bağlı net maliyet negatif. Düzeltmeleri kaynak defterde inceleyin." :
      data.state === "no-sales" ? "Bu SKU ve kanalda seçili döneme ait satış olmadığından birim maliyet hesaplanmadı." : "");
  return <div className="page-flow expansion-desk"><ExpansionHeading><TextLink href={expansionPath}>Bağımsız planı aç</TextLink></ExpansionHeading>
    <section className="panel exp-card exp-basis-start" aria-labelledby="exp-basis-start-title">
      <header className="exp-card-head"><div><p className="exp-step"><Database size={15} aria-hidden="true" /> 01 / KAYITLI MALİYET DAYANAĞI</p><h2 id="exp-basis-start-title">{data?.product ?? "Ürün maliyetini incele"}</h2><p>{scopeText(pin)}</p></div>
        <span className={`exp-pill ${boundary.workspace ? "exp-pill-good" : "exp-pill-warn"}`}>{boundary.workspace ? "Özel defter · salt okunur" : "Sentetik defter"}</span>
      </header>
      {state.error ? <div className="exp-feedback exp-error" role="alert">{state.error}</div> : !data ? <p className="exp-basis-loading" role="status">Sabit defter kesimi okunuyor…</p> : <>
        <dl className="exp-basis-metrics"><div><dt>{data.state === "recorded" ? "Kayıtlı birim maliyet" : "Birim maliyet"}</dt><dd>{planMoney(data.unit, "TRY")}<small>{data.state === "recorded" ? "Satışa bağlı toplam ÷ satılan adet" : stateText[data.state]}</small></dd></div>
          <div><dt>{data.state === "recorded" ? "Kayıtlı toplam maliyet" : "Bilinen maliyet toplamı"}</dt><dd>{planMoney(data.total, "TRY")}<small>{planInteger(data.units)} satış adedi</small></dd></div><div><dt>Maliyet kapsamı</dt><dd>{planInteger(data.covered)} / {planInteger(data.lines)}<small>maliyet kayıtlı satış kalemi</small></dd></div></dl>
        {block && <p className="exp-notice">{block} Sıfırla doldurulmaz.</p>}
        <ProofRows data={data} />
        <p>Yalnız bu dönemde satılan kalemlere bağlı, kesim gününe kadar kaydedilmiş ürün maliyeti. Komisyon, iade, tarih dışı gider ve tahsilat plana taşınmaz.</p>
        {data.head > pin.scope.version && <p><strong>Defter v{data.head} mevcut.</strong> Bu hesap v{pin.scope.version} kesiminde sabit; daha yeni kesimi kaynak masadan seçin.</p>}
      </>}
      <div className="exp-basis-actions">
        <TextLink href={basisSourceHref(pin, boundary)}>Sabit kesimin kaynağı</TextLink>
        {data?.state === "missing" && (pin.origin === "portfolio" || boundary.workspace) && <TextLink href={basisRepairHref(pin, boundary)}>Maliyet tamamlama</TextLink>}
        {data?.state === "recorded" && <button type="button" className="button button-primary" onClick={() => setOpen(true)}>Maliyeti plana taşı <ArrowRight size={17} aria-hidden="true" /></button>}
        {state.error && <button type="button" className="button button-neutral" onClick={() => { setState({}); setRetry((n) => n + 1); }}>Tekrar dene</button>}
      </div>
    </section>
    <section className="panel exp-card exp-basis-next" aria-label="Maliyetten lansman hazırlığına"><div><Layers3 size={19} aria-hidden="true" /><strong>02 · Pazar kıyası</strong><p>Yeni pazar fiyatı, satış kuru, vergi ve lojistik ayrı varsayımdır.</p></div><div><Coins size={19} aria-hidden="true" /><strong>03 · Deneme sepeti</strong><p>Adet ve sermaye limitiyle hangi rotaların denenebileceğini görün.</p></div><div><BookOpenCheck size={19} aria-hidden="true" /><strong>04 · Lansman hazırlığı</strong><p>Açık kontroller, dayanak ve sorumluyla bir inceleme özeti hazırlayın.</p></div></section>
    {open && data && <BasisApplyDialog data={data} demo={!!boundary.demo} close={() => setOpen(false)} apply={(applied, template) => onStart(startLinkedPlan(data, applied, template, boundary.workspace), data)} />}
  </div>;
}

export function BasisApplyDialog({ data, demo, plan, close, apply }: { data: MarketBasis; demo: boolean; plan?: ExpansionPlan; close: () => void; apply: (applied: AppliedCost, template: boolean) => void }) {
  const existing = plan?.basis?.rate;
  const [base, setBase] = useState<Currency>(plan?.base ?? "TRY"), [on, setOn] = useState(plan?.on ?? (demo ? data.pin.scope.to : todayForPlan()));
  const [q, setQ] = useState(existing ? inputDecimal(existing.micros, 6) : ""), [qDay, setQDay] = useState(existing?.on ?? ""), [ref, setRef] = useState(existing?.ref ?? "");
  const [template, setTemplate] = useState(true), [error, setError] = useState("");
  let result: AppliedCost | undefined, issue = "";
  try { result = applyMarketCost(data, base, on, base === "TRY" ? null : { micros: scaledNumber(q, 6, "Maliyet kuru", expansionLimits.rate, 1), on: qDay, ref }); }
  catch (failure) { issue = formatError(failure); }
  const eligible = demo && !plan && base === "TRY";
  function submit(event: FormEvent) {
    event.preventDefault();
    if (!result) return;
    try { apply(result, eligible && template); } catch (failure) { setError(formatError(failure)); }
  }
  return <Dialog title={plan ? "Maliyet kurunu düzenle" : "Kayıtlı maliyeti plana taşı"} icon={Coins} description={`${scopeText(data.pin)}. Alınan maliyet senaryo girdisidir; kaynak defter değişmez.`} onClose={close}>
    <form className="exp-editor" noValidate onSubmit={submit}>
      <div className="exp-fields"><Field name="basis-base" label="Rapor para birimi">{(id) => <select id={id} value={base} disabled={!!plan} data-dialog-autofocus={plan ? undefined : ""} onChange={(e) => { setBase(e.target.value as Currency); setQ(""); setQDay(""); setRef(""); }}>{Object.keys(currencies).map((key) => <option key={key}>{key}</option>)}</select>}</Field>
        <Field name="basis-on" label="Plan günü">{(id) => <input id={id} type="date" value={on} min={data.pin.scope.to} onChange={(e) => setOn(e.target.value)} data-dialog-autofocus={plan ? "" : undefined} />}</Field></div>
      {base !== "TRY" && <fieldset><legend>TRY maliyetini {base} rapor parasına çevir</legend><div className="exp-fields">
        <Field name="basis-rate" label={`Maliyet dönüşüm kuru (1 TRY → ${base})`}>{(id) => <input id={id} inputMode="decimal" maxLength={20} value={q} onChange={(e) => setQ(e.target.value)} placeholder="0,02" />}</Field>
        <Field name="basis-rate-day" label="Maliyet kuru günü">{(id) => <input id={id} type="date" value={qDay} max={on || undefined} onChange={(e) => setQDay(e.target.value)} />}</Field>
        <Field name="basis-rate-ref" label="Maliyet kuru notu">{(id) => <input id={id} maxLength={80} value={ref} onChange={(e) => setRef(e.target.value)} placeholder="Örn. döviz teklifi referansı" />}</Field>
      </div><p className="exp-editor-note">Yön 1 TRY başına {base}. Plan gününe göre 0–7 günlük teklif gerekir; bu, pazardaki satış kurundan ayrıdır.</p></fieldset>}
      {eligible && <label className="exp-check-field"><input type="checkbox" checked={template} onChange={(e) => setTemplate(e.target.checked)} /> Sentetik pazar varsayımlarını ekle</label>}
      <div className={`exp-feedback ${result ? "exp-apply-preview" : "exp-notice"}`}><div>{result ? <>Plan girdisi: <strong>{planMoney(result.cost, base)} / adet</strong>{result.basis.rate && <small>1 TRY = {planRate(result.basis.rate.micros)} {base} · tarihli, elle girilen kur</small>}</> : issue}</div></div>
      {error && <p className="exp-feedback exp-error" role="alert">{error}</p>}
      {!plan && <p className="exp-editor-note">{eligible && template ? "Sadece sentetik fiyat ve giderler eklenir. Sepet ve hazırlık dayanakları boş başlar." : "Bütçe, adet sınırı ve pazar varsayımlarını yeni planda siz belirlersiniz."}</p>}
      <div className="exp-editor-actions"><button type="button" className="button button-neutral" onClick={close}>Vazgeç</button><button className="button button-primary" type="submit" disabled={!result}><Check size={16} aria-hidden="true" />{plan ? "Maliyet kurunu uygula" : "Uygula ve planı aç"}</button></div>
    </form>
  </Dialog>;
}

export function AppliedBasis({ plan, data, onRead, edit }: { plan: ExpansionPlan & { basis: NonNullable<ExpansionPlan["basis"]> }; data: MarketBasis | null; onRead: (data: MarketBasis | null) => void; edit: (data: MarketBasis) => void }) {
  const { invalidateWorkspace } = useWorkspace(), [busy, setBusy] = useState(false), [error, setError] = useState("");
  const task = useRef<AbortController | null>(null);
  const { pin, units, totalTry, rate } = plan.basis;
  const location: BasisLocation = { pin, boundary: plan.owner ? { workspace: plan.owner } : { demo: true } };
  useEffect(() => () => task.current?.abort(), []);
  async function verify() {
    if (task.current) return;
    const c = new AbortController(); task.current = c; setBusy(true); setError("");
    try {
      const found = await readCost(location, invalidateWorkspace, c.signal);
      if (c.signal.aborted) return;
      if (!matchesSnapshot(found, plan.basis)) throw new Error("Dosya özeti kaynak kesimiyle eşleşmiyor. Kaynağı açıp tutarı yeniden inceleyin; girdi otomatik değiştirilmedi.");
      onRead(found);
    } catch (failure) { if (!c.signal.aborted) { onRead(null); setError(formatError(failure)); } }
    finally { if (!c.signal.aborted) { task.current = null; setBusy(false); } }
  }
  return <section className="panel exp-card exp-linked-card" id="exp-applied-basis" aria-labelledby="exp-applied-title" tabIndex={-1}>
    <header className="exp-card-head"><div><p className="exp-step"><Fingerprint size={15} aria-hidden="true" /> {plan.owner ? "ÖZEL MALİYET DAYANAĞI" : "SENTETİK MALİYET DAYANAĞI"}</p>
      <h3 id="exp-applied-title">{planMoney(plan.cost, plan.base)} / adet</h3><p>{scopeText(pin)} · {planInteger(units)} adet / {planMoney(totalTry, "TRY")} kayıt toplamı</p></div>
      <span role="status" className={`exp-pill ${data ? "exp-pill-good" : "exp-pill-warn"}`}>{data ? "Sabit kesimden okundu" : "Dosya referansı · doğrulanmadı"}</span></header>
    <p>{rate ? `Maliyet dönüşümü: 1 TRY = ${planRate(rate.micros)} ${plan.base} · ${displayDay(rate.on)} · ${rate.ref}. ` : ""}Defterden alınan yalnızca maliyet girdisi; yeni pazar sonuçları tahmindir.</p>
    {data && <ProofRows data={data} />}
    {data && data.head > pin.scope.version && <p>Güncel defter v{data.head}. Plan v{pin.scope.version} kesiminde sabit kalır.</p>}
    {error && <div className="exp-feedback exp-error" role="alert">{error}</div>}
    <div className="exp-inline-actions"><TextLink href={basisSourceHref(pin, location.boundary)}>Sabit kesimin kaynağı</TextLink>
      <button type="button" className="button button-neutral button-compact" aria-disabled={busy} onClick={verify}>{busy ? "Kesim okunuyor…" : data ? "Dayanağı yeniden oku" : "Dayanağı doğrula"}</button>
      {data && plan.base !== "TRY" && <button type="button" className="button button-neutral button-compact" onClick={() => edit(data)}>Maliyet kuru / plan günü</button>}
    </div>
  </section>;
}
