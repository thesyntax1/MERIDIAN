"use client";

import { useState } from "react";
import { Calculator, ChevronDown, CircleAlert, Gauge, RotateCcw } from "lucide-react";
import { decimal, money, number, percent, simulate, type Assumptions } from "@/lib/commerce";
import { EmptyState, PageHeading, SectionTitle, TextLink } from "./ui";
import { useWorkspace } from "./workspace";

const base: Assumptions = { priceChange: 0, elasticity: -1, advertisingChange: 0, addedStock: 0, applyStockLimit: false };

function Slider({ label, value, display, min, max, step, onChange, note }: { label: string; value: number; display: string; min: number; max: number; step: number; onChange: (n: number) => void; note?: string }) {
  return <label className="slider"><span className="slider-label">{label}<output>{display}</output></span><input type="range" aria-label={label} aria-valuetext={display} value={value} min={min} max={max} step={step} onChange={(e) => onChange(Number(e.target.value))} /><span className="slider-note">{note}</span></label>;
}
const signedMoney = (value: number) => `${value > 0 ? "+" : ""}${money(value)}`;

export function SimulatorPage() {
  const { report } = useWorkspace();
  const [choice, setChoice] = useState("");
  const [input, setInput] = useState(base);
  const candidates = report.products.filter((p) => p.units > 0);
  const product = candidates.find((p) => p.sku === choice) ?? candidates[0];
  const result = product ? simulate(product, input) : undefined;
  const update = <K extends keyof Assumptions>(key: K, value: Assumptions[K]) => setInput((prev) => ({ ...prev, [key]: value }));
  return <div className="page-flow">
    <PageHeading eyebrow="BUSINESS SIMULATOR" title="Senaryo simülatörü" subtitle="Fiyat, reklam ve stok kararlarını uygulamadan önce karşılaştırın." period channel><TextLink href="/urun-kararlari">Defter dayanaklı Fiyat Stüdyosu</TextLink></PageHeading>
    {!product || !result ? <section className="panel"><EmptyState title="Senaryo için satış verisi yok" text="Satılan adet bilgisi olan bir tarih ve kanal seçin." icon={Calculator} /></section> : <div className="scenario-grid">
      <section className="panel scenario-controls">
        <SectionTitle title="Senaryo varsayımları" caption="Seçili dönemin gerçekleşen değerleri başlangıç noktasıdır."><button type="button" className="button button-neutral button-compact" onClick={() => setInput(base)}><RotateCcw size={14} /> Sıfırla</button></SectionTitle>
        <div className="scenario-body">
          <label className="field-label"><span>Ürün</span><span className="select-wrap"><select value={product.sku} onChange={(event) => { setChoice(event.target.value); setInput(base); }}>{candidates.map((p) => <option key={p.sku} value={p.sku}>{p.name} · {p.sku}</option>)}</select><ChevronDown size={15} /></span></label>
          <Slider label="Satış fiyatı değişimi" value={input.priceChange} min={-30} max={40} step={1} display={`${input.priceChange > 0 ? "+" : ""}${input.priceChange}%`} onChange={(value) => update("priceChange", value)} note="−%30 ile +%40 arası" />
          <Slider label="Fiyat esnekliği" value={input.elasticity} min={-3} max={0} step={.1} display={decimal(input.elasticity)} onChange={(value) => update("elasticity", value)} note="−1 seçilirse %10 fiyat artışı, talebi yaklaşık %10 düşürür." />
          <Slider label="Reklam bütçesi farkı" value={input.advertisingChange / 100} min={-10000} max={40000} step={500} display={signedMoney(input.advertisingChange)} onChange={(value) => update("advertisingChange", value * 100)} note="Doğrudan gider olarak işlenir; otomatik satış artışı varsayılmaz." />
          {product.onHand !== undefined && <>
            <Slider label="Ek stok siparişi" value={input.addedStock} min={0} max={1000} step={1} display={`${number(input.addedStock)} adet`} onChange={(value) => update("addedStock", value)} note={`Mevcut stok: ${number(product.onHand)} adet. Ek alımın nakit etkisi ayrı gösterilir.`} />
            <label className="switch-label"><input type="checkbox" checked={input.applyStockLimit} onChange={(event) => update("applyStockLimit", event.target.checked)} /><span>Satışı eldeki ve ek stokla sınırla</span></label>
          </>}
        </div>
      </section>
      <section className="panel scenario-result">
        <div className="scenario-figure"><div className="intel-eyebrow"><Gauge size={16} /> SENARYO SONUCU</div><p>Varsayımlarla hesaplanan kâr</p><strong>{money(result.profit)}</strong><span className={`scenario-delta ${result.profit < product.profit ? "scenario-delta-negative" : ""}`}>{signedMoney(result.profit - product.profit)} <small>başlangıca göre</small></span></div>
        <div className="scenario-comparison"><table><thead><tr><th>Gösterge</th><th className="table-right">Başlangıç</th><th className="table-right">Senaryo</th></tr></thead><tbody>
          <tr><td>Brüt satış</td><td className="table-right">{money(product.gross)}</td><td className="table-right">{money(result.gross)}</td></tr>
          <tr><td>Kâr marjı</td><td className="table-right">{product.netSales > 0 ? percent(product.margin) : "—"}</td><td className="table-right">{result.gross > 0 && product.netSales > 0 ? percent(result.margin) : "—"}</td></tr>
          <tr><td>Satılan adet</td><td className="table-right">{number(product.units)}</td><td className="table-right">{number(result.sold)}</td></tr>
          {product.onHand !== undefined && <tr><td>Ek stok nakit çıkışı</td><td className="table-right">{money(0)}</td><td className="table-right">{money(result.cash)}</td></tr>}
        </tbody></table></div>
        <div className="card-note scenario-note"><CircleAlert size={16} /><span>Bu sonuç bir senaryodur, gerçekleşmiş kâr veya talep tahmini değildir. Komisyon, iade ve vergi oransal; ürün maliyeti ve kargo adet başına sabit; diğer giderler dönem boyunca sabit kabul edilir.</span></div>
      </section>
    </div>}
  </div>;
}

