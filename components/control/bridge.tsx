"use client";

import Link from "next/link";
import { ArrowRight, BookOpenCheck, ChevronRight, GitBranch, Sigma } from "lucide-react";
import { number } from "@/lib/commerce";
import type { SalesBridgeBoard, SalesPart } from "@/lib/control/bridge";
import { controlPath } from "@/lib/control/location";
import { controlHref, type BridgeFilter } from "@/lib/control/query";
import { periodDays } from "@/lib/decision/location";
import { rangeLabel } from "../analysis/common";
import { Pages } from "../ledger/common";
import { SectionTitle, TextLink } from "../ui";
import { Badge, Blank, cash, ControlHero, ControlSources, delta, ScopeNotice, ValuePairs, type DeskProps } from "./common";
import { SkuSearch } from "./sku-search";

const effect: Record<SalesPart, [title: string, detail: string]> = {
  volume: ["Toplam adet", "Ortak SKU’ların toplam adedi değişti."], mix: ["Ürün karması", "Ortak SKU’ların adet payları değişti."],
  price: ["İndirim sonrası birim fiyat", "Aynı adetlerde birim satış tutarı değişti."], entered: ["Yalnız bu dönemde", "Önceki dönemde gözlenmeyen kanal–SKU’lar."], exited: ["Yalnız önceki dönemde", "Bu dönemde gözlenmeyen kanal–SKU’lar."],
};
const bridgeLabels: Record<BridgeFilter, string> = { all: "Tüm kanal–SKU’lar", both: "İki dönemde de var", entered: "Yalnız bu dönemde", exited: "Yalnız önceki dönemde" };
const issues = { no_sales: "Farkı kurmak için iki dönemde de satış kaydı gerekir. Kayıt yokluğu sıfır kabul edilmedi.", boundary: "Önceki eşit dönem defterin tarih sınırının dışında kaldı.", range: "Ara hesap kuruş hassasiyeti sınırını aştı. Yalnız gözlenen tutarlar ve farkı gösterilir." } as const;
export function BridgeView({ board, boundary, move }: DeskProps & { board: SalesBridgeBoard }) {
  const { scope, first, before, after, driver, selected, issue } = board, days = periodDays(scope);
  return <>
    <ControlHero tool="bridge" title={driver ? `En büyük etki: ${effect[driver.key][0].toLocaleLowerCase("tr-TR")}.` : issue ? "Önce iki dönemi okuyun." : "Satış farkını bileşenlerine ayırın."}
      note={issue ? issues[issue] : "Satıcı indirimi düşülmüş satışlar; iade ve giderler hariç. Ortak ürünler ve yalnız bir dönemde görülenler ayrı okunur."}
      label="İndirim sonrası satış farkı" value={delta(board.delta)} foot={driver ? `${effect[driver.key][0]} · ${delta(driver.amount)}` : "Önceki eşit dönem → bu dönem"}>
      <a className="control-hero-link" href="#kontrol-selale">Satış farkı şelalesine git <ArrowRight size={15} /></a>
    </ControlHero>
    <section className="panel control-panel" aria-label="Karşılaştırılan satış dönemleri"><div className="control-periods">
      {([["Önceki dönem", first, before], ["Bu dönem", scope, after]] as const).map(([label, range, t]) =>
        <article key={label}><small>{label} · {range ? rangeLabel(range) : "Dönem hesaplanamadı"}</small><strong>{cash(t.amount)}</strong><p>{number(t.units)} adet · {number(t.lines)} satır · {number(t.days)} / {number(days)} kayıt görülen gün</p></article>
      )}
    </div></section>
    <section className="panel control-panel control-jump" aria-label="Satış farkı şelalesi" tabIndex={-1} id="kontrol-selale"><SectionTitle title="Satış farkı şelalesi" caption="Her adım önceki toplamın üzerine işlenir; imzalı etkilerin toplamı gözlenen satış farkıdır."><GitBranch size={19} /></SectionTitle>
      {!issue && before.amount !== null && after.amount !== null ? <Waterfall board={board} before={before.amount} after={after.amount} /> : <Blank title="Bileşen hesabı gösterilmiyor" text={issue ? issues[issue] : undefined} />}
      <div className="control-pad"><details className="control-disclosure"><summary><Sigma size={16} /> Köprü nasıl hesaplandı?</summary>
        <ol className="control-method"><li>Ortak kanal–SKU’ların önceki satışlarını, önceki karma korunarak bu dönemin ortak adedine ölçekle.</li><li>Her ortak SKU’nun önceki ağırlıklı fiyatını bu dönemin adediyle çarp. Ara değer farkı ürün karmasıdır.</li><li>Bu ara değeri gerçekleşen indirim sonrası tutara taşı: fark birim fiyat etkisidir.</li><li>Yalnız bu dönemde görülen tutarları ekle; yalnız önceki dönemde görülenleri çıkar. Ara adımlar kuruşa yuvarlanır.</li></ol>
      </details></div>
      <ScopeNotice>{number(board.matched)} ortak · {number(board.entered)} yalnız bu dönem · {number(board.exited)} yalnız önceki dönem. Kanal–SKU gözlemi ürün lansmanı, kapanış veya nedensellik kanıtı değildir.</ScopeNotice>
    </section>
    <section className="panel control-panel control-jump" id="kontrol-liste" tabIndex={-1} aria-label="Kanal ve SKU satış farkı"><SectionTitle title="Kanal–SKU satış farkı" caption="Aynı SKU farklı kanallarda birleştirilmez. Bir satırı açarak iki dönemin kayıtlarını görün."><Badge>{number(board.items.count)} ürün kapsamı</Badge></SectionTitle>
      <SkuSearch key={JSON.stringify([board.q, board.filter])} q={board.q} state={board.filter} label="Satış gözlemi" options={bridgeLabels} move={(p, bridgeFilter, anchor) => move({ ...p, bridgeFilter }, anchor)} />
      {board.items.count ? <ul className="control-results control-skus">{board.items.items.map((r) => <li key={`${r.focus.channel}:${r.focus.sku}`}>
        <Link href={`${controlHref("bridge", boundary, { ...controlPath(board), sku: r.focus, proofPage: 1 })}#kontrol-dayanak`} prefetch={false} scroll={false}
          aria-label={`${r.product} · ${r.focus.channel} satış dayanağı`} aria-current={selected?.focus.channel === r.focus.channel && selected.focus.sku === r.focus.sku ? "true" : undefined}>
          <span className="control-result-name"><strong>{r.product}</strong><small>{r.focus.channel} · {r.focus.sku}</small></span>
          <span><small>Önceki satış</small><strong>{cash(r.before.lines ? r.before.basis : null)}</strong></span><span><small>Bu dönem</small><strong>{cash(r.after.lines ? r.after.basis : null)}</strong></span>
          <span className="control-result-state"><Badge tone={r.state === "both" ? "neutral" : "blue"}>{bridgeLabels[r.state]}</Badge><strong className={(r.delta ?? 0) < 0 ? "negative-text" : ""}>{delta(r.delta)}</strong></span><ChevronRight size={16} />
        </Link></li>)}</ul> : <Blank title={!before.lines && !after.lines ? "İki dönemde de satış kaydı yok" : undefined} />}
      <Pages result={board.items} label="Satış farkı listesi" onPage={(page) => move({ page }, "kontrol-liste")} />
    </section>
    {selected && <section className="panel control-panel control-jump" id="kontrol-dayanak" tabIndex={-1} aria-label="Satış farkı dayanağı">
      <SectionTitle title="Satış farkı dayanağı" caption={`${selected.product} · ${selected.focus.channel} · ${selected.focus.sku} · v${scope.version}`}><BookOpenCheck size={18} /><TextLink href={`${controlHref("pulse", boundary, { scope, sku: selected.focus })}#kontrol-dayanak`}>Aynı SKU’nun maliyet nabzı</TextLink></SectionTitle>
      <div className="control-pad"><ValuePairs values={[["Önceki ağırlıklı birim satış", cash(selected.before.unit)], ["Bu dönem ağırlıklı birim satış", cash(selected.after.unit)], ["Adet + karma etkisi", delta(selected.mixUnits)], ["Birim fiyat etkisi", delta(selected.priceEffect)]]} /></div>
      <ControlSources records={board.proof.items} scope={scope} boundary={boundary} /><Pages result={board.proof} label="Satış dayanağı" onPage={(proofPage) => move({ proofPage }, "kontrol-dayanak")} />
    </section>}
  </>;
}
function Waterfall({ board, before, after }: { board: SalesBridgeBoard; before: number; after: number }) {
  let running = before;
  const steps = board.effects.map(({ key, amount }) => {
    const start = running; running += amount;
    return { key, label: effect[key][0], note: effect[key][1], start, end: running, amount };
  });
  const scale = Math.max(1, before, after, ...steps.map((step) => step.end));
  const rows = [{ key: "before", label: "Önceki satış", note: "Başlangıç", start: 0, end: before, amount: before }, ...steps,
    { key: "after", label: "Bu dönem satış", note: "Gözlenen kapanış tutarı", start: 0, end: after, amount: after }];
  return <ol className="control-falls">{rows.map((r) => {
    const total = r.key === "before" || r.key === "after";
    return <li key={r.key} data-tone={total ? "total" : r.amount >= 0 ? "positive" : "negative"} data-driver={r.key === board.driver?.key || undefined}>
      <div><strong>{r.label}</strong><small>{r.note}</small></div><div className="control-falls-track" aria-hidden="true"><i style={{ insetInlineStart: `${100 * Math.min(r.start, r.end) / scale}%`, width: `${100 * Math.abs(r.amount) / scale}%` }} /></div>
      <div className="control-falls-value"><strong>{total ? cash(r.amount) : delta(r.amount)}</strong>{!total && <small>Ara toplam {cash(r.end)}</small>}</div>
    </li>;
  })}</ol>;
}
