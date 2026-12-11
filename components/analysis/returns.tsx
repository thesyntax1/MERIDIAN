"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import { ArrowRight, BookOpenCheck, CircleDollarSign, ListChecks, ReceiptText, Search, Undo2 } from "lucide-react";
import { analysisHref, type AnalysisPathOptions, returnStates } from "@/lib/analysis/query";
import type { ReturnBoard } from "@/lib/analysis/returns";
import { dateLabel, number, percent } from "@/lib/commerce";
import type { DecisionBoundary } from "@/lib/decision/location";
import { orderHref } from "@/lib/ledger/order-links";
import { amount, Pages } from "../ledger/common";
import { EmptyState, SectionTitle, TextLink } from "../ui";
import { AnalysisHero, AnalysisMetric, AnalysisSources, rangeLabel, stateLabels } from "./common";

const tone = { net: "amber", reversed: "blue", none: "neutral" } as const;

export function ReturnsView({ board, boundary, apply }: { board: ReturnBoard; boundary: DecisionBoundary; apply: (next: AnalysisPathOptions, anchor?: string) => void }) {
  const { scope, through, summary: s, posted, selected } = board;
  const [q, setQ] = useState(board.q);
  const reversed = s.lines - s.withNet - s.noRecords;
  const countFor = { all: s.lines, net: s.withNet, reversed, none: s.noRecords };
  const selectPath = (sale: NonNullable<AnalysisPathOptions["sale"]>) => `${analysisHref("returns", boundary, { scope, through, sale, state: board.state, q: board.q, page: board.sales.page })}#analiz-dayanak`;
  const showPostings = (postings: ReturnBoard["postings"]) => apply({ postings, postingPage: 1, sale: null, proofPage: 1 }, "donem-iade-dayanak");
  function search(e: FormEvent) { e.preventDefault(); apply({ q: q.trim(), page: 1, sale: null, proofPage: 1 }, "satis-satirlari"); }
  return <>
    <AnalysisHero tool="returns" eyebrow={`SATIŞ KOHORTU · v${scope.version}`} title="İadeyi ait olduğu satışla okuyun." note="Önce seçili dönemdeki satışlar alınır. Bunlara bağlı iade ve ters kayıtlar, gözlem kesimine kadar izlenir."
      label="Bu satışların net iadesi" value={amount(s.movements ? s.amount : null)} context={s.movements ? `${number(s.withNet)} satış kaleminde net iade · ${number(s.movements)} iade/ters hareket` : "Bu satışlara bağlı iade kaydı gözlenmedi."}>
      <div className="analysis-hero-tags"><span>Satış dönemi {rangeLabel(scope)}</span><span>Gözlem {dateLabel(through, true)}</span></div>
    </AnalysisHero>
    <section className="analysis-metrics" aria-label="İade göstergeleri">
      <AnalysisMetric Icon={ReceiptText} label="Kohort satışı" value={amount(s.lines ? s.saleNet : null)} note={`${number(s.lines)} satış kalemi · ${number(s.orders)} sipariş · ${number(s.sold)} satılan adet`} />
      <AnalysisMetric Icon={Undo2} label="Kayıtlı net iade oranı" value={board.amountRate === null ? "—" : percent(board.amountRate)} note={s.movements ? `${number(s.units)} net iade adedi${board.unitRate === null ? "" : ` · adet oranı ${percent(board.unitRate)}`}` : "İade hareketi yok; ölçülmüş sıfır değildir."} tone="plum" />
      <AnalysisMetric Icon={CircleDollarSign} label="Dönemde işlenen net iade" value={amount(posted.movements ? posted.amount : null)}
        note={posted.preCohortMovements ? `Eski satışlara ait ${amount(posted.preCohortAmount)} dahil (${number(posted.preCohortMovements)} hareket)` : "İşlem gününe göre. Eski satışlar da kapsama girebilir."} tone="blue" />
    </section>
    <section className="panel analysis-panel" aria-label="İade kapsamı"><SectionTitle title="İade kapsamı" caption="Aynı alışverişe ait ters kayıt, özgün iadeden düşülür." />
      <div className="analysis-return-split"><div><span>Brüt iade</span><strong>{amount(s.movements ? s.gross : null)}</strong></div><div><span>Ters kayıtla düşülen</span><strong>{amount(s.movements ? s.credits : null)}</strong></div><div><span>Net iade</span><strong>{amount(s.movements ? s.amount : null)}</strong></div></div>
      {s.lines > 0 && <div className="analysis-segments" aria-hidden="true"><span style={{ flexGrow: s.withNet }} /><span style={{ flexGrow: reversed }} /><span style={{ flexGrow: s.noRecords }} /></div>}
      <p className="card-note">Bu kesimde son satış/iade kaydı: {board.observedThrough ? dateLabel(board.observedThrough, true) : "yok"}. Kaynak tamlığı bilinmez; satışlar farklı süre izlenmiş olabilir. Tutar oranı, net iade ÷ indirim sonrası satış. Net sıfır ters kaydı, hiç kayıt olmamasından ayrıdır.</p>
    </section>
    <section className="panel analysis-panel analysis-jump" id="donem-iade-dayanak" tabIndex={-1} aria-label="Dönemdeki iade kayıtları">
      <SectionTitle title="Dönemdeki iade kayıtları" caption="İşlem tarihine göre; aşağıdaki satış kalemi filtrelerinden bağımsızdır."><ReceiptText size={20} /></SectionTitle>
      <div className="analysis-filters" role="group" aria-label="Dönem iadesi kapsamı">
        <button type="button" aria-pressed={board.postings === "all"} onClick={() => showPostings(board.postings === "all" ? null : "all")}>Tüm dönem hareketleri <small>{posted.movements}</small></button>
        <button type="button" aria-pressed={board.postings === "earlier"} onClick={() => showPostings(board.postings === "earlier" ? null : "earlier")}>Eski satışlara ait <small>{posted.preCohortMovements}</small></button>
      </div>
      {board.postings && <><p className="card-note">{number(board.postedRecords.count)} kaynak kaydı · Tutarlar net iadeye etkisidir. Satışı veya ters kayıt bağlantısını görmek için satırı açın.</p>
        {board.postedRecords.count ? <AnalysisSources records={board.postedRecords.items} scope={scope} boundary={boundary} refundAmounts impactLabel="İşlem gününün kayıtlı sonucuna etkisi" />
          : <EmptyState icon={Undo2} title="Bu işlem döneminde eşleşen iade kaydı yok" text="Dönemi veya kanal filtresini değiştirerek yeniden inceleyin." />}
        <Pages result={board.postedRecords} label="Dönem iadesi" onPage={(postingPage) => apply({ postingPage }, "donem-iade-dayanak")} />
      </>}
    </section>
    {selected && <section className="panel analysis-panel analysis-jump" id="analiz-dayanak" tabIndex={-1} aria-label="Satışın iade dayanağı">
      <SectionTitle title="Satışın iade dayanağı" caption={`${selected.sale.event.product} · ${selected.sale.event.sku} · ${selected.sale.event.channel} · v${scope.version}`}><BookOpenCheck size={20} /></SectionTitle>
      <div className="analysis-selected"><div><span className={`badge badge-${tone[selected.state]}`}>{stateLabels[selected.state]}</span><h3>{selected.sale.event.id} · {selected.sale.event.orderId}</h3><p>{dateLabel(selected.sale.event.date, true)} · {selected.sale.origin.file} · kayıt {selected.sale.origin.row} · v{selected.sale.version}</p></div>
        <div><small>Satış / net iade</small><strong>{amount(selected.sale.event.gross - selected.sale.event.discount)} / {amount(selected.movements ? selected.amount : null)}</strong></div></div>
      <div className="analysis-links analysis-pad">
        {boundary.workspace && <TextLink href={orderHref({ ...boundary, scope: { ...scope, from: selected.sale.event.date, to: through, channel: selected.sale.event.channel }, order: { id: selected.sale.event.orderId, channel: selected.sale.event.channel } })}>Sipariş dayanağını aç</TextLink>}
        <button type="button" className="text-link" onClick={() => apply({ sale: null, proofPage: 1 }, "satis-satirlari")}>Satış seçimini kapat <ArrowRight size={15} /></button></div>
      {board.records.count ? <AnalysisSources records={board.records.items} scope={scope} boundary={boundary} linkReturns={false} impactLabel="İşlem gününün kayıtlı sonucuna etkisi" /> :
        <EmptyState icon={Undo2} title="Gözlem kesimine kadar iade kaydı yok" text="Bu, satışın hiç iade edilmediğini kanıtlamaz." />}
      <Pages result={board.records} label="İade dayanağı" onPage={(proofPage) => apply({ proofPage }, "analiz-dayanak")} />
    </section>}
    <section className="panel analysis-panel analysis-jump" id="satis-satirlari" tabIndex={-1} aria-label="İzlenen satış kalemleri">
      <SectionTitle title="İzlenen satış kalemleri" caption={`${number(board.sales.count)} eşleşme · ${stateLabels[board.state]}${board.q ? ` · Arama: ${board.q}` : ""} · Net iade tutarına göre sıralı`}><ListChecks size={20} /></SectionTitle>
      <div className="analysis-filters" role="group" aria-label="İade durumu">{returnStates.map((state) => <button type="button" key={state} aria-pressed={state === board.state} onClick={() => apply({ state, page: 1, sale: null, proofPage: 1 }, "satis-satirlari")}>{stateLabels[state]} <small>{countFor[state]}</small></button>)}</div>
      <form className="analysis-search" aria-label="Satış kalemi ara" onSubmit={search}><label className="field-label"><span>Ürün, SKU veya sipariş</span><input className="ledger-select" type="search" value={q} maxLength={80} placeholder="Örn. French Press veya SKU-T04" onChange={(e) => setQ(e.target.value)} /></label>
        <button type="submit" className="button button-neutral"><Search size={15} /> Ara</button>{board.q && <button type="button" className="text-link" onClick={() => apply({ q: "", page: 1, sale: null, proofPage: 1 }, "satis-satirlari")}>Temizle</button>}</form>
      {board.sales.count ? <ul className="analysis-sale-list">{board.sales.items.map((r) => {
        const { id, channel, sku, product, orderId, date } = r.sale.event;
        return <li key={`${channel}:${id}`}><Link aria-current={selected?.sale.event.channel === channel && selected.sale.event.id === id ? "true" : undefined} href={selectPath({ id, channel })} prefetch={false} aria-label={`${id} · ${channel} iade dayanağı`}>
          <span><strong>{product}</strong><small>{sku} · {orderId} · {channel}</small></span><span className="analysis-sale-status"><span className={`badge badge-${tone[r.state]}`}>{stateLabels[r.state]}</span><small>{dateLabel(date)} · {number(r.movements)} iade hareketi</small></span>
          <span><strong>{amount(r.movements ? r.amount : null)}</strong><small>{r.movements ? `${number(r.units)} net iade adedi` : "Kayıt yok"}</small></span><ArrowRight size={16} />
        </Link></li>;
      })}</ul> : <EmptyState icon={ReceiptText} title={s.lines ? "Filtreye uyan satış yok" : "Satış döneminde kayıt yok"} text={s.lines ? "Aramayı temizleyin veya başka bir iade durumu seçin." : "Geçerli bir satış dönemi ve kanalı seçin. Dönemdeki eski satış iadeleri yukarıda ayrı kalır."} />}
      <Pages result={board.sales} label="Satış kalemi" onPage={(page) => apply({ page }, "satis-satirlari")} />
    </section>
  </>;
}
