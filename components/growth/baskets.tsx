"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import { ArrowRight, ChartNoAxesCombined, ChevronDown, Link2, ScanSearch, Search, ShoppingBasket } from "lucide-react";
import { dateLabel, number, percent } from "@/lib/commerce";
import type { DecisionBoundary } from "@/lib/decision/location";
import { basketSkuCap, pairId, type BasketBoard, type BasketPair } from "@/lib/growth/baskets";
import { basketSorts, growthHref, supportThresholds, type BasketSort, type GrowthPath, type Support } from "@/lib/growth/query";
import { orderHref } from "@/lib/ledger/order-links";
import { planHref } from "@/lib/planning/query";
import { AnalysisMetric, rangeLabel } from "../analysis/common";
import { amount, Pages } from "../ledger/common";
import { EmptyState, SectionTitle, TextLink } from "../ui";
import { basketSortLabels, GrowthHero, liftLabel } from "./common";

function Rates({ pair }: { pair: BasketPair }) {
  const sides = [{ a: pair.first, b: pair.second, rate: pair.givenFirst }, { a: pair.second, b: pair.first, rate: pair.givenSecond }];
  return <div className="growth-pair-rates">{sides.map(({ a, b, rate }) => <article key={a.sku}>
    <small>{a.product} bulunan {number(a.orders)} sipariş</small><h3>Sepette {b.product} da var</h3>
    <strong>{percent(rate)}</strong><div className="growth-rate-meter" aria-hidden="true"><i style={{ width: `${rate}%` }} /><b style={{ left: `${b.orders / pair.orders * 100}%` }} /></div>
    <p>{number(pair.together)} / {number(a.orders)} birlikte. Kanal tabanı: {number(b.orders)} / {number(pair.orders)} ({percent(b.orders / pair.orders * 100)}).</p>
  </article>)}</div>;
}
export function BasketsView({ board, boundary, apply }: { board: BasketBoard; boundary: DecisionBoundary; apply: (next: GrowthPath, anchor?: string) => void }) {
  const { scope, selected, totals } = board;
  const [q, setQ] = useState(board.q), [sort, setSort] = useState(board.sort), [min, setMin] = useState(board.minimum);
  function search(e: FormEvent) { e.preventDefault(); apply({ q: q.trim(), basketSort: sort, minimum: min, page: 1, pair: null, proofPage: 1 }, "sepet-listesi"); }
  return <>
    <GrowthHero kind="baskets" tagline={`SİPARİŞ BİRLİKTELİĞİ · v${scope.version}`} title="Hangi ürünler aynı sepete giriyor?" note="Satış anındaki kayıtlı sepetlerden aynı kanaldaki ürün çiftlerini bulun. Aynı SKU bir siparişte birkaç satırda olsa da bir kez sayılır; iade, sepet geçmişini değiştirmez."
      label="Birden çok SKU içeren sipariş" value={totals.accepted ? `${number(totals.multi)} / ${number(totals.accepted)}` : "—"} foot={totals.accepted ? `${percent(totals.multi / totals.accepted * 100)} çok ürünlü sepet · ${rangeLabel(scope)}` : "Bu kapsamda uygun satış sepeti yok."} />
    <section className="analysis-metrics" aria-label="Sepet göstergeleri">
      <AnalysisMetric Icon={ShoppingBasket} label="Kapsama giren sipariş" value={number(totals.accepted)} note="Tek ürünlü sepetler de kanal paydasında kalır." />
      <AnalysisMetric Icon={Link2} label="Eşiği geçen ürün çifti" value={number(board.qualifying)} note={`Aynı kanalda en az ${board.minimum} ortak sipariş · arama öncesi`} tone="plum" />
      <AnalysisMetric Icon={ScanSearch} label="Kapsam dışında kalan" value={number(totals.split + totals.wide)} note={`${number(totals.split)} tarih sınırını aşan · ${number(totals.wide)} sepet ${basketSkuCap} SKU üstünde`} tone="blue" />
    </section>
    <section className="panel growth-panel" aria-label="Kanal sepet tabanları">
      <SectionTitle title="Kanal sepet tabanları" caption="Ürünler ve sipariş numaraları kanallar arasında birleşmez."><ShoppingBasket size={20} /></SectionTitle>
      <div className="growth-channel-bases">{board.summary.map((r) => <article key={r.channel}><div><h3>{r.channel}</h3><span>{number(r.accepted)} sipariş</span></div>
        <small>{number(r.multi)} çok SKU’lu · {number(r.split + r.wide)} hariç</small>{scope.channel === "all" && <TextLink href={growthHref("baskets", boundary, { scope: { ...scope, channel: r.channel }, minimum: board.minimum, basketSort: board.sort })}>Bu kanalı aç</TextLink>}</article>)}</div>
    </section>
    {selected && <section className="panel growth-panel growth-jump" id="sepet-dayanak" tabIndex={-1} aria-label="Ürün çiftinin sipariş dayanağı">
      <SectionTitle title="Ürün çiftinin sipariş dayanağı" caption={`${selected.channel} · v${scope.version} · ${selected.left} + ${selected.right}`}><ChartNoAxesCombined size={20} /></SectionTitle>
      <div className="growth-detail-chips"><span>{number(selected.together)} birlikte sipariş</span><span>{percent(selected.support)} kanal payı</span><span>{liftLabel(selected.lift)} katsayı</span>{selected.thin && <span className="growth-caution">Küçük örnek</span>}</div>
      <Rates pair={selected} />
      <p className="card-note">Çizgi diğer ürünün kanal genelindeki oranı; renkli bar bu ürün varken gözlenen oran. Katsayı iki oranın bölümüdür. Birlikte satışın nedeni veya bir paket önerisi değildir.</p>
      <div className="growth-link-row"><TextLink href={growthHref("portfolio", boundary, { scope: { ...scope, channel: selected.channel }, sku: { sku: selected.left, channel: selected.channel } })}>İlk ürünü portföyde aç</TextLink>
        <TextLink href={`${planHref("bundle", boundary, { scope: { ...scope, channel: selected.channel }, pair: { a: selected.left, b: selected.right } })}#paket-dayanak`}>Çifti paket olarak modelle</TextLink>
        <button type="button" className="text-link" onClick={() => apply({ pair: null, proofPage: 1 }, "sepet-listesi")}>Dayanağı kapat <ArrowRight size={15} /></button></div>
      <ul className="growth-rows">{board.proof.items.map((r) => <li key={`${r.channel}:${r.id}`}>
        <details className="growth-proof"><summary><span><strong>{r.id}</strong><small>{rangeLabel({ from: r.from, to: r.to })} · {r.width} SKU</small></span><span>{number(r.lineCount)} bağlı satış satırı</span><ChevronDown size={16} /></summary>
          <ul>{r.lines.map(({ event: e, origin, version }) => <li key={e.id}><strong>{e.product} · {e.sku}</strong><small>{e.id} · {number(e.units)} adet · {amount(e.gross - e.discount)}</small><small>{origin.file} · kayıt {origin.row} · v{version}</small></li>)}</ul>
          {r.lineCount > r.lines.length && <p>İlk {r.lines.length} satır gösteriliyor; tüm dayanak CSV’de.</p>}
          {boundary.workspace && <TextLink href={orderHref({ ...boundary, scope: { ...scope, channel: r.channel }, order: { id: r.id, channel: r.channel } })}>Tam sipariş dayanağını aç</TextLink>}
        </details>
      </li>)}</ul>
      <Pages result={board.proof} label="Sepet dayanağı" onPage={(proofPage) => apply({ proofPage }, "sepet-dayanak")} />
    </section>}
    <section className="panel growth-panel growth-jump" id="sepet-listesi" tabIndex={-1} aria-label="Birlikte alınan ürünler">
      <SectionTitle title="Birlikte alınan ürünler" caption={`${number(board.items.count)} eşleşme · ≥ ${board.minimum} ortak sipariş · ${basketSortLabels[board.sort]}`} />
      <form className="growth-filter" onSubmit={search} aria-label="Sepet filtreleri">
        <label className="field-label"><span>Çift içinde ürün veya SKU</span><input className="ledger-select" type="search" value={q} maxLength={80} placeholder="Örn. Termos Kılıfı" onChange={(e) => setQ(e.target.value)} /></label>
        <label className="field-label"><span>En az ortak sipariş</span><select className="ledger-select" aria-label="En az ortak sipariş" value={min} onChange={(e) => setMin(Number(e.target.value) as Support)}>{supportThresholds.map((n) => <option key={n} value={n}>{n} sipariş</option>)}</select></label>
        <label className="field-label"><span>Sepet sırası</span><select className="ledger-select" aria-label="Sepet sırası" value={sort} onChange={(e) => setSort(e.target.value as BasketSort)}>{basketSorts.map((s) => <option key={s} value={s}>{basketSortLabels[s]}</option>)}</select></label>
        <button type="submit" className="button button-neutral"><Search size={15} /> Uygula</button>
        {(board.q || board.minimum !== 2 || board.sort !== "count") && <button type="button" className="text-link" onClick={() => apply({ q: "", basketSort: "count", minimum: 2, page: 1, pair: null, proofPage: 1 }, "sepet-listesi")}>Filtreleri temizle</button>}
      </form>
      {board.items.count ? <ul className="growth-rows growth-pair-list">{board.items.items.map((pair) => <li key={pairId(pair)}>
        <Link href={`${growthHref("baskets", boundary, { scope, pair, q: board.q, minimum: board.minimum, basketSort: board.sort, page: board.items.page })}#sepet-dayanak`}
          prefetch={false} className="growth-pair-row" aria-current={selected && pairId(selected) === pairId(pair) ? "true" : undefined} aria-label={`${pair.channel} · ${pair.left} ve ${pair.right} dayanağı`}>
          <span className="growth-pair-name"><Link2 size={17} /><span><strong>{pair.first.product} + {pair.second.product}</strong><small>{pair.channel} · {pair.left} + {pair.right}</small></span></span>
          <span><strong>{number(pair.together)} / {number(pair.orders)}</strong><small>Ortak / kanal siparişi</small></span><span><strong>{liftLabel(pair.lift)}</strong><small>{pair.thin ? "Küçük örnek" : "Birliktelik katsayısı"}</small></span><ArrowRight size={16} />
        </Link>
      </li>)}</ul> : <EmptyState icon={ShoppingBasket} title="Bu eşikte ürün çifti yok" text="Daha geniş bir dönem veya daha düşük ortak sipariş eşiği seçin. Eşleşme yokluğu tek başına ürünlerin birlikte satılmayacağı anlamına gelmez." />}
      <Pages result={board.items} label="Sepet çifti" onPage={(page) => apply({ page }, "sepet-listesi")} />
    </section>
  </>;
}
