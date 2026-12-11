"use client";

import { useMemo, useState } from "react";
import { ArrowUpRight, Box, Check, ChevronRight, Clock3, Database, Gauge, Layers2, Package, ReceiptText, Sparkles, TriangleAlert, Wallet } from "lucide-react";
import { dateLabel, decimal, forecastInventory, money, number, percent, preciseMoney, reconcile } from "@/lib/commerce";
import { actionTone, actionTypeLabels, SignalIcon } from "./signals";
import { ProductCell } from "./financial";
import { StatCard } from "./stat-card";
import { EmptyState, PageHeading, SectionTitle, TextLink } from "./ui";
import { useWorkspace } from "./workspace";
import { IntelHero } from "./intel-hero";

export const stockStatus = { risk: { title: "Tükenme riski", tone: "amber" }, slow: { title: "Yavaş dönen", tone: "blue" }, unknown: { title: "Geçmiş yetersiz", tone: "neutral" }, healthy: { title: "Sağlıklı", tone: "green" } };
export const paymentStatus = { matched: { title: "Eşleşti", tone: "green" }, difference: { title: "Fark var", tone: "red" }, pending: { title: "Bekleniyor", tone: "amber" }, unmatched: { title: "Eşleşme yok", tone: "neutral" } };

type InventoryFilter = "all" | keyof typeof stockStatus;
type PaymentFilter = "all" | keyof typeof paymentStatus;

export function InventoryPage() {
  const { source, isDemo, snapshot, setDetail } = useWorkspace();
  const stock = useMemo(() => forecastInventory(source), [source]);
  const [filter, setFilter] = useState<InventoryFilter>("all");
  const filtered = stock.filter((p) => filter === "all" || p.status === filter);
  const atRisk = stock.filter((p) => p.status === "risk");
  const slow = stock.filter((p) => p.status === "slow");
  const asOf = source.inventoryDate ?? source.endDate;
  return <div className="page-flow">
    <PageHeading eyebrow="INVENTORY INTELLIGENCE" title="Stok zekâsı" subtitle="Tükenme riskini ve envantere bağlı sermayeyi takip edin."><span className="scope-chip"><Clock3 size={15} /> {stock.length ? `Stok kesimi · ${dateLabel(asOf)}` : "Stok kesimi bekleniyor"}</span><TextLink href="/stok-planlayici">Bütçeli alım planı</TextLink></PageHeading>
    {stock.length === 0 ? <section className="panel"><EmptyState title="Stok anlık görüntüsü bulunamadı" text={snapshot ? "Bir stok dosyası yükleyin. Talep tahmini için stok kesiminin çevresinde 28 günlük satış geçmişi de gerekir." : "Yerel satış CSV’si stok adedi veya tedarik süresi içermez. Stok dosyasını özel çalışma alanından yükleyin."} icon={Package} link={{ href: "/entegrasyonlar", label: "Veri kaynaklarını aç" }} /></section> : <>
      <div className="kpi-grid kpi-three">
        <StatCard label="Stokta bağlı sermaye" value={money(stock.reduce((sum, p) => sum + p.tied, 0))} icon={Wallet} caption="Maliyet × eldeki adet" />
        <StatCard label="Tükenme riski taşıyan" value={`${number(atRisk.length)} ürün`} icon={TriangleAlert} caption="Stok kapsamı ≤ tedarik süresi" />
        <StatCard label="Yavaş dönen stok" value={`${number(slow.length)} ürün`} icon={Box} caption="65 günden fazla stok veya talep yok" />
      </div>
      <section className="panel table-panel operations-table">
        <SectionTitle title="Ürün bazında stok sağlığı" caption={`${isDemo ? "Örnek stok kesimi" : "Stok kesimi"}: ${dateLabel(asOf, true)}`}><div className="segmented" aria-label="Stok durumu">{(["all", "risk", "slow", "healthy"] as InventoryFilter[]).map((value) => <button key={value} type="button" aria-pressed={filter === value} onClick={() => setFilter(value)}>{value === "all" ? "Tümü" : value === "risk" ? "Riskli" : stockStatus[value].title}</button>)}</div></SectionTitle>
        {!filtered.length ? <EmptyState title="Bu durumda ürün yok" text="Diğer ürünleri görmek için stok filtresini değiştirin." icon={Package} /> : <div className="table-scroll pin-first" role="region" aria-label="Stok görünümü tablosu" tabIndex={0}><table>
          <thead><tr><th>Ürün</th><th className="table-right">Eldeki</th><th className="table-right">Talep / gün</th><th className="table-right">Stok kapsamı</th><th className="table-right">Önerilen sipariş</th><th>Durum</th><th><span className="sr-only">Ayrıntı</span></th></tr></thead>
          <tbody>{filtered.map((p) => <tr key={p.sku}>
            <td><button type="button" className="product-link" onClick={() => setDetail({ type: "stock", id: p.sku })}><ProductCell product={p} /></button></td><td className="table-right">{number(p.onHand)}</td><td className="table-right">{p.rate === null ? "—" : decimal(p.rate)}</td><td className="table-right">{p.coverage === null ? "—" : `${decimal(p.coverage)} gün`}</td><td className="table-right">{p.reorder === null ? "—" : `${number(p.reorder)} adet`}</td><td><span className={`badge badge-${stockStatus[p.status].tone}`}>{stockStatus[p.status].title}</span></td><td className="row-tail"><button type="button" className="icon-button row-arrow" aria-label={`${p.name} stok ayrıntıları`} onClick={() => setDetail({ type: "stock", id: p.sku })}><ChevronRight size={16} /></button></td>
          </tr>)}</tbody>
        </table></div>}
      </section>
      <section className="panel method-banner"><span className="section-icon"><Gauge size={21} /></span><div><h2>Tahmini nasıl hesaplıyoruz?</h2><p>Kapsam, eldeki stokun son 28 günlük ortalama günlük satışa bölünmesiyle bulunur. Sipariş önerisi, tedarik süresi ve 7 günlük tamponu karşılamayı hedefler. Kesimi kapsayan geçmiş yoksa tahmin gösterilmez. Kampanya, mevsimsellik ve yoldaki siparişler hesaba katılmaz.</p></div><TextLink href="/simulator">Senaryo dene</TextLink></section>
    </>}
  </div>;
}

