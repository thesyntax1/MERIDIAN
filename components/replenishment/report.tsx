"use client";

import { useMemo, useState } from "react";
import { ChartNoAxesCombined, CircleAlert, Package, Truck, Wallet } from "lucide-react";
import { dateLabel, decimal, number } from "@/lib/commerce";
import { paginate } from "@/lib/ledger/view";
import { historyDays, type PlanRow, type PlanState, type StockPlan } from "@/lib/replenishment/model";
import { StatCard } from "../stat-card";
import { amount, Pages } from "../ledger/common";
import { Dialog, EmptyState, SectionTitle } from "../ui";

const states: Record<PlanState, [string, string]> = {
  early_risk: ["Gelişten önce açık", "red"], reorder: ["Alım önerisi", "amber"], covered: ["Hedef karşılanıyor", "green"], excess: ["Yüksek stok", "blue"],
  no_demand: ["Gözlenen talep yok", "neutral"], incomplete: ["Veri eksik", "amber"], long_horizon: ["Ufuk desteklenmiyor", "neutral"],
};
const units = (value: number | null) => value === null ? "—" : number(value);
function Badge({ state }: { state: PlanState }) { const [label, tone] = states[state]; return <span className={`badge badge-${tone}`}>{label}</span>; }

function Trajectory({ row }: { row: PlanRow }) {
  const days = row.estimate?.days ?? [];
  if (!days.length) return null;
  const max = Math.max(1, ...days.flatMap((d) => [d.available, d.buffered]));
  const x = (i: number) => 33 + i * 336 / Math.max(1, days.length - 1);
  const y = (n: number) => 129 - n / max * 106;
  const values = (field: "available" | "buffered" | "expected") => days.map((d, i) => `${x(i)},${y(d[field])}`).join(" ");
  const on = days.findIndex((d) => d.date === row.arrival);
  return <div className="stock-trajectory">
    <div className="stock-legend"><span><i /> Tamponlu talep</span><span><i /> Eldeki + teyitli geliş</span><span><i /> Baz talep</span></div>
    <svg viewBox="0 0 390 152" role="img" aria-label="Kümülatif talep ve teyitli stok geliş çizgileri">
      <line x1="33" y1="129" x2="369" y2="129" className="stock-axis" /><line x1="33" y1="23" x2="369" y2="23" className="stock-axis" />
      <text x="28" y="26" textAnchor="end">{max}</text><text x="28" y="132" textAnchor="end">0</text>
      {on >= 0 && <line x1={x(on)} y1="23" x2={x(on)} y2="129" className="stock-arrival" />}
      <polyline points={values("expected")} className="stock-line expected" /><polyline points={values("available")} className="stock-line available" /><polyline points={values("buffered")} className="stock-line buffered" />
      <text x="33" y="146">{dateLabel(days[0].date)}</text><text x="369" y="146" textAnchor="end">{dateLabel(days[days.length - 1].date)}</text>
    </svg><small>Dikey çizgi olası yeni alımın geliş günü. Sepet, teyitli stoka eklenmedi.</small>
  </div>;
}

function StockDetail({ row, asOf, onClose }: { row: PlanRow; asOf: string; onClose: () => void }) {
  const e = row.estimate;
  return <Dialog title={row.product} description={`${row.sku} · Stok kesimi ${dateLabel(asOf, true)}`} icon={Package} variant="drawer" onClose={onClose}>
    <div className="stock-detail">
      <Badge state={row.state} />
      <dl className="detail-list">
        <div><dt>Eldeki / tedarik süresi</dt><dd>{number(row.onHand)} adet / {row.lead} gün</dd></div>
        <div><dt>Yeni alımın varsayılan gelişi</dt><dd>{dateLabel(row.arrival, true)}</dd></div>
        <div><dt>Ufuk içi / dışında teyitli geliş</dt><dd>{number(row.incomingWithin)} / {number(row.incomingLater)} adet</dd></div>
        <div><dt>Geciktiği için hariç</dt><dd>{number(row.overdue)} adet</dd></div>
        <div><dt>Gözlenen / kayıtsız / kısıtlı gün</dt><dd>{row.observedDays} / {row.missingDays} / {row.censoredDays}</dd></div>
        <div><dt>İlk tahmini açık</dt><dd>{row.firstShort ? dateLabel(row.firstShort, true) : "—"}</dd></div>
        <div><dt>Gelişten önceki tahmini açık</dt><dd>{units(row.earlyShort)}</dd></div>
        <div><dt>Gelişten sonra ihtiyaç (paketsiz)</dt><dd>{units(row.afterArrivalNeed)}</dd></div>
        <div><dt>Paket / asgari alım</dt><dd>{row.policy.pack} / {row.policy.minimum}</dd></div>
        <div><dt>Öneri / sepete girebilen</dt><dd>{units(row.suggested)} / {units(row.funded)}</dd></div>
        <div><dt>Sepetten sonra kalan ihtiyaç</dt><dd>{units(row.unfilled)}</dd></div>
      </dl>
      {e ? <>
        <div className="detail-note"><strong>{e.model === "weekday" ? "Haftanın günü modeli" : "28 günlük hareketli ortalama"}</strong><br />14 günlük seçim testinde MAE {decimal(e.tuneMae)} adet/gün; ortalama modeli {decimal(e.baselineMae)}. {e.validationWindows} yuvarlanan pencerede {row.horizon} günlük hata {decimal(e.horizonMae)} adet. {e.intermittent && "Seyrek talep; bu SKU’nun belirsizliği yüksek."}</div>
        <Trajectory row={row} />
      </> : <div className="detail-note">{row.state === "long_horizon" ? "Bu tedarik ve gözden geçirme ufku test edilen en uzun ufku aşıyor." : `Kesime kadar ${historyDays} tam gözlenmiş gün olmadan satın alma önerisi verilmez.`}</div>}
      {row.coverageGaps.length > 0 && <div><h3>Kapsam boşlukları <small>(ilk {row.coverageGaps.length})</small></h3><ul className="studio-simple-list">{row.coverageGaps.map((gap) => <li key={gap.date}>{dateLabel(gap.date, true)}<span>{gap.kind === "missing" ? "Satır yok" : "Talep stokla kısıtlı"}</span></li>)}</ul></div>}
      {row.orders.length > 0 && <div><h3>Açık satın alma <small>({row.orders.length} satır)</small></h3><ul className="studio-simple-list">{row.orders.slice(0, 20).map((o) => <li key={`${o.orderId}:${o.lineId}`}><span><strong>{o.orderId} / {o.lineId}</strong><small>{dateLabel(o.eta, true)}{o.eta <= asOf ? " · Gecikti" : ""}</small></span><span>{number(o.units)} adet</span></li>)}</ul></div>}
    </div>
  </Dialog>;
}

