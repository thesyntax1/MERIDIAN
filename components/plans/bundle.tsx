"use client";

import { useEffect, useId, useState, type FormEvent } from "react";
import { Calculator, Layers, PackagePlus, ScanSearch, ShieldCheck } from "lucide-react";
import { channels, number, percent, type ChannelFilter } from "@/lib/commerce";
import { growthHref } from "@/lib/growth/query";
import { tryText } from "@/lib/ledger/export";
import type { BundleBoard } from "@/lib/planning/bundle";
import { bundleModel, emptyBundle, exampleBundle, type BundleDraft, type BundleModel } from "@/lib/planning/model";
import { checkPlan, planHref, type PlanPath } from "@/lib/planning/query";
import { AnalysisSources, rangeLabel } from "../analysis/common";
import { amount, LedgerErrorNote, Pages, signed } from "../ledger/common";
import { EmptyState, SectionTitle, TextLink } from "../ui";
import { jumpPlan, ModelDownload, PlanHero, type PlanBoundary } from "./common";

type Props = PlanBoundary & { board: BundleBoard; apply: (path: PlanPath, anchor?: string) => void };
function PairPicker({ board, apply }: Pick<Props, "board" | "apply">) {
  const [channel, setChannel] = useState<ChannelFilter>(board.scope.channel), [a, setA] = useState(board.pair?.a ?? ""), [b, setB] = useState(board.pair?.b ?? ""), [error, setError] = useState("");
  const id = useId();
  function submit(e: FormEvent) {
    e.preventDefault();
    const scope = { ...board.scope, channel }, pair = { a: a.trim(), b: b.trim() };
    try { checkPlan("bundle", { scope, pair }); setError(""); apply({ scope, pair, proofPage: 1 }, "paket-dayanak"); }
    catch (err) { setError(err instanceof Error ? err.message : "Ürün çifti geçersiz."); }
  }
  return <section className="panel plan-panel" aria-label="Paket ürünü seçimi">
    <SectionTitle title="Paket ürünü seçimi" caption="İki SKU aynı kanalda olmalı. Görünen öneriler satış satırlarından gelir."><Layers size={20} /></SectionTitle>
    <form className="plan-inline plan-pair-picker" onSubmit={submit} aria-label="Paket kapsamını seç">
      <label className="field-label"><span>Paket kanalı</span><select className="ledger-select" value={channel} onChange={(e) => { setChannel(e.target.value as ChannelFilter); setA(""); setB(""); setError(""); }}><option value="all" disabled>Bir kanal seç</option>{channels.map((c) => <option key={c} value={c}>{c}</option>)}</select></label>
      <label className="field-label"><span>Birinci ürün kodu</span><input className="ledger-select" type="text" list={id} value={a} required maxLength={80} onChange={(e) => setA(e.target.value)} placeholder="SKU A" /></label>
      <label className="field-label"><span>İkinci ürün kodu</span><input className="ledger-select" type="text" list={id} value={b} required maxLength={80} onChange={(e) => setB(e.target.value)} placeholder="SKU B" /></label>
      <datalist id={id}>{board.catalog.items.filter((p) => p.channel === channel).map((p) => <option key={p.sku} value={p.sku}>{p.product}</option>)}</datalist>
      <button className="button button-neutral" type="submit">Ürünleri aç</button>
      {channel !== "all" && channel !== board.scope.channel && <button className="text-link" type="button" onClick={() => apply({ scope: { ...board.scope, channel }, pair: null, proofPage: 1 })}>Bu kanalın ürünlerini listele</button>}
    </form>{error && <div className="plan-pad"><LedgerErrorNote>{error}</LedgerErrorNote></div>}
    <p className="card-note">{number(board.catalog.count)} kanal–SKU gözlendi; listede en çok 40 öneri var. Bir SKU listede yoksa kodu yazarak arayın.</p>
  </section>;
}
const fieldText: Record<keyof BundleDraft, string> = { priceA: "A ayrı satış fiyatı (₺)", priceB: "B ayrı satış fiyatı (₺)", costA: "A birim maliyeti (₺)", costB: "B birim maliyeti (₺)", qtyA: "A paket içi adet", qtyB: "B paket içi adet",
  price: "Paket satış fiyatı (₺)", fee: "Komisyon (%)", normalOrder: "Ayrı ürün sepet gideri (₺)", bundleOrder: "Paket sepet gideri (₺)", reserve: "Paket başına ek iade payı (₺)",
  budget: "Sabit kampanya gideri (₺)", volume: "Varsayılan toplam paket", replaced: "İkame paket sayısı", floor: "Paket başına istenen katkı (₺)" };
