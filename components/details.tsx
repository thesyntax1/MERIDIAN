"use client";

import Link from "next/link";
import { ArrowRight, Check, Fingerprint, Package, ReceiptText, Wallet } from "lucide-react";
import { dateLabel, decimal, expenseKeys, expenseLabels, forecastInventory, number, percent, preciseMoney, reconcile } from "@/lib/commerce";
import type { ImportKind } from "@/lib/imports";
import { useWorkspace } from "./workspace";
import { Dialog, EmptyState } from "./ui";
import { SignalIcon, actionTone, actionTypeLabels } from "./signals";

function DetailList({ items }: { items: { label: string; value: string }[] }) {
  return <dl className="detail-list">{items.map(({ label, value }) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>;
}

function SourceRevision({ kinds }: { kinds: ImportKind[] }) {
  const { snapshot, setDetail } = useWorkspace();
  const sources = snapshot?.history.filter((item) => item.active && kinds.includes(item.kind));
  if (!sources?.length) return null;
  return <div className="detail-note source-revision"><strong><Fingerprint size={15} /> Kaynak sürümleri</strong>
    {sources.map((item) => <p key={item.id}>{item.name} · <code>{item.sha256.slice(0, 12)}…</code></p>)}
    <Link prefetch={false} className="text-link" href="/entegrasyonlar#aktarim-gecmisi" onClick={() => setDetail(null)}>Aktarım geçmişine git <ArrowRight size={14} /></Link>
  </div>;
}

export function DetailPanel() {
  const { detail, setDetail, report, paymentPeriod, actions, toggleReviewed, reviewed, source, channel } = useWorkspace();
  if (!detail) return null;
  const close = () => setDetail(null);
  if (detail.type === "action") {
    const action = actions.find((a) => a.id === detail.id);
    if (!action) return null;
    const isReviewed = reviewed.includes(action.id);
    return <Dialog title={action.title} description={action.subject} onClose={close} variant="drawer">
      <div className="detail-signal"><SignalIcon type={action.type} /><span>{actionTypeLabels[action.type]}</span><span className={`badge badge-${actionTone[action.type]}`}>{action.badge}</span></div>
      <p className="detail-paragraph">{action.description}</p>
      <h3 className="detail-heading">Sinyalin dayanağı</h3><DetailList items={action.detail} />
      <div className="detail-note"><strong>Önerilen adım</strong><p>{action.recommendation}</p></div>
      <div className="detail-actions"><button type="button" className="button button-primary" onClick={() => toggleReviewed(action.id)}>{isReviewed ? "Yeniden aç" : <><Check size={16} /> İncelendi olarak işaretle</>}</button>
        <button type="button" className="button button-neutral" onClick={() => setDetail(action.related)}>{action.type === "margin" ? "Ürün dökümünü aç" : action.type === "stock" ? "Stok ayrıntısını aç" : "Ödeme dökümünü aç"}<ArrowRight size={15} /></button>
      </div>
    </Dialog>;
  }
  if (detail.type === "stock") {
    const p = forecastInventory(source).find((item) => item.sku === detail.id);
    if (!p) return null;
    return <Dialog title={p.name} description={`${p.sku} · Stok ayrıntısı`} variant="drawer" icon={Package} onClose={close}>
      <DetailList items={[{ label: "Eldeki stok", value: `${number(p.onHand)} adet` }, { label: "Günlük ortalama talep", value: p.rate === null ? "Geçmiş yetersiz" : `${decimal(p.rate)} adet` }, { label: "Tükenme tarihi tahmini", value: p.stockout ? dateLabel(p.stockout, true) : p.coverage !== null ? "1 yıldan uzak" : "Hesaplanamadı" }, { label: "Tedarik süresi", value: `${p.lead} gün` }, { label: "Önerilen sipariş", value: p.reorder === null ? "—" : `${number(p.reorder)} adet` }, { label: "Stokta bağlı maliyet", value: preciseMoney(p.tied) }]} />
      <div className="detail-note"><strong>Varsayım</strong><p>Günlük satış hızının değişmediği ve yolda sipariş bulunmadığı varsayılır. Sipariş hesabı 7 günlük tampon içerir.</p></div>
      <SourceRevision kinds={["sales", "inventory"]} />
    </Dialog>;
  }
  if (detail.type === "settlement") {
    const row = reconcile(source, paymentPeriod, channel).find((item) => item.key === detail.id);
    if (!row) return null;
    return <Dialog title={row.id} description={`${row.channel} · ${dateLabel(row.date, true)}`} icon={ReceiptText} variant="drawer" onClose={close}>
      <DetailList items={[{ label: "Beklenen ödeme", value: row.expected === null ? "Eşleşme yok" : preciseMoney(row.expected) }, { label: "Alınan ödeme", value: row.received === null ? "Bekleniyor" : preciseMoney(row.received) }, { label: "Alınan − beklenen", value: row.difference === null ? "—" : preciseMoney(row.difference) }]} />
      <h3 className="detail-heading">Satış kaynakları {row.basis.start && row.basis.end && <small>{dateLabel(row.basis.start)} – {dateLabel(row.basis.end)}</small>}</h3>
      <DetailList items={[{ label: row.matching === "reference" ? "Eşleşen sipariş satırı" : "Toplu satış kaydı", value: number(row.basis.lineCount) }, { label: "Brüt satış", value: preciseMoney(row.basis.gross) }, { label: "İadeler", value: preciseMoney(-row.basis.refunds || 0) }, { label: "Pazaryeri komisyonu", value: preciseMoney(-row.basis.fees || 0) }]} />
      {row.basis.orderIds.length > 0 && <div className="receipt-orders"><strong>Eşleşen sipariş numaraları</strong><div>{row.basis.orderIds.slice(0, 6).map((order) => <code key={order}>{order}</code>)}{row.basis.orderIds.length > 6 && <span>+{row.basis.orderIds.length - 6} sipariş</span>}</div></div>}
      <div className="detail-note"><strong>Kayıt açıklaması</strong><p>{row.basis.invalidDate ? "Aynı referansta ödeme tarihinden sonraki siparişler var. Tarihler doğrulanmadan beklenen ödeme üretilmez." : row.reason}</p></div>
      <SourceRevision kinds={["sales", "payments"]} />
    </Dialog>;
  }
  const p = report.products.find((item) => item.sku === detail.id);
  if (!p) return <Dialog title="Ürün ayrıntısı" variant="drawer" onClose={close}><EmptyState title="Ürün bu raporda yer almıyor" text="Ürünün kayıtlı olduğu tarih aralığını veya kanalı seçin." /></Dialog>;
  return <Dialog title={p.name} description={`${p.sku} · ${channel === "all" ? "Tüm kanallar" : channel}`} icon={Wallet} variant="drawer" onClose={close}>
    <div className="product-detail-figure"><span>Kayıtlı kâr</span><strong className={p.profit < 0 ? "negative-text" : ""}>{preciseMoney(p.profit)}</strong><small>{p.netSales > 0 ? `${percent(p.margin)} kayıtlı kâr marjı` : "Marj için pozitif net satış gerekir"}</small></div>
    <h3 className="detail-heading">Kâr dökümü <small>{dateLabel(report.period.start)} – {dateLabel(report.period.end)}</small></h3>
    <DetailList items={[{ label: "Brüt satış", value: preciseMoney(p.gross) }, ...expenseKeys.map((key) => ({ label: expenseLabels[key], value: preciseMoney(-p[key] || 0) })), { label: "İade sonrası net satış", value: preciseMoney(p.netSales) }]} />
    {p.marginChange !== null && <div className="detail-note"><strong>Önceki eşit dönemle karşılaştırma</strong><p>Kayıtlı kâr marjı {percent(p.previous.margin)} → {percent(p.margin)} ({p.marginChange >= 0 ? "+" : ""}{decimal(p.marginChange)} puan).</p></div>}
    <SourceRevision kinds={["sales"]} />
  </Dialog>;
}
