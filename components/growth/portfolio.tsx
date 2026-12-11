"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import { ArrowRight, Boxes, CircleDollarSign, Layers3, PackageSearch, Search, Target } from "lucide-react";
import { number, percent } from "@/lib/commerce";
import { controlHandoffScope } from "@/lib/control/location";
import { controlHref } from "@/lib/control/query";
import { decisionHref, type DecisionBoundary } from "@/lib/decision/location";
import type { PortfolioBoard } from "@/lib/growth/portfolio";
import { planHref } from "@/lib/planning/query";
import { growthHref, portfolioSorts, segments, type GrowthPath, type PortfolioSort } from "@/lib/growth/query";
import { AnalysisMetric, AnalysisSources } from "../analysis/common";
import { MarketBasisLink } from "../expansion/basis-link";
import { amount, Pages } from "../ledger/common";
import { EmptyState, SectionTitle, TextLink } from "../ui";
import { GrowthHero, portfolioSortLabels, segmentLabels } from "./common";

export function PortfolioView({ board, boundary, apply }: { board: PortfolioBoard; boundary: DecisionBoundary; apply: (next: GrowthPath, anchor?: string) => void }) {
  const { scope, summary: s, selected } = board;
  const [q, setQ] = useState(board.q), [sort, setSort] = useState(board.sort);
  function search(event: FormEvent) { event.preventDefault(); apply({ q: q.trim(), portfolioSort: sort, page: 1, sku: null, proofPage: 1 }, "portfoy-listesi"); }
  const scopeFor = selected && { ...scope, channel: selected.channel };
  return <>
    <GrowthHero kind="portfolio" tagline={`ABC PORTFÖYÜ · v${scope.version}`} title="Satışın hangi ürünlerde toplandığını görün." note="Aynı SKU kodu başka kanalda ayrı tutulur. Sınıflar indirim sonrası, iade öncesi satışa göre; kayıtlı sonuç ise işlem günü hareketlerine göre hesaplanır."
      label="İlk üç SKU’nun satış payı" value={s.top3 === null ? "—" : percent(s.top3)} foot={`${number(s.priced)} pozitif satış paylı kanal–SKU · ${number(s.soldLines)} satış kalemi`} />
    <section className="analysis-metrics" aria-label="Portföy göstergeleri">
      <AnalysisMetric Icon={CircleDollarSign} label="İndirim sonrası satış" value={amount(s.basis)} note="ABC’nin payda tutarı; iadeden önce." />
      <AnalysisMetric Icon={Layers3} label="Ürünlere bağlı kayıtlı sonuç" value={amount(s.assigned)} note={s.incomplete ? `${number(s.incomplete)} kanal–SKU’da maliyet eksik; sonuç parçalı.` : "Atanmamış giderler bu tutara dahil değil."} tone={s.incomplete ? "amber" : "blue"} />
      <AnalysisMetric Icon={Target} label="Tüm kapsamın kayıtlı sonucu" value={amount(s.total)} note={`Ürüne atanmamış gider: ${amount(s.total === null ? null : s.unassigned)}`} tone="plum" />
    </section>
    <section className="panel growth-panel" aria-label="ABC dağılımı">
      <SectionTitle title="ABC dağılımı" caption="Arama veya liste sırası bu payları değiştirmez."><Boxes size={21} /></SectionTitle>
      {s.basis !== null && s.basis > 0 && <div className="growth-band-track" aria-hidden="true">{board.groups.filter((g) => g.basis > 0).map((g) => <span key={g.band} data-band={g.band} style={{ flexGrow: g.share ?? 0 }} />)}</div>}
      <div className="growth-bands">{board.groups.map((g) => <button key={g.band} type="button" data-band={g.band} className="growth-band" aria-pressed={board.segment === g.band}
        onClick={() => apply({ segment: board.segment === g.band ? "all" : g.band, page: 1, sku: null, proofPage: 1 }, "portfoy-listesi")}>
        <span>{segmentLabels[g.band]}</span><strong>{g.band === "none" ? `${number(g.count)} SKU` : g.share === null ? "—" : percent(g.share)}</strong><small>{g.band === "none" ? "İade/gider veya bedelsiz satış olabilir" : `${number(g.count)} SKU · ${amount(g.basis)}`}</small>
      </button>)}</div>
      <p className="card-note">A: birikim %80’e varmadan başlayan ürünler; B: %80–95; C: sonrası. Eşit satış tutarlı ürünler aynı grupta kalır; son ürün eşiği aşabilir. Bu bir stok veya fiyat önerisi değildir.</p>
    </section>
    {selected && scopeFor && <section className="panel growth-panel growth-jump" id="portfoy-dayanak" tabIndex={-1} aria-label="Ürün hareketlerinin dayanağı">
      <SectionTitle title="Ürün hareketlerinin dayanağı" caption={`${selected.product} · ${selected.sku} · ${selected.channel} · Defter v${scope.version}`}><PackageSearch size={21} /></SectionTitle>
      <div className="growth-detail-chips"><span>{segmentLabels[selected.segment]}</span><span>Satış payı {selected.share === null ? "—" : percent(selected.share)}</span><span>İade sonrası net satış {amount(selected.netSales)}</span><span>{selected.missingCostLines ? `${number(selected.missingCostLines)} maliyet eksiği` : "İlgili kalemlerin maliyet kaydı var"}</span></div>
      <div className="growth-link-row">
        <TextLink href={growthHref("baskets", boundary, { scope: scopeFor, q: selected.sku })}>Sepette bu ürünü ara</TextLink>
        <TextLink href={`${planHref("rhythm", boundary, { scope: scopeFor, sku: selected.sku })}#ritim-takvim`}>Satış ritmini aç</TextLink>
        <TextLink href={growthHref("costs", boundary, { scope: scopeFor, q: selected.sku })}>Satış maliyetlerini incele</TextLink>
        <MarketBasisLink origin="portfolio" boundary={boundary} scope={scopeFor} focus={selected} />
        {boundary.workspace && selected.soldUnits > 0 && controlHandoffScope(scopeFor) && <TextLink href={`${controlHref("pulse", boundary, { scope: scopeFor, sku: selected })}#kontrol-dayanak`}>Bu ürünün maliyet nabzı</TextLink>}
        {boundary.workspace && <TextLink href={decisionHref({ workspace: boundary.workspace, scope: scopeFor, focus: { sku: selected.sku, channel: selected.channel } })}>Ürün kararını aç</TextLink>}
        <button type="button" className="text-link" onClick={() => apply({ sku: null, proofPage: 1 }, "portfoy-listesi")}>Dayanağı kapat <ArrowRight size={15} /></button>
      </div>
      <AnalysisSources records={board.proof.items} scope={scopeFor} boundary={boundary} linkReturns={!!boundary.workspace} />
      <Pages result={board.proof} label="Ürün dayanağı" onPage={(proofPage) => apply({ proofPage }, "portfoy-dayanak")} />
    </section>}
    <section className="panel growth-panel growth-jump" id="portfoy-listesi" tabIndex={-1} aria-label="Kanal ve SKU portföyü">
      <SectionTitle title="Kanal ve SKU portföyü" caption={`${number(board.items.count)} eşleşme · ${segmentLabels[board.segment]} · ${portfolioSortLabels[board.sort]}`} />
      <div className="analysis-filters" role="group" aria-label="Portföy grubu">{segments.map((segment) => <button key={segment} type="button" aria-pressed={board.segment === segment}
        onClick={() => apply({ segment, page: 1, sku: null, proofPage: 1 }, "portfoy-listesi")}>{segmentLabels[segment]}</button>)}</div>
      <form className="growth-filter" onSubmit={search} aria-label="Portföyde ara">
        <label className="field-label"><span>Ürün veya SKU</span><input type="search" className="ledger-select" value={q} maxLength={80} onChange={(e) => setQ(e.target.value)} placeholder="Örn. Kamp Termosu" /></label>
        <label className="field-label"><span>Portföy sırası</span><select className="ledger-select" aria-label="Portföy sırası" value={sort} onChange={(e) => setSort(e.target.value as PortfolioSort)}>{portfolioSorts.map((s) => <option key={s} value={s}>{portfolioSortLabels[s]}</option>)}</select></label>
        <button type="submit" className="button button-neutral"><Search size={15} /> Ara</button>
        {(board.q || board.sort !== "sales") && <button type="button" className="text-link" onClick={() => apply({ q: "", portfolioSort: "sales", page: 1, sku: null, proofPage: 1 }, "portfoy-listesi")}>Aramayı temizle</button>}
      </form>
      {board.items.count ? <ul className="growth-rows growth-product-list">{board.items.items.map((r) => <li key={`${r.channel}:${r.sku}`}>
        <Link className="growth-product-row" href={`${growthHref("portfolio", boundary, { scope, sku: { sku: r.sku, channel: r.channel }, q: board.q, segment: board.segment, portfolioSort: board.sort, page: board.items.page })}#portfoy-dayanak`}
          prefetch={false} aria-label={`${r.product} · ${r.channel} ürün dayanağı`} aria-current={selected?.sku === r.sku && selected.channel === r.channel ? "true" : undefined}>
          <span className="growth-product-title"><i data-band={r.segment}>{r.segment === "none" ? "—" : r.segment}</i><span><strong>{r.product}</strong><small>{r.sku} · {r.channel}</small></span></span>
          <span><small>İndirim sonrası satış</small><strong>{amount(r.basis)}</strong></span><span><small>Satış payı / birikim</small><strong>{r.share === null ? "—" : `${percent(r.share)} / ${percent(r.cumulative!)}`}</strong></span>
          <span><small>{r.missingCostLines ? "Parçalı kayıtlı sonuç" : "Kayıtlı sonuç"}</small><strong className={(r.result ?? 0) < 0 ? "negative-text" : ""}>{amount(r.result)}</strong></span><ArrowRight size={17} />
        </Link>
      </li>)}</ul> : <EmptyState icon={PackageSearch} title="Eşleşen ürün yok" text="Filtreleri sıfırlayın veya kanalı ve tarih kapsamını değiştirin. Olmayan satışlar sıfır kâr kabul edilmez." />}
      <Pages result={board.items} label="Portföy" onPage={(page) => apply({ page }, "portfoy-listesi")} />
    </section>
  </>;
}