export function PlanReport({ report, focus, heading = "Alım sepeti ve SKU planı", tools }: { report: StockPlan; focus?: string; heading?: string; tools?: React.ReactNode }) {
  const [selected, setSelected] = useState<string | null>(focus ?? null);
  const [q, setQ] = useState(""), [attention, setAttention] = useState(false), [page, setPage] = useState(1);
  const list = useMemo(() => report.rows.filter((r) => (!attention || r.overdue > 0 || !r.estimate || !!r.earlyShort || !!r.unfilled) && `${r.sku} ${r.product}`.toLocaleLowerCase("tr").includes(q.toLocaleLowerCase("tr").trim())), [report.rows, q, attention]);
  const paged = paginate(list, page, 15);
  const row = selected ? report.rows.find((p) => p.sku === selected) : undefined;
  const { totals: t } = report;
  return <>
    <div className="kpi-grid studio-stats">
      <StatCard featured label="Sepet tutarı" value={amount(t.spend)} icon={Wallet} caption={`${amount(t.remaining)} harcanmayan bütçe`} />
      <StatCard label="Gelişten önce riskli" value={`${t.earlyRisk} SKU`} icon={CircleAlert} caption="Sepet erken açığı kapatmaz" />
      <StatCard label="Öneri üretilemedi" value={`${t.unforecastable} SKU`} icon={ChartNoAxesCombined} caption="Kapsam veya tedarik ufku" />
      <StatCard label="Gecikmiş tedarik" value={`${t.overdueSkus} SKU`} icon={Truck} caption="Geciken adetler stoka eklenmedi" />
    </div>
    <section className="panel studio-table">
      <SectionTitle title={heading} caption={`Kesim ${dateLabel(report.asOf, true)} · ${report.settings.reviewDays} gün gözden geçirme · %${report.settings.percentile} tampon yüzdeliği · ${report.rules}`}>{tools}</SectionTitle>
      <div className="studio-table-tools"><label className="field-label"><span>SKU veya ürün ara</span><input value={q} type="search" onChange={(event) => { setQ(event.target.value); setPage(1); }} placeholder="Örn. SKU-101" /></label><label className="studio-check"><input type="checkbox" checked={attention} onChange={(event) => { setAttention(event.target.checked); setPage(1); }} /> İnceleme gerekenler</label></div>
      {!paged.count ? <EmptyState title="Bu filtrede SKU yok" text="Aramayı veya inceleme filtresini değiştirin." icon={Package} /> : <>
        <div className="table-scroll pin-first" role="region" tabIndex={0} aria-label="Stok planı ürün tablosu"><table><thead><tr><th>Ürün</th><th>Durum</th><th className="table-right">Öneri</th><th className="table-right">Sepet</th><th className="table-right">Sepet TRY</th><th className="table-right">Kalan ihtiyaç</th></tr></thead><tbody>
          {paged.items.map((item) => <tr key={item.sku}><td><button type="button" className="product-link slim-identity" aria-label={`${item.sku} plan dayanağı`} onClick={() => setSelected(item.sku)}><strong>{item.product}</strong><small>{item.sku}</small></button></td><td><Badge state={item.state} /></td><td className="table-right">{units(item.suggested)}</td><td className="table-right">{units(item.funded)}</td><td className="table-right">{item.funded === null ? "—" : amount(item.spend)}</td><td className="table-right">{units(item.unfilled)}</td></tr>)}
        </tbody></table></div><Pages label="Stok planı" result={paged} onPage={setPage} />
      </>}
      <div className="ledger-table-note">Öneri paket ve asgari alıma yuvarlanır; sepet bütçeyi aşmaz. Geçmiş tahmin hatasından gelen tampon bir hizmet seviyesi garantisi değildir. Sepet otomatik sipariş vermez.</div>
    </section>
    {row && <StockDetail row={row} asOf={report.asOf} onClose={() => setSelected(null)} />}
  </>;
}
