"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import {
  ArrowDown, ArrowDownUp, ArrowUp, Backpack, Banknote, ChevronRight, CupSoda,
  Footprints, Headphones, LampDesk, Package, Percent, Search, ShoppingBag, Wallet, Watch, type LucideIcon,
} from "lucide-react";
import { decimal, expenseKeys, expenseLabels, money, number, percent, percentChange, preciseMoney, type Product, type ProductResult } from "@/lib/commerce";
import { useWorkspace } from "./workspace";
import { ChannelSelect, EmptyState, SectionTitle, TextLink } from "./ui";
import { StatCard } from "./stat-card";

export function SalesReportBasis() {
  return <aside className="panel sales-report-basis" aria-label="Satış raporunun hesap kapsamı">
    <div><strong>Satış raporu · Kayıtlı giderlerle hesaplanır</strong><p>Kayıtlı kâr bu satış kaynağındaki giderlerle sınırlıdır; kaydedilmemiş giderler ve tam net kâr bilinmez. Finans defteri ayrı bir kaynaktır.</p></div>
    <TextLink href="/finans-defteri">Finansal dayanağı incele</TextLink>
  </aside>;
}

export function KpiGrid({ emphasizeProfit = false }: { emphasizeProfit?: boolean }) {
  const { report } = useWorkspace();
  const { totals, previous, daily, hasPrevious } = report;
  if (!report.products.length) return <section className="panel"><EmptyState title="Bu kapsamda satış kaydı yok" text="Kayıt olmadan kâr hesaplanmaz. Tarih aralığını veya kanalı değiştirin." icon={Banknote} /></section>;
  const entries = [
    { label: "Brüt satış", value: money(totals.gross), move: percentChange(totals.gross, previous.gross), icon: Banknote, data: daily.map((d) => d.gross), point: false },
    { label: "Kayıtlı kâr", value: money(totals.profit), move: percentChange(totals.profit, previous.profit), icon: Wallet, data: daily.map((d) => d.profit), point: false },
    { label: "Kâr marjı", value: totals.netSales > 0 ? percent(totals.margin) : "—", move: totals.netSales > 0 && previous.netSales > 0 ? totals.margin - previous.margin : null, icon: Percent, data: daily.map((d) => d.margin), point: true },
    { label: "Siparişler", value: number(totals.orders), move: percentChange(totals.orders, previous.orders), icon: ShoppingBag, data: daily.map((d) => d.orders), point: false },
  ];
  return <section className="kpi-grid" aria-label="Performans göstergeleri">
    {entries.map(({ label, value, move, icon, data, point }) => <StatCard key={label} label={label} value={value} icon={icon} featured={emphasizeProfit && label === "Kayıtlı kâr"}
      tone={move === null || Math.abs(move) < .05 ? "neutral" : move < 0 ? "negative" : "positive"}
      hint={hasPrevious && move !== null ? point ? `${move > 0 ? "+" : move < 0 ? "−" : ""}${decimal(Math.abs(move))} puan` : `${move < 0 ? "−" : ""}${percent(Math.abs(move))}` : undefined}
      caption={hasPrevious && move !== null ? "önceki döneme göre" : "Karşılaştırma verisi yok"}
      data={report.products.length > 0 ? data.slice(-12) : undefined} />)}
  </section>;
}

const packIcons: Record<string, LucideIcon> = { shoe: Footprints, sound: Headphones, bag: Backpack, tote: ShoppingBag, bottle: CupSoda, lamp: LampDesk, watch: Watch, generic: Package };

export function ProductCell({ product }: { product: Product }) {
  const Icon = packIcons[product.style] ?? Package;
  return <div className="table-identity"><span className={`product-icon product-${product.style}`}><Icon size={17} strokeWidth={1.6} /></span><span><strong>{product.name}</strong><small>{product.sku}</small></span></div>;
}

export function MarginBadge({ product }: { product: ProductResult }) {
  return product.netSales > 0 ? <span className={`badge ${product.margin < 0 ? "badge-red" : "badge-green"}`}>{percent(product.margin)}</span> : <span className="muted">—</span>;
}

type SortKey = "name" | "gross" | "profit" | "margin" | "orders";

