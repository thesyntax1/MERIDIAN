"use client";

import { useState, type FormEvent } from "react";
import { BookCopy, FileSearch, GitCompareArrows, Layers3, Search, TimerReset } from "lucide-react";
import { analysisHref, versionStages, type VersionStage } from "@/lib/analysis/query";
import { eventName } from "@/lib/analysis/source";
import type { VersionBoard, VersionReceipt } from "@/lib/analysis/versions";
import { dateLabel, number } from "@/lib/commerce";
import type { DecisionBoundary } from "@/lib/decision/location";
import { ledgerKinds, type LedgerKind } from "@/lib/ledger/model";
import { amount, Pages, signed } from "../ledger/common";
import { EmptyState, SectionTitle, TextLink } from "../ui";
import { AnalysisHero, AnalysisMetric, AnalysisSources, rangeLabel, stageLabels } from "./common";

function Receipt({ receipt, label }: { receipt: VersionReceipt | null; label: string }) {
  return <details className="analysis-receipt"><summary><BookCopy size={17} /><span>{label} · {receipt ? `v${receipt.version} · ${number(receipt.count)} yeni satır` : "v0 · boş taban"}</span></summary>
    {receipt ? <><p><time dateTime={receipt.createdAt}>{new Intl.DateTimeFormat("tr-TR", { dateStyle: "medium", timeStyle: "short", timeZone: "Europe/Istanbul" }).format(new Date(receipt.createdAt))}</time> · İstanbul</p>
      <ul>{receipt.files.map((f) => <li key={f.kind}><strong>{f.name}</strong><small>{eventName[f.kind]} · {number(f.count)} giriş satırı</small></li>)}</ul></> : <p>İlk aktarım öncesi tabanda defter hareketi yok.</p>}
  </details>;
}
export function VersionsView({ board, boundary, apply }: { board: VersionBoard; boundary: DecisionBoundary; apply: (next: { q?: string; stage?: VersionStage; event?: LedgerKind | "all"; page?: number }, anchor?: string) => void }) {
  const { scope, base, counts, known, before, after, receipts } = board;
  const [q, setQ] = useState(board.q), [kind, setKind] = useState(board.event);
  function search(e: FormEvent) { e.preventDefault(); apply({ q: q.trim(), event: kind, page: 1 }, "eklenen-kayitlar"); }
  const withEffect = known.movements > 0;
  const filters = [stageLabels[board.stage], board.event !== "all" && eventName[board.event], board.q && `Arama: ${board.q}`].filter(Boolean).join(" · ");
  return <>
    <AnalysisHero tool="versions" eyebrow={`SABİT KESİM · v${base} → v${scope.version}`} title="Yeni aktarımda ne değişti?" note="Yalnız sonradan eklenen kayıtlar listelenir. İşlem tarihi ile hangi sürümde yüklendiği ayrı tutulur."
      label="Eklenen dönem kâr hareketlerinin etkisi" value={signed(withEffect ? known.effect : null)} context={withEffect ? `${number(known.movements)} kâr hareketi · Finans sonucuna kayıtlı etkisi` : "Bu dönemde yeni kâr hareketi yok."} />
    <section className="analysis-metrics" aria-label="Aktarım göstergeleri">
      <AnalysisMetric Icon={Layers3} label="Eklenen kayıt" value={number(counts.all)} note={`${number(counts.inside)} dönemde · ${number(counts.before)} önce · ${number(counts.after)} sonra`} />
      <AnalysisMetric Icon={TimerReset} label="Dönem öncesi yeni maliyet" value={number(known.earlierCosts)} note="Eski işlem günü; bu dönemde maliyet dayanağını tamamlayabilir." tone="amber" />
      <AnalysisMetric Icon={FileSearch} label="Dönemde kâra girmeyen kayıt" value={number(known.moneyExcluded)} note="Banka, ekstre, hakediş dağıtımı, rezerv veya mahsup." tone="blue" />
    </section>
    <section className="panel analysis-panel" aria-label="Sabit dönem sonuçları"><SectionTitle title="Sabit dönem sonuçları" caption={`${rangeLabel(scope)} · ${scope.channel === "all" ? "Tüm kanallar" : scope.channel} · Aynı işlem aralığı`}><GitCompareArrows size={21} /></SectionTitle>
      <div className="analysis-version-pair">{([{ v: base, data: before, label: "İlk sürüm" }, { v: scope.version, data: after, label: "Son sürüm" }]).map(({ v, data, label }) => <article key={v}>
        <span className="badge badge-neutral">{label} · v{v}</span><strong className={(data.result ?? 0) < 0 ? "negative-text" : ""}>{amount(data.result)}</strong><small>{data.result === null ? "Hareket yok" : data.missingCostLines ? "Parçalı kayıtlı sonuç" : "Kayıtlı sonuç"}</small>
        <dl className="detail-list"><div><dt>Net satış</dt><dd>{amount(data.eventCount ? data.netSales : null)}</dd></div><div><dt>Maliyet eksik satış kalemi</dt><dd>{number(data.missingCostLines)}</dd></div><div><dt>Kâr hareketi</dt><dd>{number(data.eventCount)}</dd></div></dl>
        {v > 0 && <TextLink href={analysisHref("channels", boundary, { scope: { ...scope, version: v } })}>Bu sürümü radarda aç</TextLink>}
      </article>)}</div>
      <div className="analysis-receipts"><Receipt label="İlk aktarım makbuzu" receipt={receipts.before} /><Receipt label="Son aktarım makbuzu" receipt={receipts.after} /></div>
      <p className="card-note">Sonuçlar kayıtlı işlemlerdir, tam kâr iddiası değildir. Dönem dışı satır bu tutara girmez; geçmiş maliyet kaydı kapsamı değiştirebilir. Banka ve ekstre kâra eklenmez. Makbuz adetleri, tarih ve kanal filtresinden bağımsız olarak aktarımın tamamına aittir.</p>
    </section>
    <section className="panel analysis-panel analysis-jump" id="eklenen-kayitlar" tabIndex={-1} aria-label="Eklenen defter kayıtları">
      <SectionTitle title="Eklenen defter kayıtları" caption={`${number(board.records.count)} eşleşme · ${filters} · Aktarım sürümü ve işlem günü sıralı`}><FileSearch size={21} /></SectionTitle>
      <div className="analysis-filters" role="group" aria-label="İşlem tarihi aralığı">{versionStages.map((stage) => <button type="button" key={stage} aria-pressed={stage === board.stage} onClick={() => apply({ stage, page: 1 }, "eklenen-kayitlar")}>{stageLabels[stage]} <small>{counts[stage]}</small></button>)}</div>
      <form className="analysis-search" aria-label="Eklenen kayıtları ara" onSubmit={search}>
        <label className="field-label"><span>Dosya, olay, ürün veya hakediş</span><input type="search" className="ledger-select" maxLength={80} value={q} placeholder="Örn. banka veya SKU-W01" onChange={(e) => setQ(e.target.value)} /></label>
        <label className="field-label"><span>Kayıt türü</span><select className="ledger-select" aria-label="Kayıt türü" value={kind} onChange={(e) => setKind(e.target.value as LedgerKind | "all")}><option value="all">Tüm türler</option>{ledgerKinds.map((e) => <option key={e} value={e}>{eventName[e]} · {board.types[e]}</option>)}</select></label>
        <button type="submit" className="button button-neutral"><Search size={15} /> Ara</button>{(board.q || board.event !== "all") && <button type="button" className="text-link" onClick={() => apply({ q: "", event: "all", page: 1 }, "eklenen-kayitlar")}>Temizle</button>}
      </form>
      {board.records.count ? <AnalysisSources records={board.records.items} scope={scope} boundary={boundary} /> : <EmptyState icon={FileSearch} title="Bu filtrede eklenen kayıt yok" text="Başka bir kayıt türü, tarih aralığı veya sürüm çifti seçin." />}
      <Pages result={board.records} label="Eklenen kayıt" onPage={(page) => apply({ page }, "eklenen-kayitlar")} />
    </section>
  </>;
}
