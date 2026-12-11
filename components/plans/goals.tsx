"use client";

import Link from "next/link";
import { useEffect, useState, type FormEvent } from "react";
import { CalendarClock, Calculator, CircleDollarSign, Flag, Target } from "lucide-react";
import { dateLabel, number, percent } from "@/lib/commerce";
import { growthHref } from "@/lib/growth/query";
import type { GoalBoard } from "@/lib/planning/goals";
import { goalModel, type GoalDraft, type GoalModel } from "@/lib/planning/model";
import { planHref, type PlanPath } from "@/lib/planning/query";
import { AnalysisMetric, AnalysisSources, rangeLabel } from "../analysis/common";
import { amount, LedgerErrorNote, Pages, signed } from "../ledger/common";
import { EmptyState, SectionTitle, TextLink } from "../ui";
import { jumpPlan, ModelDownload, PlanHero, type PlanBoundary } from "./common";

const goalNames = { net: "Net satış", result: "Kayıtlı sonuç" } as const;
type Measure = keyof typeof goalNames;
const empty: GoalDraft = { net: "", result: "" };
function GoalChart({ board, model }: { board: GoalBoard; model: GoalModel | null }) {
  const [metric, setMetric] = useState<Measure>("net");
  const rows = board.days, values = rows.map((r) => metric === "net" ? r.accumulatedNet : r.accumulatedResult), target = model?.[metric]?.target;
  const low = Math.min(0, ...values.map((y) => y ?? 0)), high = Math.max(0, target ?? 0, ...values.map((y) => y ?? 0));
  const span = high - low || 1, width = 600, height = 118;
  const x = (i: number) => 8 + (width - 16) * i / Math.max(1, rows.length - 1), y = (v: number) => 9 + (height - 18) * (high - v) / span;
  return <section className="panel plan-panel" aria-label="Dönem çizelgesi">
    <SectionTitle title="Dönem çizelgesi" caption="Kayıtlı birikim ve takvim günlerine eşit yayılan hedef çizgisi."><Flag size={20} /></SectionTitle>
    <div className="analysis-filters" role="group" aria-label="Çizelge ölçüsü">{(["net", "result"] as const).map((m) => <button type="button" key={m} aria-pressed={m === metric} onClick={() => setMetric(m)}>{goalNames[m]}</button>)}</div>
    {values.some((v) => v !== null) || target ? <>
      <div className="plan-goal-graph" role="img" aria-label={`${goalNames[metric]} kayıtlı birikim grafiği; verisi olmayan günlerde nokta yok.${target ? ` Tam dönem hedefi ${amount(target)}.` : ""}`}>
        <div className="plan-value-axis"><span>{amount(high)}</span>{high !== low && <span>{amount(low)}</span>}</div>
        <svg viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none" aria-hidden="true">
          <line className="plan-zero-line" x1={0} y1={y(0)} x2={width} y2={y(0)} />
          {target !== undefined && <line className="plan-target-line" x1={x(0)} y1={y(target / rows.length)} x2={x(rows.length - 1)} y2={y(target)} />}
          <line className="plan-cut-line" x1={x(board.elapsed - 1)} y1={0} x2={x(board.elapsed - 1)} y2={height} />
          {values.map((v, i) => v === null ? null : <g key={rows[i].date}>
            {i > 0 && values[i - 1] !== null && <line className="plan-actual-line" x1={x(i - 1)} y1={y(values[i - 1]!)} x2={x(i)} y2={y(v)} />}
            <circle className="plan-actual-point" cx={x(i)} cy={y(v)} r={3} />
          </g>)}
        </svg>
        <div className="plan-date-axis"><span>{dateLabel(board.scope.from)}</span><span>{dateLabel(board.scope.to)}</span></div>
      </div>
      <div className="plan-legend"><span data-state="recorded"><i /> Kayıtlı birikim</span>{target !== undefined && <span data-state="planned"><i /> Hedef temposu</span>}<span data-state="cut"><i /> {dateLabel(board.cut)} kesimi</span><span data-state="missing"><i /> Nokta yoksa kaydı yok</span></div>
    </> : <EmptyState icon={CalendarClock} title="Bu ölçü için kayıt yok" text="Bu kesimde yokluğu sıfır saymıyoruz. Hedef girerseniz plan çizgisi yine görünür." />}
    {metric === "result" && board.basis.missingCost > 0 && <p className="card-note">Kayıtlı sonuç parçalı; maliyet kapsamı tamamlanana kadar bu ölçüde tempo farkı hesaplanmaz.</p>}
  </section>;
}
function TempoCard({ metric, pace, left, missing }: { metric: Measure; pace: NonNullable<GoalModel[Measure]>; left: number; missing: number }) {
  const { progress } = pace, marker = 100 * pace.scheduled / pace.target;
  return <article className="plan-tempo-card"><header><div><h3>{goalNames[metric]}</h3><small>Dönem hedefi {amount(pace.target)}</small></div><strong>{progress === null ? "—" : percent(progress)}</strong></header>
    <div className="plan-tempo-track" aria-hidden="true"><i style={{ width: `${Math.min(100, Math.max(0, progress ?? 0))}%` }} /><b style={{ left: `${marker}%` }} /></div>
    <dl className="detail-list plan-result-list"><div><dt>Kayıtlı birikim</dt><dd>{amount(pace.actual)}{metric === "result" && missing > 0 && " · parçalı"}</dd></div>
      <div><dt>Kesime kadar planlanan</dt><dd>{amount(pace.scheduled)}</dd></div><div><dt>Kayıtlı − planlanan</dt><dd>{signed(pace.delta)}</dd></div>
      <div><dt>Tam hedefe kalan</dt><dd>{amount(pace.gap)}</dd></div><div><dt>{left ? `Kalan ${left} gün başına gereken` : "Kalan gün"}</dt><dd>{left ? amount(pace.required) : "Dönem bitti"}</dd></div></dl>
    <p>{progress === null ? metric === "result" && missing > 0 ? `${number(missing)} satış kaleminin maliyet dayanağı eksik; tempo değerlendirilmedi.` : "Bu ölçü için kayıt yok; hedef temposu tek başına gerçekleşme değildir."
      : pace.gap === 0 ? "Kayıtlı toplam hedefe ulaştı; kaynak tamlığı ayrıca doğrulanmalı." : left === 0 ? "Dönem tamamlandı; hedef ile kayıtlı toplam arasındaki fark yukarıda." : "Gereken tempo tahmin değildir. Yalnız kalan farkın takvim günlerine bölümü."}</p>
  </article>;
}
export function GoalsView({ board, boundary, apply }: PlanBoundary & { board: GoalBoard; apply: (path: PlanPath, anchor?: string) => void }) {
  const { scope, cut, basis, elapsed, left } = board;
  const [draft, setDraft] = useState<GoalDraft>(empty), [model, setModel] = useState<GoalModel | null>(null), [error, setError] = useState(""), [showAll, setShowAll] = useState(false);
  useEffect(() => { if (model) jumpPlan("hedef-sonuc"); }, [model]);
  const update = (next: GoalDraft) => { setDraft(next); setModel(null); setError(""); };
  function submit(e: FormEvent) {
    e.preventDefault();
    try { setModel(goalModel(basis, scope, cut, draft)); setError(""); }
    catch (err) { setModel(null); setError(err instanceof Error ? err.message : "Tempo hesaplanamadı."); }
  }
  const observedDays = board.days.filter((d) => d.date <= cut).reverse();
  const dateRows = showAll ? observedDays : observedDays.slice(0, 7);
  return <>
    <PlanHero kind="goals" badge={`HEDEF TEMPOSU · v${scope.version}`} title="Hedefe ulaşmak için günde ne gerekiyor?" note="Gerçekleşen kesimine kadarki kayıtları hedefle karşılaştırın. Varsayımlar geçmişi değiştirmez; kalan gün hesabı tahmin değildir."
      label="Kesime kadar geçen takvim günü" value={`${elapsed} / ${elapsed + left}`} foot={`${dateLabel(cut, true)} kesimi · ${left} gün kaldı`} />
    <section className="analysis-metrics" aria-label="Hedef dayanağı göstergeleri">
      <AnalysisMetric Icon={CircleDollarSign} label="Kayıtlı net satış" value={amount(basis.net)} note="İşlem dönemindeki satış, indirim ve imzalı iadeler." />
      <AnalysisMetric Icon={Target} label="Kayıtlı dönem sonucu" value={amount(basis.result)} note={basis.missingCost ? `${number(basis.missingCost)} maliyet eksiği; bu sonuçla hedef temposu kıyaslanmaz.` : "Kayıtlı giderlerden sonra; tam net kâr değil."} tone={basis.missingCost ? "amber" : "plum"} />
      <AnalysisMetric Icon={CalendarClock} label="Hareket görülen geçmiş gün" value={`${board.observed} / ${elapsed}`} note="Kayıtsız gün, sıfır veya kapanmış gün kabul edilmez." tone="blue" />
    </section>
    <section className="panel plan-panel" aria-label="Dönem hedefi taslağı">
      <SectionTitle title="Dönem hedefi taslağı" caption={`${rangeLabel(scope)} · ${dateLabel(cut)} dahil gerçekleşen · bu sekmede`}>
        {boundary.demo && <button type="button" className="button button-neutral button-compact" onClick={() => update({ net: "16000", result: "7500" })}>Örnek hedefleri doldur</button>}
      </SectionTitle>
      <form className="plan-inline" onSubmit={submit} aria-label="Hedef hesabı">
        <label className="field-label"><span>Dönem net satış hedefi (₺)</span><input className="ledger-select" inputMode="decimal" maxLength={11} value={draft.net} onChange={(e) => update({ ...draft, net: e.target.value })} placeholder="Örn. 16000,00" /></label>
        <label className="field-label"><span>Dönem kayıtlı sonuç hedefi (₺)</span><input className="ledger-select" inputMode="decimal" maxLength={11} value={draft.result} onChange={(e) => update({ ...draft, result: e.target.value })} placeholder="İsteğe bağlı" /></label>
        <button className="button button-primary" type="submit"><Calculator size={16} /> Tempoyu hesapla</button>
        {(draft.net || draft.result) && <button className="text-link" type="button" onClick={() => update(empty)}>Hedefleri temizle</button>}
      </form>{error && <div className="plan-pad"><LedgerErrorNote>{error}</LedgerErrorNote></div>}
      <p className="card-note">En az bir pozitif hedef girin. Tarih, kanal, kesim veya sürüm değişince yeni taslak açılır; bu girdiler kaydedilmez.</p>
    </section>
    {model && <section className="panel plan-panel plan-jump" id="hedef-sonuc" tabIndex={-1} aria-label="Hedef temposu sonucu">
      <SectionTitle title="Hedef temposu sonucu" caption={`${model.rules} · çizgi, geçen sürenin hedefte ayırdığı pay`}><ModelDownload board={board} boundary={boundary} model={model} /></SectionTitle>
      <div className="plan-tempos">{(["net", "result"] as const).map((key) => model[key] ? <TempoCard key={key} metric={key} pace={model[key]} left={left} missing={basis.missingCost} /> : null)}</div>
      {!!basis.missingCost && <div className="plan-links"><TextLink href={growthHref("costs", boundary, { scope: { ...scope, to: cut } })}>Dönemdeki satış maliyetlerini incele</TextLink></div>}
    </section>}
    <GoalChart board={board} model={model} />
    {board.day && <section className="panel plan-panel plan-jump" id="plan-gun" tabIndex={-1} aria-label="Hedef gününün dayanağı">
      <SectionTitle title="Hedef gününün dayanağı" caption={`${dateLabel(board.day, true)} · Defter v${scope.version} · işlemin kendi günü`} />
      {board.proof.count ? <><AnalysisSources records={board.proof.items} scope={{ ...scope, from: board.day, to: board.day }} boundary={boundary} linkReturns={!!boundary.workspace} />
        <Pages result={board.proof} label="Hedef günü dayanağı" onPage={(proofPage) => apply({ proofPage }, "plan-gun")} />
      </> : <EmptyState icon={CalendarClock} title="Bu günde sonuç hareketi yok" text="Günlük değerler boş; banka ve ekstre kayıtları sonuç hareketine dönüşmez." />}
      <div className="plan-links"><button className="text-link" type="button" onClick={() => apply({ day: null, proofPage: 1 }, "hedef-gunler")}>Günlere dön</button></div>
    </section>}
    <section className="panel plan-panel plan-jump" id="hedef-gunler" tabIndex={-1} aria-label="Kesime kadarki günler">
      <SectionTitle title="Kesime kadarki günler" caption={`${elapsed} geçmiş gün · kesim sonrası ${left} gün yalnız planda`}>{elapsed > 7 && <button className="button button-neutral button-compact" type="button" onClick={() => setShowAll(!showAll)}>{showAll ? "Son 7 günü göster" : "Tüm günleri göster"}</button>}</SectionTitle>
      <ul className="plan-goal-days">{dateRows.map((d) => <li key={d.date}><Link className="plan-goal-row" prefetch={false} aria-current={board.day === d.date ? "date" : undefined}
        href={`${planHref("goals", boundary, { scope, cut, day: d.date })}#plan-gun`}>
        <span><strong>{dateLabel(d.date, true)}</strong><small>{d.count ? `${number(d.count)} hareket` : "Kayıt yok"}</small></span><span><small>Net satış</small><strong>{amount(d.net)}</strong></span><span><small>Kayıtlı sonuç</small><strong>{amount(d.result)}</strong></span>
      </Link></li>)}</ul>
    </section>
  </>;
}