export function ProductsTable({ preview = false }: { preview?: boolean }) {
  const { report, setDetail, source } = useWorkspace();
  const [sort, setSort] = useState<{ key: SortKey; asc: boolean }>({ key: "profit", asc: false });
  const [query, setQuery] = useState("");
  const products = useMemo(() => {
    const needle = query.trim().toLocaleLowerCase("tr-TR");
    return report.products.filter((p) => `${p.name} ${p.sku}`.toLocaleLowerCase("tr-TR").includes(needle)).sort((a, b) =>
      (sort.key === "name" ? a.name.localeCompare(b.name, "tr") : a[sort.key] - b[sort.key]) * (sort.asc ? 1 : -1));
  }, [report, query, sort]);
  function head(key: SortKey, label: string) {
    const active = sort.key === key;
    const Icon = active ? sort.asc ? ArrowUp : ArrowDown : ArrowDownUp;
    return <th scope="col" aria-sort={active ? sort.asc ? "ascending" : "descending" : "none"} className={key === "name" ? "table-left" : "table-right"}>
      <button type="button" className={`table-sort ${active ? "table-sort-active" : ""}`} onClick={() => setSort({ key, asc: active ? !sort.asc : key === "name" })}>{label}<Icon size={12} /></button>
    </th>;
  }
  return <section className={`panel table-panel ${preview ? "products-preview" : ""}`}>
    <SectionTitle title="Ürün performansı" caption={preview ? "Kâra en çok katkı sağlayan ürünler" : "Ürün bazında satış, kâr ve maliyet dökümü"}>
      {preview ? <Link href="/karlilik#urunler" prefetch={false} className="button button-neutral button-compact table-all">Tüm ürünler<ChevronRight size={14} /></Link> : <label className="search-field"><Search size={16} /><input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Ürün veya SKU ara" aria-label="Ürün veya SKU ara" /></label>}
    </SectionTitle>
    {!products.length ? <EmptyState title="Ürün bulunamadı" text={query ? "Aramanızı değiştirip yeniden deneyin." : "Bu tarih ve kanal seçimi için satış kaydı yok."} icon={Package} /> : <div className={`table-scroll${preview ? "" : " pin-first"}`} role="region" aria-label="Ürün performansı tablosu" tabIndex={0}>
      <table><thead><tr>{head("name", "Ürün")}{head("gross", "Brüt satış")}{head("profit", "Kayıtlı kâr")}{head("margin", "Kâr marjı")}{!preview && head("orders", "Siparişler")}<th scope="col"><span className="sr-only">Ayrıntı</span></th></tr></thead>
        <tbody>{(preview ? products.slice(0, 5) : products).map((p) => <tr key={p.sku}>
          <td><button type="button" className="product-link" onClick={() => setDetail({ type: "product", id: p.sku })}><ProductCell product={p} /></button></td>
          <td className="table-right" title={preciseMoney(p.gross)}>{money(p.gross)}</td><td className={`table-right ${p.profit >= 0 ? "table-profit" : "negative-text"}`} title={preciseMoney(p.profit)}>{money(p.profit)}</td>
          <td className="table-right"><MarginBadge product={p} /></td>{!preview && <td className="table-right">{number(p.orders)}</td>}
          <td className="row-tail"><button type="button" className="icon-button row-arrow" aria-label={`${p.name} ayrıntıları`} onClick={() => setDetail({ type: "product", id: p.sku })}><ChevronRight size={16} /></button></td>
        </tr>)}</tbody>
      </table>
    </div>}
    {!preview && source.salesMode === "orders" && products.length > 0 && <div className="card-note">Aynı sipariş genel toplamda bir kez, satın alındığı her ürün için o ürünün satırında bir kez sayılır.</div>}
  </section>;
}

const channelMarks = {
  Trendyol: { symbol: "t", className: "channel-trendyol" },
  Hepsiburada: { symbol: "h", className: "channel-hb" },
  "Web mağazası": { symbol: "w", className: "channel-web" },
};

export function ChannelPanel({ controls = true }: { controls?: boolean }) {
  const { report, channel } = useWorkspace();
  const data = report.channelResults.filter((c) => c.orders || c.gross || c.profit);
  const max = Math.max(1, ...data.map((item) => Math.abs(item.profit)));
  return <section className="panel channel-panel">
    <SectionTitle title="Kanal kârlılığı" caption="Satış kanalına göre kayıtlı kâr">{controls && <ChannelSelect compact />}</SectionTitle>
    {!data.length ? <EmptyState title="Kanal verisi bulunamadı" text="Dönem veya kanal seçimini değiştirin." icon={Wallet} /> : <div className="channel-list">
      {data.map((item) => <div className="channel-item" key={item.name}>
        <div><span className={`channel-mark ${channelMarks[item.name].className}`}>{channelMarks[item.name].symbol}</span><strong>{item.name}</strong><b className={item.profit < 0 ? "negative-text" : ""}>{money(item.profit)}</b></div>
        <div className="channel-bar"><span className={item.profit < 0 ? "channel-bar-negative" : ""} style={{ width: `${Math.abs(item.profit) / max * 100}%` }} /></div>
        <small>{item.netSales > 0 ? `${percent(item.margin)} marj` : "Marj hesaplanamadı"}</small>
      </div>)}
    </div>}
    {channel === "all" && data.length > 1 && <div className="channel-note">Kanal toplamları, seçili tarih aralığındaki kayıtlara dayanır.</div>}
  </section>;
}

export function CostPanel() {
  const { report } = useWorkspace();
  const { totals } = report;
  const max = Math.max(1, totals.gross, ...expenseKeys.map((key) => totals[key]));
  return <section className="panel costs-panel">
    <SectionTitle title="Kayıtlı kâr nasıl oluştu?" caption="Seçili dönemin gider ve kesinti dökümü" />
    <div className="costs">
      <div className="cost-row cost-gross"><span>Brüt satış</span><div className="cost-bar"><i style={{ width: `${totals.gross / max * 100}%` }} /></div><strong title={preciseMoney(totals.gross)}>{money(totals.gross)}</strong></div>
      {expenseKeys.map((key) => <div key={key} className="cost-row"><span>{expenseLabels[key]}</span><div className="cost-bar"><i style={{ width: `${totals[key] / max * 100}%` }} /></div><strong title={preciseMoney(-totals[key])}>{money(-totals[key] || 0)}</strong></div>)}
      <div className="cost-total"><span>Kayıtlı kâr</span><strong className={totals.profit < 0 ? "negative-text" : ""}>{preciseMoney(totals.profit)}</strong></div>
    </div>
    <div className="card-note">Marj, kayıtlı kârın iade sonrası net satışa oranıdır. Bu rapor yalnızca kaydedilmiş giderleri içerir.</div>
  </section>;
}

export function ProfitPage() {
  return <>
    {/* The same totals, costs and product drill-downs are used by the overview. */}
    <KpiGrid />
    <SalesReportBasis />
    <div className="board-grid overview-bottom profit-grid"><CostPanel /><ChannelPanel /></div>
    <div id="urunler"><ProductsTable /></div>
    <TextLink href="/simulator">Bir kâr senaryosu deneyin</TextLink>
  </>;
}