const countFields = new Set<keyof BundleDraft>(["qtyA", "qtyB", "volume", "replaced"]);
function BundleEditor({ board, boundary }: PlanBoundary & { board: BundleBoard & { products: NonNullable<BundleBoard["products"]> } }) {
  const [draft, setDraft] = useState<BundleDraft>(emptyBundle), [model, setModel] = useState<BundleModel | null>(null), [error, setError] = useState("");
  const [a, b] = board.products;
  const supportsExample = boundary.demo && board.scope.channel === "Trendyol" && a.sku === "SKU-G01" && b.sku === "SKU-G02";
  useEffect(() => { if (model) jumpPlan("paket-sonuc"); }, [model]);
  function update(patch: Partial<BundleDraft>) { setDraft((old) => ({ ...old, ...patch })); setModel(null); setError(""); }
  function submit(e: FormEvent) {
    e.preventDefault();
    try { setModel(bundleModel(draft)); setError(""); }
    catch (err) { setModel(null); setError(err instanceof Error ? err.message : "Paket hesaplanamadı."); }
  }
  function adopt() {
    update({ priceA: tryText(a.unitPrice), priceB: tryText(b.unitPrice), ...(a.unitCost !== null ? { costA: tryText(a.unitCost) } : {}), ...(b.unitCost !== null ? { costB: tryText(b.unitCost) } : {}) });
  }
  const field = (key: keyof BundleDraft) => <label key={key} className="field-label"><span>{fieldText[key]}</span><input className="ledger-select" required inputMode={countFields.has(key) ? "numeric" : "decimal"} maxLength={countFields.has(key) ? 6 : 11} value={draft[key]} onChange={(e) => update({ [key]: e.target.value })} placeholder={countFields.has(key) ? "0" : "0,00"} /></label>;
  return <div className="plan-split">
    <section className="panel plan-panel" aria-label="Paket varsayımları">
      <SectionTitle title="Paket varsayımları" caption="Gözlemden ayrı · sekmeye özel · deftere yazılmaz"><Calculator size={20} /></SectionTitle>
      <div className="plan-links">
        <button type="button" className="button button-neutral button-compact" onClick={adopt}>Gözlenen değerleri al</button>
        {supportsExample && <button type="button" className="button button-neutral button-compact" onClick={() => update(exampleBundle)}>Örnek varsayımları doldur</button>}
      </div>
      <form className="plan-form" aria-label="Paket hesabı" onSubmit={submit}>
        <fieldset><legend>1 · Ürün başına fiyat ve maliyet</legend><div className="plan-form-grid plan-form-duo">{[a, b].map((p, i) => <div key={p.sku}><strong>{i === 0 ? "A" : "B"} · {p.product}</strong><div>{(i === 0 ? ["priceA", "costA", "qtyA"] as const : ["priceB", "costB", "qtyB"] as const).map(field)}</div></div>)}</div></fieldset>
        <fieldset><legend>2 · Sepet ve giderler</legend><div className="plan-form-grid">{(["price", "fee", "normalOrder", "bundleOrder", "reserve", "floor"] as const).map(field)}</div>
          <p>Komisyon, sepet fiyatına uygulanır ve kuruşa yuvarlanır. Ek iade payı sadece paket için manuel gider varsayımıdır; iade tahmini değildir.</p></fieldset>
        <fieldset><legend>3 · Hacim ve ikame</legend><div className="plan-form-grid">{(["budget", "volume", "replaced"] as const).map(field)}</div>
          <p>İkame, bu iki ürünü zaten aynı sepete koyacak sipariştir. Bu siparişlerin ayrı ürün katkısı kampanyanın yeni getirisi sayılmaz.</p></fieldset>
        <div className="plan-form-actions"><button className="button button-primary" type="submit"><Calculator size={16} /> Paketi hesapla</button><button type="button" className="text-link" onClick={() => update(emptyBundle)}>Varsayımları temizle</button></div>
        {error && <LedgerErrorNote>{error}</LedgerErrorNote>}
      </form>
    </section>
    <section className="panel plan-panel plan-jump plan-model-result" id="paket-sonuc" tabIndex={-1} aria-label="Paket senaryosu sonucu">
      <SectionTitle title="Paket senaryosu sonucu" caption={model ? `${model.rules} · doğrulanmış varsayımlar` : "Model sonucunu burada okuyun."}>{model ? <ModelDownload board={board} boundary={boundary} model={model} /> : <ShieldCheck size={20} />}</SectionTitle>
      {model ? <div className="plan-pad plan-result-stack">
        <div className="plan-result-highlight" data-negative={model.effect < 0}><small>Kampanya etkisi · ikame ve sabit gider sonrası</small><strong>{signed(model.effect)}</strong>
          <p>{number(model.plannedNew)} varsayılan yeni + {number(model.input.replaced)} ikame paket</p></div>
        <dl className="detail-list plan-result-list">
          <div><dt>Ayrı ürünler aynı sepette</dt><dd>{amount(model.input.standalone)}</dd></div>
          <div><dt>Paket fiyatı / indirim</dt><dd>{amount(model.input.price)} / {percent(model.discountPercent)}</dd></div>
          <div><dt>Paket ürünü + komisyon</dt><dd>{amount(model.goods)} + {amount(model.commission)}</dd></div>
          <div><dt>Ayrı sepet katkısı → paket katkısı</dt><dd>{amount(model.normalContribution)} → {amount(model.contribution)}</dd></div>
          <div><dt>Paketlerden toplam katkı</dt><dd>{signed(model.totalContribution)}</dd></div>
          <div><dt>İkame edilen ayrı sepet katkısı</dt><dd>{signed(model.replacedContribution)}</dd></div>
          <div><dt>Sabit kampanya gideri</dt><dd>{amount(model.input.budget)}</dd></div>
        </dl>
        <div className="plan-thresholds"><article><small>Birim zararsız paket fiyatı</small><strong>{model.cutoff === null ? "Mümkün değil" : amount(model.cutoff)}</strong></article>
          <article><small>İstenen katkıya göre taban fiyat</small><strong>{model.floorPrice === null ? "Mümkün değil" : amount(model.floorPrice)}</strong><small>{model.maxDiscount !== null ? `En çok ${amount(model.maxDiscount)} indirim` : "Ayrı fiyat toplamında bile hedef tutmuyor."}</small></article>
          <article><small>Kampanya başabaşı için yeni paket</small><strong>{model.newNeeded === null ? "Mümkün değil" : number(model.newNeeded)}</strong><small>{number(model.input.replaced)} ikame sabitken · {number(model.plannedNew)} varsayıldı</small></article></div>
        <details className="plan-sensitivity"><summary>İkame değişirse ne olur?</summary><p>Toplam {number(model.input.volume)} paket ve tüm giderler sabit. Değişen tek şey zaten gerçekleşecek sipariş sayısı.</p>
          <dl className="detail-list plan-result-list"><div><dt>Tümü yeni</dt><dd>{signed(model.sensitivity.allNew)}</dd></div><div><dt>Girdiğiniz ikame</dt><dd>{signed(model.sensitivity.assumed)}</dd></div><div><dt>Tümü ikame</dt><dd>{signed(model.sensitivity.allReplaced)}</dd></div></dl></details>
        <p className="plan-hint">Bu, verdiğiniz girdiyle yapılan senaryodur. Talep, stok ve mağaza fiyatı değişmez. Yeni tutar girdiğinizde tekrar hesaplayın.</p>
      </div> : <EmptyState icon={Calculator} title="Önce varsayımları tamamlayın" text="Fiyat, maliyet, gider, hacim ve ikame sayısını girin. Gider yoksa sıfırı açıkça yazın." />}
    </section>
  </div>;
}
export function BundleView({ board, boundary, apply }: Props) {
  const { scope, products, pair } = board;
  return <>
    <PlanHero kind="bundle" badge={`PAKET EKONOMİSİ · v${scope.version}`} title="Pakete ne kadar indirim sığar?" note="İki ürünü ayrı fiyatlarıyla aynı sepette alma durumuna karşılaştırın. Daha önce de olacak siparişleri yeni satış gibi saymayın."
      label={products ? "Gözlenen ayrı birim fiyat toplamı" : "Kapsama giren kanal–SKU"} value={products ? amount(products[0].unitPrice + products[1].unitPrice) : number(board.catalog.count)}
      foot={products ? `${scope.channel} · A’dan ve B’den birer birim, iade öncesi` : rangeLabel(scope)} />
    <PairPicker key={`${scope.channel}:${pair?.a ?? ""}:${pair?.b ?? ""}`} board={board} apply={apply} />
    {products && pair ? <>
      <section className="panel plan-panel plan-jump" id="paket-dayanak" tabIndex={-1} aria-label="Gözlenen ürün değerleri">
        <SectionTitle title="Gözlenen ürün değerleri" caption={`${scope.channel} · ${rangeLabel(scope)} · ağırlıklı birim ortalaması`}><ScanSearch size={20} /></SectionTitle>
        <div className="plan-product-bases">{products.map((p, i) => <article key={p.sku}>
          <div><span>{i === 0 ? "A" : "B"}</span><div><h3>{p.product}</h3><small>{p.sku} · {number(p.units)} adet · {number(p.orders)} sipariş</small></div></div>
          <dl className="detail-list"><div><dt>Kayıtlı indirim sonrası fiyat / adet</dt><dd>{amount(p.unitPrice)}</dd></div>
            <div><dt>Kayıtlı ürün maliyeti / adet</dt><dd>{p.unitCost === null ? "Eksik kapsam" : amount(p.unitCost)}</dd></div>
            <div><dt>Kesimde maliyetli satış satırı</dt><dd>{p.covered} / {p.lines}</dd></div></dl>
        </article>)}</div>
        <p className="card-note">Bunlar liste fiyatı değil, dosyada gözlenen birim değerlerdir. Bir maliyet satırı eksikse ortalama maliyet türetilmez; taslakta kendi belgeli varsayımınızı girin.</p>
        <div className="plan-links"><TextLink href={growthHref("baskets", boundary, { scope, q: pair.a })}>Sepet birlikteliklerine dön</TextLink><TextLink href={`${planHref("rhythm", boundary, { scope, sku: pair.a })}#ritim-takvim`}>A ürününün satış ritmi</TextLink></div>
      </section>
      <BundleEditor board={{ ...board, products }} boundary={boundary} />
      <section className="panel plan-panel plan-jump" id="paket-kaynak" tabIndex={-1} aria-label="Paket kaynak satırları">
        <SectionTitle title="Paket kaynak satırları" caption={`${number(board.proof.count)} satış ve bağlı maliyet kaydı · kesim sonrasındaki gider dahil değil`} />
        <AnalysisSources records={board.proof.items} scope={scope} boundary={boundary} linkReturns={false} impactLabel="Kayıtlı işaretli etki" />
        <Pages result={board.proof} label="Paket dayanağı" onPage={(proofPage) => apply({ proofPage }, "paket-kaynak")} />
      </section>
    </> : <section className="panel"><EmptyState icon={PackagePlus} title="Model için iki ürün seçin" text="Aynı kanal ve tarih aralığında satış kaydı olan iki SKU ile başlayın; taslak rakamları mağazaya gönderilmez." /></section>}
  </>;
}
