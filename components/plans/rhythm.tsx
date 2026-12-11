"use client";

import Link from "next/link";
import { useId, useState, type FormEvent } from "react";
import { BarChart3, CalendarDays, CircleDollarSign, Layers, ScanSearch, Search } from "lucide-react";
import { dateLabel, number } from "@/lib/commerce";
import { checkPlan, planHref, rhythmMetrics, type PlanPath, type RhythmMetric } from "@/lib/planning/query";
import { rhythmValue, type RhythmBoard, type RhythmDay } from "@/lib/planning/rhythm";
import { AnalysisMetric, AnalysisSources, rangeLabel } from "../analysis/common";
import { amount, LedgerErrorNote, Pages } from "../ledger/common";
import { EmptyState, SectionTitle } from "../ui";
import { PlanHero, weekdays, weekdaysShort, type PlanBoundary } from "./common";

const metricLabels: Record<RhythmMetric, string> = { units: "Satılan adet", sales: "İndirim sonrası satış", orders: "Sipariş" };
const decimal = new Intl.NumberFormat("tr-TR", { maximumFractionDigits: 1 });
function display(value: number | null, metric: RhythmMetric) { return metric === "sales" ? amount(value === null ? null : Math.round(value)) : value === null ? "—" : decimal.format(value); }
const dayLabel = (d: RhythmDay) => d.state === "other" ? "Bu SKU’nun satış kaydı yok" : d.state === "missing" ? "Satış kaydı yok" : "Kayıt var";
function SkuPicker({ board, apply }: { board: RhythmBoard; apply: (path: PlanPath, anchor?: string) => void }) {
  const [q, setQ] = useState(board.sku ?? ""), [error, setError] = useState("");
  const id = useId();
  function applySku(e: FormEvent) {
    e.preventDefault();
    const sku = q.trim() || null;
    try { checkPlan("rhythm", { scope: board.scope, sku }); apply({ sku, day: null, proofPage: 1 }, "ritim-takvim"); setError(""); }
    catch (err) { setError(err instanceof Error ? err.message : "SKU okunamadı."); }
  }
  return board.scope.channel !== "all" ? <>
    <form className="plan-inline" onSubmit={applySku} aria-label="Ritim ürün filtresi">
      <label className="field-label"><span>Tek ürün · SKU</span><input className="ledger-select" type="search" list={id} value={q} onChange={(e) => setQ(e.target.value)} maxLength={80} placeholder="Ürün kodunu seç veya yaz" /></label>
      <datalist id={id}>{board.catalog.items.map((p) => <option key={p.sku} value={p.sku}>{p.product}</option>)}</datalist>
      <button className="button button-neutral" type="submit"><Search size={15} /> SKU’yu uygula</button>
      {board.sku && <button className="text-link" type="button" onClick={() => { setQ(""); apply({ sku: null, day: null, proofPage: 1 }, "ritim-takvim"); }}>Tüm ürünlere dön</button>}
    </form>{error && <div className="plan-pad"><LedgerErrorNote>{error}</LedgerErrorNote></div>}
  </> : <p className="plan-hint">Tek ürüne inmek için kapsamda önce kanal seçin. Tüm kanallar seçiliyken bir günün kaydı, her kanalın veri gönderdiğini göstermez.</p>;
}
export function RhythmView({ board, boundary, apply }: PlanBoundary & { board: RhythmBoard; apply: (path: PlanPath, anchor?: string) => void }) {
  const { scope, metric, peak, days, day } = board, chosen = days.find((d) => d.date === day);
  const maximum = Math.max(0, ...days.map((d) => rhythmValue(d, metric) ?? 0));
  const strongest = Math.max(0, ...board.groups.map((g) => g.mean ?? 0));
  const before = days[0].weekday, after = (7 - (before + days.length) % 7) % 7;
  return <>
    <PlanHero kind="rhythm" badge={`SATIŞ GÜNÜ · v${scope.version}`} title="Günlük satışın ritmini görün." note="Takvim, satış satırındaki işlem gününü kullanır; aktarım gününü değil. Kayıt olmayan hücreler sıfır satış ya da düşük talep anlamına gelmez."
      label="Satış kaydı görülen gün" value={`${board.observed} / ${days.length}`} foot={board.product ? `${board.product} · ${scope.channel}` : rangeLabel(scope)} />
    <section className="analysis-metrics" aria-label="Satış ritmi göstergeleri">
      <AnalysisMetric Icon={CalendarDays} label="En yüksek kayıtlı gün" value={peak ? dateLabel(peak) : "—"} note={peak ? `${display(maximum, metric)} · ${metricLabels[metric]}` : "Bu kapsamda satış kaydı yok."} />
      <AnalysisMetric Icon={Layers} label="Dönemde tekil sipariş" value={board.totals ? number(board.totals.orders) : "—"} note="Aynı kanal ve sipariş dönemde yalnız bir kez." tone="plum" />
      <AnalysisMetric Icon={CircleDollarSign} label="İade öncesi, indirim sonrası satış" value={amount(board.totals?.sales ?? null)} note="Satış tarihi. Sonradan işlenen iade ve giderler bu ölçüye girmez." tone="blue" />
    </section>
    <section className="panel plan-panel plan-jump" id="ritim-takvim" tabIndex={-1} aria-label="Satış ritmi takvimi">
      <SectionTitle title="Satış ritmi takvimi" caption={board.product ? `${board.product} · ${board.sku} · ${scope.channel}` : `Tüm ürünler · ${rangeLabel(scope)}`}><CalendarDays size={21} /></SectionTitle>
      <SkuPicker key={`${scope.channel}:${board.sku ?? ""}`} board={board} apply={apply} />
      <div className="analysis-filters" role="group" aria-label="Takvim ölçüsü">{rhythmMetrics.map((m) => <button type="button" key={m} aria-pressed={m === metric} onClick={() => apply({ metric: m }, "ritim-takvim")}>{metricLabels[m]}</button>)}</div>
      <div className="plan-calendar" aria-label="Pazartesi ile başlayan haftalar">
        {weekdaysShort.map((d, i) => <strong key={d} className="plan-cal-heading" title={weekdays[i]}>{d}</strong>)}
        {Array.from({ length: before }, (_, i) => <span className="plan-cal-pad" key={`before${i}`} aria-hidden />)}
        {days.map((d) => {
          const v = rhythmValue(d, metric), heat = v === null || maximum === 0 ? 0 : Math.ceil(4 * v / maximum);
          return <Link prefetch={false} key={d.date} href={`${planHref("rhythm", boundary, { scope, day: d.date, metric, sku: board.sku })}#plan-gun`}
            className="plan-cal-day" data-state={d.state} data-heat={heat} aria-current={d.date === day ? "date" : undefined}
            aria-label={`${dateLabel(d.date, true)} — ${v === null ? dayLabel(d) : `${metricLabels[metric]} ${display(v, metric)}`}`}>
            <span>{Number(d.date.slice(-2))}<i aria-hidden="true" /></span><strong className="plan-cal-val">{display(v, metric)}</strong>
          </Link>;
        })}
        {Array.from({ length: after }, (_, i) => <span className="plan-cal-pad" key={`after${i}`} aria-hidden />)}
      </div>
      <div className="plan-legend"><span data-state="recorded"><i /> Satış kaydı var</span>{board.sku && <span data-state="other"><i /> Diğer ürünlerin kaydı var</span>}<span data-state="missing"><i /> Satış kaydı yok</span></div>
      <p className="card-note">Aynı sipariş farklı günlerde satır içerirse o günlerin her birinde bir kez görünür. Dönem sipariş toplamı günleri toplamaz.</p>
    </section>
    {chosen && <section className="panel plan-panel plan-jump" id="plan-gun" tabIndex={-1} aria-label="Satış gününün dayanağı">
      <SectionTitle title="Satış gününün dayanağı" caption={`${dateLabel(chosen.date, true)} · ${weekdays[chosen.weekday]} · Defter v${scope.version}`}>{chosen.totals && <span className="badge badge-green">{number(chosen.totals.lines)} satış satırı</span>}</SectionTitle>
      {chosen.totals ? <><p className="plan-hint">{number(chosen.totals.units)} adet · {number(chosen.totals.orders)} sipariş · {amount(chosen.totals.sales)} indirim sonrası satış</p>
        <AnalysisSources records={board.proof.items} scope={{ ...scope, from: chosen.date, to: chosen.date }} boundary={boundary} linkReturns={!!boundary.workspace} impactLabel="Takvim satış tutarına katkı" />
        <Pages result={board.proof} label="Satış günü dayanağı" onPage={(proofPage) => apply({ proofPage }, "plan-gun")} />
      </> : <EmptyState icon={ScanSearch} title={dayLabel(chosen)} text="Bu hücre için satış tutarı veya adet üretilmedi. Satış kaydı olmaması, tam bir sıfır talep teyidi değildir." />}
      <div className="plan-links"><Link className="text-link" prefetch={false} href={`${planHref("rhythm", boundary, { scope, sku: board.sku, metric })}#ritim-takvim`}>Takvime dön</Link></div>
    </section>}
    <section className="panel plan-panel" aria-label="Haftanın günü ortalamaları">
      <SectionTitle title="Haftanın günü ortalamaları" caption={`${metricLabels[metric]} · sadece satış kaydı görülen günler`}><BarChart3 size={21} /></SectionTitle>
      <div className="plan-weekdays">{board.groups.map((g) => <article key={g.weekday}><h3>{weekdays[g.weekday]}</h3><strong>{display(g.mean, metric)}</strong>
        <div aria-hidden="true"><i style={{ width: `${strongest && g.mean !== null ? 100 * g.mean / strongest : 0}%` }} /></div><small>{g.observed}/{g.possible} gün kayıtlı{g.observed === 1 ? " · tek gözlem" : ""}</small></article>)}</div>
      <p className="card-note">Payda yalnız kayıt görülen günler. Tek gözlem ve boş günler işaretlidir; bu tablo ileri talep tahmini değildir.</p>
    </section>
  </>;
}
