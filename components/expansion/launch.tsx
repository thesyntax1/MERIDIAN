"use client";

import { BadgeCheck, ClipboardCheck, Download, ListChecks, Pencil, UserRound } from "lucide-react";
import type { Basket } from "@/lib/expansion/calculate";
import { launchText, type LaunchReview } from "@/lib/expansion/launch";
import { checks, regions, routes, type ExpansionPlan, type Market } from "@/lib/expansion/model";
import { displayDay, planInteger, planMoney } from "@/lib/expansion/presentation";
import { downloadBlob } from "../workspace";

export function ExpansionLaunch({ plan, basket, review, basisVerified, basketTab, settings, economy, proof, followup }: {
  plan: ExpansionPlan; basket: Basket; review: LaunchReview; basisVerified: boolean; basketTab: () => void; settings: () => void;
  economy: (id: string) => void; proof: (market: Market) => void; followup: (market: Market) => void;
}) {
  const fits = basket.rows.length > 0 && !!basket.totals && !basket.overBudget && !basket.overUnits;
  const simulated = plan.source === "sample" || (!!plan.basis && !plan.owner);
  const money = (value: number | null) => planMoney(value, plan.base);
  function download() {
    downloadBlob(`meridian-lansman-taslagi-${plan.on}.txt`, new Blob([launchText(plan, basket, review, basisVerified)], { type: "text/plain;charset=utf-8" }));
  }
  return <div className="exp-launch-grid">
    <section className="panel exp-card exp-launch-head" aria-labelledby="exp-launch-title"><header className="exp-card-head"><div><p className="exp-step"><ClipboardCheck size={15} aria-hidden="true" /> 04 / LANSMAN HAZIRLIĞI</p>
      <h3 id="exp-launch-title">Denemeyi incelemeye devredin</h3><p>Seçili sepeti, tarihlenmiş dayanakları ve her pazarın sorumlusunu aynı özette tutun.</p></div>
      <span className={`exp-pill ${review.ready ? "exp-pill-good" : "exp-pill-warn"}`}><i aria-hidden="true" />{review.ready ? "İncelemeye devredilebilir" : "Beklemede"}</span></header>
      <dl className="exp-basis-metrics">
        <div><dt>Seçili deneme</dt><dd>{planInteger(basket.units)} / {planInteger(plan.capacity)}<small>{basket.rows.length} senaryo · adet</small></dd></div>
        <div><dt>Ayrılacak sermaye · tahmin</dt><dd>{money(basket.rows.length ? basket.totals?.reserve ?? null : null)}<small>{money(plan.budget)} limit{fits ? " · sınır içinde" : ""}</small></dd></div>
        <div><dt>Açık kontrol</dt><dd>{planInteger(review.blocks.length + review.pending)}<small>{basket.reviewed}/{basket.rows.length * checks.length} tarihli dayanak</small></dd></div>
      </dl>
      {!!review.blocks.length && <ul className="exp-launch-blocks" aria-label="Sepet ve kaynak kontrolleri">{review.blocks.map(({ key, text }) => <li key={key}><span>{text}</span>{key === "basis" ? <a className="text-link" href="#exp-applied-basis">Maliyet dayanağı</a> : key === "zero" ? <button type="button" className="text-link" onClick={settings}>Plan ayarları</button> : null}</li>)}</ul>}
      <div className="exp-inline-actions"><button type="button" className="button button-neutral" onClick={basketTab}><ListChecks size={16} aria-hidden="true" /> Deneme sepetine dön</button>
        <button type="button" className="button button-primary" disabled={!basket.rows.length} onClick={download}><Download size={16} aria-hidden="true" /> Lansman özeti indir</button></div>
      <p>{simulated ? "Sentetik girdi içerir. " : plan.owner ? "Özel özet, yalnız yetkili kişilerle paylaşılmalı. " : "Yerel varsayımlar. "}Açık kontroller varsa özette gösterilir. Bu adım satış başlatmaz, stok ayırmaz ve lansman onayı vermez.</p>
    </section>
    {review.rows.map(({ row, action, tasks }) => {
      const { market } = row, economyNeeded = tasks.some(({ key }) => key === "rate" || key === "economy"), usable = !tasks.some(({ key }) => key === "rate");
      return <article className="panel exp-card exp-launch-market" key={market.id} aria-labelledby={`exp-launch-${market.id}`}>
        <header className="exp-card-head"><div><p className="exp-step">{regions[market.region]} · {routes[market.route]}</p><h3 id={`exp-launch-${market.id}`}>{market.name}</h3><p>{planInteger(market.units)} adet · {market.currency} satış · {row.reviewed}/{checks.length} dayanak</p></div>
          <span className={`exp-pill ${tasks.length ? "exp-pill-warn" : "exp-pill-good"}`}>{tasks.length ? `${tasks.length} açık` : "Senaryo kontrolü tamam"}</span></header>
        <dl className="exp-launch-figures"><div><dt>Stres katkısı · tahmin</dt><dd className={(row.stress?.total ?? 0) < 0 && usable ? "exp-negative" : undefined}>{money(usable ? row.stress?.total ?? null : null)}</dd></div><div><dt>Ayrılacak sermaye</dt><dd>{money(usable ? row.reserve : null)}</dd></div></dl>
        <div className="exp-owner"><UserRound size={17} aria-hidden="true" /><div><strong>{action?.lead ?? "Sorumlu atanmamış"}</strong><small>{action ? `Takip · ${displayDay(action.due)}` : "Takip günü bekliyor"}</small></div></div>
        {tasks.length ? <ul className="exp-launch-tasks" aria-label={`${market.name} açık kontroller`}>{tasks.map(({ key, text }) => <li key={key}>{text}</li>)}</ul> : <p className="exp-launch-ok"><BadgeCheck size={15} aria-hidden="true" /> Bu senaryoda açık kontrol kalmadı.</p>}
        <div className="exp-inline-actions"><button type="button" className="button button-neutral button-compact" aria-label={`Takibi düzenle: ${market.name}`} onClick={() => followup(market)}><Pencil size={15} aria-hidden="true" /> Takibi düzenle</button>
          <button type="button" className="button button-neutral button-compact" aria-label={`Hazırlık dayanakları: ${market.name}`} onClick={() => proof(market)}>Dayanaklar</button>
          {economyNeeded && <button type="button" className="button button-neutral button-compact" onClick={() => economy(market.id)}>Birim ekonomisi</button>}
        </div>
      </article>;
    })}
  </div>;
}