export function ReconciliationPage() {
  const { paymentPeriod, channel, source, isDemo, snapshot, setDetail } = useWorkspace();
  const data = useMemo(() => reconcile(source, paymentPeriod, channel), [source, paymentPeriod, channel]);
  const [filter, setFilter] = useState<PaymentFilter>("all");
  const filtered = data.filter((row) => filter === "all" || row.status === filter);
  const deviations = data.filter((row) => row.status === "difference");
  const calculable = data.filter((row) => row.expected !== null);
  const unresolved = data.length - calculable.length;
  return <div className="page-flow">
    <PageHeading eyebrow="FINANCIAL RECONCILIATION" title="Finansal mutabakat" subtitle="Beklenen ve gerçekleşen ödemeleri referans bazında karşılaştırın." period paymentPeriod channel><TextLink href="/finans-defteri">Ekstre ve banka defterini aç</TextLink></PageHeading>
    {source.settlements.length === 0 ? <section className="panel"><EmptyState title="Ödeme kaydı bulunamadı" text={snapshot ? "Ödeme dosyasını ve aynı referansı taşıyan sipariş dosyasını yükleyin." : "Yerel satış dosyası ödeme hareketi içermez. Ödeme dosyasını özel çalışma alanından yükleyin."} icon={ReceiptText} link={{ href: "/entegrasyonlar", label: "Veri kaynaklarını aç" }} /></section> : <>
      <div className="kpi-grid kpi-three">
        <StatCard label="Beklenen ödeme" value={calculable.length ? money(calculable.reduce((sum, p) => sum + (p.expected ?? 0), 0)) : "—"} icon={ReceiptText} caption={`${calculable.length} referans hesaplandı`} />
        <StatCard label="Alınan ödeme" value={money(data.reduce((sum, p) => sum + (p.received ?? 0), 0))} icon={Wallet} caption={`${data.filter((p) => p.received !== null).length} kayıtlı ödeme`} />
        <StatCard label="Eksik ödeme farkı" value={calculable.length ? money(deviations.reduce((sum, p) => sum + Math.max(0, -(p.difference ?? 0)), 0)) : "—"} icon={TriangleAlert} caption={`${deviations.length} tutarsız kayıt`} />
      </div>
      <section className="panel table-panel operations-table">
        <SectionTitle title="Ödeme kayıtları" caption={isDemo ? "Karşılaştırma için oluşturulmuş örnek referanslar" : "Ödeme referansı bazında karşılaştırma"}>
          <div className="segmented" aria-label="Ödeme durumu">{(["all", "difference", "matched", "pending", ...(data.some((p) => p.status === "unmatched") ? ["unmatched"] : [])] as PaymentFilter[]).map((value) => <button key={value} type="button" aria-pressed={filter === value} onClick={() => setFilter(value)}>{value === "all" ? "Tümü" : paymentStatus[value].title}</button>)}</div>
        </SectionTitle>
        {unresolved > 0 && <p className="quality-note">{unresolved} referans için kaynak sipariş veya tarih doğrulanamadı; bu kayıtlar eksik ödeme olarak sayılmaz.</p>}
        {!filtered.length ? <EmptyState title="Ödeme kaydı bulunamadı" text="Dönemi, kanalı veya durum filtresini değiştirin." icon={ReceiptText} /> : <div className="table-scroll pin-first" role="region" aria-label="Ödeme mutabakat tablosu" tabIndex={0}><table>
          <thead><tr><th>Ödeme / Kanal</th><th>Tarih</th><th className="table-right">Beklenen</th><th className="table-right">Alınan</th><th className="table-right">Fark</th><th>Durum</th><th><span className="sr-only">Ayrıntı</span></th></tr></thead>
          <tbody>{filtered.map((row) => <tr key={row.key}>
            <td><button type="button" className="product-link slim-identity" onClick={() => setDetail({ type: "settlement", id: row.key })}><strong>{row.id}</strong><small>{row.channel}</small></button></td><td>{dateLabel(row.date)}</td><td className="table-right">{row.expected === null ? "—" : preciseMoney(row.expected)}</td><td className="table-right">{row.received === null ? "—" : preciseMoney(row.received)}</td><td className={`table-right ${row.difference ? "negative-text" : "muted"}`}>{row.difference === null ? "—" : preciseMoney(row.difference)}</td><td><span className={`badge badge-${paymentStatus[row.status].tone}`}>{paymentStatus[row.status].title}</span></td><td className="row-tail"><button type="button" className="icon-button row-arrow" aria-label={`${row.id} ayrıntıları`} onClick={() => setDetail({ type: "settlement", id: row.key })}><ChevronRight size={16} /></button></td>
          </tr>)}</tbody>
        </table></div>}
      </section>
      <section className="panel method-banner"><span className="section-icon"><ReceiptText size={20} /></span><div><h2>Bir fark nasıl tanımlanır?</h2><p>Fark = alınan ödeme − beklenen ödeme. Henüz ödenmemiş referanslar ayrı gösterilir; eksik ödeme toplamına katılmaz. {isDemo ? "Örnekte beklenen tutar, referansın kapsadığı satışlardan iade ve komisyon çıkarılarak hesaplanır." : "Beklenen tutar, eşleşen sipariş satırlarının brüt satışından kayıtlı iade ve komisyon çıkarılarak hesaplanır. Eşleşme yoksa bir fark raporlanmaz."}</p></div></section>
    </>}
  </div>;
}

