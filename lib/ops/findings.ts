import type { Channel } from "../commerce";
import type { LedgerBook } from "../ledger/book";
import { batchEvidence } from "../ledger/evidence";
import { ledgerRules, compareText, eventKey, keyOf, type Sale, type StoredRow } from "../ledger/model";
import { reconcileLedger } from "../ledger/reconcile";
import type { StockPlan } from "../replenishment/model";
import type { Finding, Signal, Source } from "./model";

const channelSlug: Record<Channel, string> = { Trendyol: "ty", Hepsiburada: "hb", "Web mağazası": "web" };
const key = (kind: string, channel: Channel | "stock", ref: string) => `${kind}:${channel === "stock" ? channel : channelSlug[channel]}:${ref}`;
const observedCriticalCents = 10_000;
const byEvidence = ({ event, version }: StoredRow) => `${keyOf(event)}@${version}`;

export function ledgerSignals(book: LedgerBook<StoredRow>, version: number): Signal[] {
  if (!book.rows.length) return [];
  const from = book.rows[0].event.date, to = book.rows[book.rows.length - 1].event.date;
  const cash = reconcileLedger(book, { from, to }, "all");
  const result: Signal[] = [];
  for (const batch of cash.batches.values()) {
    const s = batch.summary;
    const source: Source = { type: "ledgerBatch", version, from: s.firstDate, to, channel: s.channel, batch: s.id };
    const rows = batchEvidence(book, batch, to).map(({ row }) => row);
    const platform = () => rows.filter(({ event }) => event.kind !== "transfer").map(byEvidence).sort(compareText);
    const bank = () => rows.filter(({ event }) => event.kind === "statement" || event.kind === "transfer").map(byEvidence).sort(compareText);
    function add(kind: string, info: Omit<Finding, "key" | "subject" | "domain" | "source">, proof: unknown[]) {
      result.push({ finding: { ...info, key: key(kind, s.channel, s.id), domain: "finance", subject: `${s.id} · ${s.channel}`, source }, material: [ledgerRules, ...proof] });
    }
    if (s.platformDelta !== null && s.platformDelta !== 0) add("statement_gap", {
      title: "Ekstre tutarı beklenenden farklı", detail: "Kayıtlı ekstre ile dağıtılmış beklenen hakediş arasındaki imzalı fark. Eksik kapsam, bu farkı değiştirebilir.",
      action: "Fark bileşenlerini iade, komisyon ve bağlantısız kayıtlar açısından inceleyin.", severity: Math.abs(s.platformDelta) >= observedCriticalCents ? "critical" : "high",
      metric: { unit: "money", value: s.platformDelta },
    }, [s.expected, s.posted, platform()]);
    else if (s.expected === null || s.posted === null || s.unresolvedLines > 0) {
      const expectedMissing = s.expected === null, statementMissing = s.posted === null;
      add("ledger_basis", {
        title: expectedMissing ? "Hakediş dağıtımı eksik" : statementMissing ? "Pazaryeri ekstresi eksik" : "Net tutar eşit, satır dayanağı açık",
        detail: expectedMissing || statementMissing ? "Eksik aşama sıfır sayılmaz; ekstre farkı henüz değerlendirilemez." : "Toplam fark sıfır olsa da kaynak kimliği veya satır tutarları uyuşmuyor.",
        action: expectedMissing ? "Satış, iade ve kesinti dağıtımlarını yükleyin." : statementMissing ? "Bağımsız ekstre satırlarını ekleyin." : "Toplamı denkleştiren sapmaları kaynak satırlarına bağlayın.",
        severity: "review", metric: s.unresolvedLines > 0 ? { unit: "rows", value: s.unresolvedLines } : null,
      }, [s.expected, s.posted, s.unresolvedLines, platform()]);
    }
    if (s.bankDelta !== null && s.bankDelta !== 0) add("bank_gap", {
      title: "Banka ve ekstre tutarı farklı", detail: "Banka neti eksi ekstre. Bu, ekstre farkına eklenerek toplam borç sayılmaz.",
      action: "Bölünmüş tahsilatları, ters hareketleri ve eksik banka satırlarını kontrol edin.", severity: Math.abs(s.bankDelta) >= observedCriticalCents ? "critical" : "high",
      metric: { unit: "money", value: s.bankDelta },
    }, [s.posted, s.bank, bank()]);
    else if (s.posted !== null && s.bank === null) add("bank_evidence", {
      title: "Bağımsız banka kaydı bekleniyor", detail: "Pazaryeri ekstresi bankaya geçtiğini kanıtlamaz. Hesaplanmış banka farkı yok.",
      action: "Referansı doğrulanmış banka hareketini ekleyin.", severity: "review", metric: null,
    }, [s.posted, bank()]);
  }
  const costed = new Set(book.rows.flatMap(({ event }) => event.kind === "charge" && event.category === "cogs" && event.saleId ? [eventKey("sale", event.channel, event.saleId)] : []));
  const missing = new Map<string, { sale: Sale; proofs: string[] }>();
  for (const row of book.rows) {
    const { event } = row;
    if (event.kind !== "sale" || costed.has(keyOf(event))) continue;
    const id = key("cost_missing", event.channel, event.sku);
    let group = missing.get(id);
    if (!group) { group = { sale: event, proofs: [] }; missing.set(id, group); }
    group.proofs.push(byEvidence(row));
    group.sale = event;
  }
  for (const [id, { sale, proofs }] of missing) result.push({
    finding: { key: id, domain: "finance", title: "Ürün maliyeti eksik", subject: `${sale.sku} · ${sale.product}`, severity: "review",
      detail: `${proofs.length} satış kaleminde ürün maliyeti kaydı yok. Kayıtlı sonuç eksiksiz net kâr kabul edilmez.`, action: "Bu SKU’nun satış kalemlerine gerçek maliyet olaylarını bağlayın.",
      metric: { unit: "rows", value: proofs.length }, source: { type: "ledgerSku", version, from, to, channel: sale.channel, sku: sale.sku }, }, material: [ledgerRules, proofs.sort(compareText)],
  });
  return result;
}

