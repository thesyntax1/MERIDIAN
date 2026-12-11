"use client";

import Link from "next/link";
import { useRef, useState, type KeyboardEvent } from "react";
import { ArrowRight, BookOpenCheck, ChartColumn, CircleDollarSign, Layers3, ListFilter, Radar } from "lucide-react";
import type { ChannelBoard } from "@/lib/analysis/channels";
import { analysisHref } from "@/lib/analysis/query";
import { dateLabel, number, percent } from "@/lib/commerce";
import { controlHandoffScope } from "@/lib/control/location";
import { controlHref } from "@/lib/control/query";
import type { DecisionBoundary } from "@/lib/decision/location";
import { ledgerHref } from "@/lib/ledger/order-links";
import { amount, Pages, signed } from "../ledger/common";
import { EmptyState, SectionTitle, TextLink } from "../ui";
import { AnalysisHero, AnalysisMetric, AnalysisSources, rangeLabel } from "./common";

const cause = { boundary: "Önceki eşit dönem desteklenen tarih aralığının dışında.", no_movement: "Bir dönemde kayıtlı hareket yok. Boş dönem sıfır kabul edilmedi.", missing_cost: "Ürün maliyeti eksik. Parçalı sonuçlar görünür; kâr farkı hesaplanmaz." } as const;
const channelMark = { Trendyol: "T", Hepsiburada: "H", "Web mağazası": "W" };
const metricNames = { result: "Kayıtlı sonuç", net: "Net satış" } as const;

function Timeline({ board, boundary }: { board: ChannelBoard; boundary: DecisionBoundary }) {
  const { series, scope } = board;
  const [mode, setMode] = useState<"result" | "net">("result");
  const [selected, setSelected] = useState(() => Math.max(0, series.findIndex((d) => d.date === (board.day ?? series.findLast((d) => d.movements)?.date))));
  const buttons = useRef<(HTMLButtonElement | null)[]>([]);
  const limit = Math.max(1, ...series.map((d) => Math.abs(d[mode] ?? 0)));
  const active = series[selected];
  function keyboard(e: KeyboardEvent<HTMLButtonElement>, i: number) {
    if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key)) return;
    e.preventDefault();
    const next = e.key === "Home" ? 0 : e.key === "End" ? series.length - 1 : Math.max(0, Math.min(series.length - 1, i + (e.key === "ArrowLeft" ? -1 : 1)));
    setSelected(next); buttons.current[next]?.focus();
  }
  return <section className="panel analysis-chart" aria-label="Günlük hareket grafiği">
    <SectionTitle title="Günlük hareket grafiği" caption={`${rangeLabel(scope)} · Yukarı pozitif, aşağı negatif. Boş günler çizilmez.`}>
      <div className="analysis-toggle" role="group" aria-label="Grafik ölçüsü">{(["result", "net"] as const).map((m) => <button type="button" key={m} aria-pressed={mode === m} onClick={() => setMode(m)}>{metricNames[m]}</button>)}</div>
    </SectionTitle>
    <div className="analysis-chart-scroll"><div className="analysis-chart-columns">{series.map((d, i) => {
      const n = d[mode], size = n ? Math.max(2.5, Math.abs(n / limit) * 45) : 0;
      return <button type="button" ref={(el) => { buttons.current[i] = el; }} key={d.date} className="analysis-day" aria-pressed={i === selected}
        aria-label={`${dateLabel(d.date, true)} · ${metricNames[mode]} ${n === null ? "kayıt yok" : signed(n)}`} tabIndex={i === selected ? 0 : -1} onKeyDown={(e) => keyboard(e, i)} onClick={() => setSelected(i)}>
        <span className="analysis-day-plot" aria-hidden="true"><span className="analysis-day-axis" />{n === null ? <i className="analysis-day-missing" /> : n === 0 ? <i className="analysis-day-zero" />
          : <i className={`analysis-day-fill${n < 0 ? " negative" : ""}`} style={{ height: `${size}%` }} />}</span><small>{dateLabel(d.date)}</small>
      </button>;
    })}</div></div>
    {active && <div className="analysis-chart-readout" aria-live="polite"><div><strong>{dateLabel(active.date, true)}</strong><small>{active.movements ? `${number(active.movements)} kâr hareketi · ${metricNames[mode]}` : "Bu gün kâr hareketi kaydedilmemiş"}</small></div>
      <strong className={(active[mode] ?? 0) < 0 ? "negative-text" : ""}>{signed(active[mode])}</strong>
      <TextLink href={`${analysisHref("channels", boundary, { scope, day: active.date })}#analiz-dayanak`}>Gün dayanağını aç</TextLink></div>}
  </section>;
}