export function AnomaliesPage() {
  const { actions, openActions, reviewed, toggleReviewed, setDetail } = useWorkspace();
  const [filter, setFilter] = useState<"open" | "done" | "all">("open");
  const [kind, setKind] = useState<keyof typeof actionTypeLabels | "all">("all");
  const filtered = actions.filter((a) => (filter === "all" || (filter === "done") === reviewed.includes(a.id)) && (kind === "all" || kind === a.type));
  const states = [{ key: "open", label: "Açık", count: openActions.length }, { key: "done", label: "İncelenen", count: actions.length - openActions.length }, { key: "all", label: "Tümü", count: actions.length }] as const;
  return <div className="page-flow">
    <PageHeading eyebrow="ANOMALY DETECTION" title="Anomali ve aksiyon merkezi" subtitle="Denetlenebilir sinyalleri inceleyin, önceliklendirin ve takip edin." period channel />
    <section className="panel anomaly-filter"><div className="segmented" aria-label="Aksiyon durumu">{states.map((state) => <button key={state.key} type="button" aria-pressed={filter === state.key} onClick={() => setFilter(state.key)}>{state.label}<small>{state.count}</small></button>)}</div><label className="select-wrap"><span className="sr-only">Aksiyon türü</span><select value={kind} onChange={(e) => setKind(e.target.value as typeof kind)}><option value="all">Tüm sinyaller</option>{Object.entries(actionTypeLabels).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label></section>
    {!filtered.length ? <section className="panel"><EmptyState title="Bu görünümde aksiyon yok" text="Diğer sinyalleri görmek için durumu, dönemi veya kanalı değiştirin." icon={Check} /></section> : <div className="signal-grid">{filtered.map((a) => <article className="panel signal-card" key={a.id}>
      <div className="signal-card-top"><SignalIcon type={a.type} /><span>{actionTypeLabels[a.type]}</span><span className={`badge badge-${actionTone[a.type]}`}>{a.badge}</span></div>
      <h2>{a.title}</h2><b>{a.subject}</b><p>{a.description}</p>
      <div className="signal-card-actions"><button type="button" className="text-link" onClick={() => setDetail({ type: "action", id: a.id })}>İncele <ArrowUpRight size={15} /></button><button type="button" className="button button-neutral button-compact" onClick={() => toggleReviewed(a.id)}>{reviewed.includes(a.id) ? "Yeniden aç" : <><Check size={14} /> İncelendi</>}</button></div>
    </article>)}</div>}
    <section className="panel method-banner"><span className="section-icon"><TriangleAlert size={20} /></span><div><h2>Sinyaller hangi kurallara bağlı?</h2><p>Marj sinyali için her iki dönemde de en az 12 sipariş ve pozitif net satış gerekir. En az 5 puanlık gerileme işaretlenir. Stok sinyalleri çalışma alanı genelinde, ödeme sinyalleri seçili kanal ve ödeme kesimi için değerlendirilir.</p></div></section>
  </div>;
}

export function IntelligencePage() {
  const { report, openActions, source } = useWorkspace();
  const leader = report.products[0];
  const losing = report.products.filter((p) => p.profit < 0);
  const profitableChannel = report.channelResults.filter((p) => p.netSales > 0).sort((a, b) => b.margin - a.margin)[0];
  return <div className="page-flow">
    <PageHeading eyebrow="AÇIKLANABİLİR TİCARET ZEKÂSI" title="Meridian Intelligence" subtitle="Her önerinin arkasındaki veriyi ve hesabı görün." period channel />
    <IntelHero expanded />
    {!report.products.length ? <section className="panel"><EmptyState title="İçgörü için veri bulunamadı" text="Kanalı veya tarihi değiştirerek yeniden deneyin." icon={Sparkles} /></section> : <div className="signal-grid insights-grid">
      {leader && <article className="panel signal-card"><div className="signal-card-top"><span className="section-icon"><Wallet size={18} /></span><span>ÜRÜN PERFORMANSI</span></div><h2>Kayıtlı kârda ilk sırada</h2><b>{leader.name}</b><p>Seçili dönemde {money(leader.profit)} kayıtlı kâr ile listenin başında. {leader.netSales > 0 && `Kayıtlı kâr marjı ${percent(leader.margin)}.`}</p><TextLink href={`/karlilik?sku=${encodeURIComponent(leader.sku)}`}>Maliyet dökümünü aç</TextLink></article>}
      <article className="panel signal-card"><div className="signal-card-top"><span className="section-icon"><TriangleAlert size={18} /></span><span>NEGATİF KÂRLILIK</span></div><h2>{losing.length ? `${losing.length} üründe sonuç negatif` : "Negatif kayıtlı sonuç yok"}</h2><p>{losing.length ? `Bu ürünlerde toplam kayıtlı sonuç ${money(losing.reduce((sum, p) => sum + p.profit, 0))}. En düşük kayıtlı kâr ${losing.at(-1)!.name} ürününde.` : "Bu dönem ve kanal seçimiyle hesaplanan hiçbir ürünün kayıtlı kârı negatif değil."}</p><TextLink href={losing.length ? `/karlilik?sku=${encodeURIComponent(losing.at(-1)!.sku)}` : "/karlilik#urunler"}>Ürünleri incele</TextLink></article>
      {profitableChannel && <article className="panel signal-card"><div className="signal-card-top"><span className="section-icon"><Layers2 size={18} /></span><span>KANAL PERFORMANSI</span></div><h2>En yüksek kâr marjı</h2><b>{profitableChannel.name}</b><p>İade sonrası satışta {percent(profitableChannel.margin)} kayıtlı marj. Seçili kanal filtresi bu sıralamayı etkiler.</p><TextLink href="/karlilik">Kanal kârlılığını aç</TextLink></article>}
    </div>}
    <section className="panel method-banner"><span className="section-icon"><Database size={20} /></span><div><h2>Kaynağı doğrulanabilir, kural tabanlı analiz</h2><p>Veri kesimi: {dateLabel(source.endDate, true)}. Bulgular kayıtlı satış, gider, stok ve ödeme verilerinden hesaplanır. Bir gider payındaki artış ile marj düşüşünün birlikte görülmesi nedensellik kanıtı değildir.</p></div><TextLink href="/anomaliler">{openActions.length} açık aksiyon</TextLink></section>
  </div>;
}