export function stockSignals(report: StockPlan, planId: string | null, trackedIncoming = false): Signal[] {
  const result: Signal[] = [];
  for (const p of report.rows) {
    const source: Source = { type: "stockPlan", id: planId, date: report.asOf, sku: p.sku };
    const base = [report.rules, report.asOf, p.onHand, p.lead];
    function add(kind: string, info: Omit<Finding, "key" | "subject" | "domain" | "source">, proof: unknown[]) {
      result.push({ finding: { ...info, key: key(kind, "stock", p.sku), domain: "stock", subject: `${p.sku} · ${p.product}`, source }, material: [...base, ...proof] });
    }
    if ((p.earlyShort ?? 0) > 0) add("early_stock", {
      title: "Tedarik gelmeden stok açığı", detail: `İlk tahmini açık ${p.firstShort}; yeni alımın tahmini gelişi ${p.arrival}. Daha büyük sepet bu erken açığı kapatmaz.`,
      action: "Mevcut açık siparişi öne alın veya alternatif tedarik kontrolü yapın.", severity: "critical", metric: { unit: "units", value: p.earlyShort! },
    }, [p.firstShort, p.arrival, p.earlyShort, p.estimate?.days.filter((d) => d.date < p.arrival).map((d) => [d.date, d.buffered, d.available]), p.orders.filter((o) => o.eta > report.asOf && o.eta < p.arrival)]);
    if ((p.unfilled ?? 0) > 0) add("basket_gap", {
      title: "Alım sepeti ihtiyacı karşılamıyor", detail: p.unitCost > 0 ? "Bütçe, paket ve asgari alım şartlarından sonra kalan adet." : "Birim maliyet sıfır; kayda dayalı bir fiyat belirlenmeden sepete alınmadı.",
      action: "Alım fiyatını, paket/asgari şartını ve bütçe dağılımını gözden geçirin.", severity: "high", metric: { unit: "units", value: p.unfilled! },
    }, [p.afterArrivalNeed, p.funded, p.unfilled, p.unitCost, p.policy.pack, p.policy.minimum]);
    if (!p.estimate) add("stock_coverage", {
      title: p.state === "long_horizon" ? "Tedarik ufku desteklenmiyor" : "Talep geçmişi planı desteklemiyor",
      detail: p.state === "long_horizon" ? `${p.horizon} günlük ufuk pilot kalibrasyon sınırının dışında.` : `${p.missingDays} kayıtsız, ${p.censoredDays} stok nedeniyle gözlenemeyen gün var. Sipariş önerisi hesaplanmadı.`,
      action: "Gün kapsamını, stokta yok işaretlerini ve tedarik süresini doğrulayın.", severity: "review",
      metric: p.missingDays + p.censoredDays > 0 ? { unit: "days", value: p.missingDays + p.censoredDays } : null,
    }, [p.state, p.horizon, p.coveragePattern]);
    if (!trackedIncoming && p.overdue > 0) add("late_incoming", {
      title: "Geciken satın alma satırları", detail: "Kesim gününe kadar gelmesi gereken açık adetler kullanılabilir stok olarak sayılmadı.",
      action: "Tedarikçiyle teslim gününü ve kalan adedi teyit edin.", severity: "high", metric: { unit: "units", value: p.overdue },
    }, [p.orders.filter((o) => o.eta <= report.asOf).map((o) => [o.orderId, o.lineId, o.eta, o.units])]);
    if (p.state === "no_demand" && p.onHand > 0) add("idle_stock", {
      title: "Eldeki stok için kayıtlı talep yok", detail: "Tam gözlenen dönemde satış adedi sıfır. Bu, gelecekte de talep olmayacağı anlamına gelmez.",
      action: "Ürün sayfası, satış kanalları ve yavaş stok aksiyonlarını kontrol edin.", severity: "review", metric: { unit: "units", value: p.onHand },
    }, [report.historyFrom, p.onHand, p.observedDays]);
  }
  return result;
}