export function ChannelsView({ board, boundary, onPage }: { board: ChannelBoard; boundary: DecisionBoundary; onPage: (page: number) => void }) {
  const { scope, first, current, previous, resultDelta, compareIssue, leader } = board;
  const costs = (current?.costedLines ?? 0) + (current?.missingCostLines ?? 0);
  return <>
    <AnalysisHero tool="channels" eyebrow={`KAYITLI PERFORMANS · v${scope.version}`} title="Kanalları aynı kesimde karşılaştırın." note="Satış ve giderler birbirinden ayrılır. Banka, ekstre, rezerv ve mahsup hareketleri kâr hesabına girmez."
      label={current?.missingCostLines ? "Parçalı kayıtlı sonuç" : "Kayıtlı sonuç"} value={amount(current?.result ?? null)} context={compareIssue ? cause[compareIssue] : `Önceki eşit döneme göre ${signed(resultDelta)}`} />
    <section className="analysis-metrics" aria-label="Kanal göstergeleri">
      <AnalysisMetric Icon={CircleDollarSign} label="Net satış" value={amount(current?.netSales ?? null)} note={`${number(current?.orders ?? 0)} kayıtlı satış siparişi · iade sonrası`} />
      <AnalysisMetric Icon={ChartColumn} label="Kayıtlı marj" value={current?.margin == null ? "—" : percent(current.margin)} note={current?.margin == null ? "Pozitif net satış ve maliyet kapsamı gerekli." : "Kayıtlı sonuç ÷ pozitif net satış"} tone="blue" />
      <AnalysisMetric Icon={Layers3} label="Ürün maliyeti kapsamı" value={costs ? `${number(current!.costedLines)} / ${number(costs)}` : "—"} note={costs ? `${number(current!.missingCostLines)} etkilenen satış kaleminde maliyet yok` : "Etkilenen ürün kalemi yok"} tone={current?.missingCostLines ? "amber" : "green"} />
    </section>
    <section className="panel analysis-panel" aria-label="Kanal kartları"><SectionTitle title="Kanal kartları" caption={`Bu dönem ${rangeLabel(scope)}${first ? ` · Önceki ${rangeLabel(first)}` : ""}`}><Radar size={21} /></SectionTitle>
      <div className="analysis-channel-cards">{board.perChannel.map(({ channel, current: now, previous: old, resultDelta: delta, grossShare, netDelta }) => <article key={channel} className="analysis-channel-card">
        <div className="analysis-channel-title"><span className="analysis-market" data-market={channelMark[channel]}>{channelMark[channel]}</span><div><h3>{channel}</h3><small>{now ? `${number(now.eventCount)} kâr hareketi` : "Dönemde kayıt yok"}</small></div></div>
        <div className="analysis-channel-result"><div><small>Kayıtlı sonuç</small><strong className={(now?.result ?? 0) < 0 ? "negative-text" : ""}>{amount(now?.result ?? null)}</strong></div><span className={`badge badge-${now?.missingCostLines ? "amber" : "neutral"}`}>{now?.missingCostLines ? "Eksik maliyet" : `Fark ${signed(delta)}`}</span></div>
        <dl className="detail-list"><div><dt>Önceki kayıtlı sonuç</dt><dd>{amount(old?.result ?? null)}{old?.missingCostLines ? " · parçalı" : ""}</dd></div>
          <div><dt>Net satış · önceki → bu dönem</dt><dd>{amount(old?.netSales ?? null)} → {amount(now?.netSales ?? null)}</dd></div><div><dt>Net satış farkı</dt><dd>{signed(netDelta)}</dd></div>
          <div><dt>Kayıtlı marj</dt><dd>{now?.margin == null ? "—" : percent(now.margin)}</dd></div><div><dt>Ürüne atanmayan gider</dt><dd>{amount(now?.overhead ?? null)}</dd></div></dl>
        <div className="analysis-share"><small>Kapsam içi brüt satış payı</small><strong>{grossShare === null ? "—" : percent(grossShare)}</strong><span aria-hidden="true"><i style={{ width: `${grossShare ?? 0}%` }} /></span></div>
        <div className="analysis-links">{scope.channel === "all" && <TextLink href={analysisHref("channels", boundary, { scope: { ...scope, channel } })}>Kanalı incele</TextLink>}
          <TextLink href={analysisHref("returns", boundary, { scope: { ...scope, channel } })}>İadeleri aç</TextLink></div>
      </article>)}</div>
    </section>
    <Timeline board={board} boundary={boundary} />
    {board.day && <section className="panel analysis-panel analysis-jump" id="analiz-dayanak" tabIndex={-1} aria-label="Günün kaynak kayıtları"><SectionTitle title="Günün kaynak kayıtları" caption={`${dateLabel(board.day, true)} · v${scope.version} · ${number(board.records.count)} kayıt`}><BookOpenCheck size={20} /></SectionTitle>
      {board.records.count ? <AnalysisSources records={board.records.items} scope={scope} boundary={boundary} /> : <EmptyState title="Bu günde kayıtlı kâr hareketi yok" text="Kayıtsız gün bir sıfır tutar olarak kabul edilmedi." icon={ListFilter} />}
      <Pages result={board.records} label="Gün dayanağı" onPage={onPage} />
    </section>}
    <section className="panel analysis-panel" aria-label="Dönem gider köprüsü"><SectionTitle title="Dönem gider köprüsü" caption={leader ? `En büyük kayıtlı bileşen farkı: ${leader.label} (${signed(leader.delta)})` : "Satış, indirim, iade ve giderlerin imzalı etkisi"}>
      {boundary.workspace && <><TextLink href={ledgerHref(scope, boundary)}>Defter kesimini aç</TextLink><TextLink href={controlHref("expenses", boundary, { scope: controlHandoffScope(scope) })}>Gider atlasını aç</TextLink><TextLink href={controlHref("bridge", boundary, { scope: controlHandoffScope(scope) })}>Satış farkını ayrıştır</TextLink></>}</SectionTitle>
      <div className="table-scroll pin-first analysis-table" tabIndex={0} role="region" aria-label="Dönem gider köprüsü tablosu"><table><thead><tr><th scope="col">Bileşen</th><th scope="col" className="table-right">Önceki</th><th scope="col" className="table-right">Bu dönem</th><th scope="col" className="table-right">Fark</th></tr></thead>
        <tbody>{board.movement.map((part) => <tr key={part.key} className={part === leader || part.key === leader?.key ? "analysis-driver" : undefined}><th scope="row">{part.label}</th><td className="table-right">{signed(part.prior)}</td><td className="table-right">{signed(part.recent)}</td><td className="table-right">{signed(part.delta)}</td></tr>)}</tbody>
        <tfoot><tr><th scope="row">Kayıtlı sonuç</th><td className="table-right">{amount(previous?.result ?? null)}</td><td className="table-right">{amount(current?.result ?? null)}</td><td className="table-right">{signed(resultDelta)}</td></tr></tfoot></table></div>
      <p className="card-note">{compareIssue ? `${cause[compareIssue]} ` : "Eşit gün sayısı tek başına veri tamlığını veya nedenselliği kanıtlamaz. "}Net satış ve iade kendi işlem günündedir. Bu toplam, ürüne atanmamış kanal giderlerini de içerir.</p>
    </section>
  </>;
}
