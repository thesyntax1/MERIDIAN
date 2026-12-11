import { decimal, detectAnomalies, expenseLabels, getPeriod, money, type ChannelFilter, type Dataset, type Report, forecastInventory, reconcile } from "./commerce";

export type Action = {
  id: string; type: "margin" | "stock" | "payment"; title: string; subject: string;
  description: string; badge: string; related: { type: "product" | "stock" | "settlement"; id: string }; detail: { label: string; value: string }[]; recommendation: string;
};

export function makeActions(dataset: Dataset, report: Report, channel: ChannelFilter): Action[] {
  const margin = detectAnomalies(report.products).map((p): Action => ({
    id: `margin:${p.sku}:${channel}:${report.period.start}:${report.period.end}`,
    type: "margin", title: "Kâr marjı düşüyor", subject: p.name, badge: `↓ ${decimal(Math.abs(p.marginChange ?? 0))} puan`,
    related: { type: "product", id: p.sku },
    description: `${p.name} ürününde kâr marjı önceki döneme göre ${decimal(Math.abs(p.marginChange ?? 0))} puan düştü. ${p.driver.delta > 0 ? `En çok artan gider payı: ${expenseLabels[p.driver.key].toLocaleLowerCase("tr-TR")}.` : "Gider paylarını ürün dökümünde karşılaştırın."}`,
    detail: [
      { label: "Önceki marj", value: `%${decimal(p.previous.margin)}` },
      { label: "Mevcut marj", value: `%${decimal(p.margin)}` },
      { label: `${expenseLabels[p.driver.key]} payı değişimi`, value: `${p.driver.delta >= 0 ? "+" : ""}${decimal(p.driver.delta)} puan` },
      { label: "Marj farkının parasal karşılığı", value: money(p.impact) },
    ],
    recommendation: p.driver.delta > 0 ? `${expenseLabels[p.driver.key]} giderini sipariş toplamlarıyla karşılaştırın. Bu ilişki, tek başına nedensellik kanıtı değildir.` : "Ürün bazlı gider dökümünü ve iade oranlarını karşılaştırın.",
  }));
  const stock = forecastInventory(dataset).filter((p) => p.status === "risk").map((p): Action => ({
    id: `stock:${p.sku}:${p.asOf}`, type: "stock", title: "Stok tükenme riski", subject: p.name,
    badge: `${decimal(p.coverage ?? 0)} gün`, related: { type: "stock", id: p.sku },
    description: `${p.name} için mevcut stok yaklaşık ${decimal(p.coverage ?? 0)} gün yetiyor; tedarik süresi ${p.lead} gün.`,
    detail: [{ label: "Mevcut stok", value: `${p.onHand} adet` }, { label: "Günlük ortalama talep", value: `${decimal(p.rate ?? 0)} adet` }, { label: "Tedarik süresi", value: `${p.lead} gün` }],
    recommendation: `Sabit talep varsayımı ve 7 günlük tamponla ${p.reorder ?? 0} adetlik sipariş ihtiyacını gözden geçirin.`,
  }));
  const payments = reconcile(dataset, getPeriod(dataset.paymentDate ?? dataset.endDate, report.days), channel).filter((p) => p.status === "difference" && p.difference !== null).map((p): Action => ({
    id: `payment:${p.key}`, type: "payment", title: "Ödeme farkı bulundu", subject: `${p.channel} · ${p.id}`,
    badge: money(p.difference ?? 0), related: { type: "settlement", id: p.key }, description: p.reason,
    detail: [{ label: "Beklenen ödeme", value: money(p.expected ?? 0) }, { label: "Alınan ödeme", value: money(p.received ?? 0) }, { label: "Alınan − beklenen", value: money(p.difference ?? 0) }],
    recommendation: "Ödeme referansı üzerinden kesinti satırlarını ve sipariş kayıtlarını kontrol edin.",
  }));
  return [...margin, ...stock, ...payments];
}
