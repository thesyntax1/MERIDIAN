import { currencies, expansionRules, type ExpansionPlan, type Currency } from "./model";
import { expenseKeys, evaluateBasket, marketSignal, projectMarket, proposeBasket, type MarketResult, type Threshold } from "./calculate";

const moneyCache = new Map<Currency, Intl.NumberFormat>();
export function planMoney(value: number | null, currency: Currency) {
  if (value === null) return "—";
  let format = moneyCache.get(currency);
  if (!format) {
    format = new Intl.NumberFormat("tr-TR", { style: "currency", currency, currencyDisplay: "code", minimumFractionDigits: currencies[currency], maximumFractionDigits: currencies[currency] });
    moneyCache.set(currency, format);
  }
  return format.format(value / 10 ** currencies[currency]);
}
const decimal = new Intl.NumberFormat("tr-TR", { maximumFractionDigits: 6 });
const fraction = new Intl.NumberFormat("tr-TR", { maximumFractionDigits: 2 });
const integer = new Intl.NumberFormat("tr-TR", { maximumFractionDigits: 0 });
export const planInteger = (value: number) => integer.format(value);
export const planRate = (value: number) => decimal.format(value / 1_000_000);
export const planPercent = (value: number) => `%${fraction.format(value / 100)}`;
export const displayDay = (value: string) => value.split("-").reverse().join(".");
export function targetText(target: Threshold, unit: Currency | "units") {
  const show = (value: number) => unit === "units" ? `${planInteger(value)} adet` : planMoney(value, unit);
  return target.kind === "value" ? show(target.value) : target.kind === "beyond" ? `> ${show(target.limit)}` : "Eşik yok";
}
export const rateLabels = { same: "Dönüşüm yok", current: "Tarihli kur", stale: "Eski kur", future: "İleri tarihli kur", missing: "Kur eksik" } as const;
export const expenseLabels = { product: "Ürün maliyeti", fee: "Kanal komisyonu", ship: "Sevkiyat", duty: "Gümrük ve işlem", acquisition: "Edinim", returns: "Beklenen iade işlemi" } as const;
export const proofLabels = { logistics: "Taşıma teklifi", fees: "Kanal ücretleri", returns: "İade varsayımı", import: "Vergi ve gümrük" } as const;
const marketLabels = { unavailable: "Hesaplanmadı", stale: "Kur güncelle", "base-shortfall": "Bazda artı yok", "stress-shortfall": "Streste artı yok", positive: "Baz ve stres artıda" } as const;
export const marketLabel = (row: MarketResult) => marketLabels[marketSignal(row)];

function csvCell(value: string | number | null) {
  if (value === null) return "";
  if (typeof value === "number") return String(value);
  // User-entered labels/notes are text, never spreadsheet commands.
  const safe = /^[\s\uFEFF]*[=+\-@]/u.test(value) ? `'${value}` : value;
  return `"${safe.replaceAll('"', '""')}"`;
}
export function expansionCsv(plan: ExpansionPlan) {
  const results = plan.markets.map((market) => projectMarket(plan, market));
  const basket = evaluateBasket(plan, results), suggestion = proposeBasket(plan, results);
  const header = ["kural", "veri_turu", "plan", "sku", "kesim_gunu", "rapor_parasi", "pazar_id", "senaryo", "ulke", "satis_yolu", "satis_parasi", "satis_kucuk_birim_basamagi", "rapor_kucuk_birim_basamagi", "fiyat_kucuk_birim", "hacim_adet", "kur_mikro", "kur_gunu", "kur_notu", "kur_durumu", "kur_stres_baz_puan", "iade_stres_baz_puan", "vergi_baz_puan", "komisyon_baz_puan", "iade_baz_puan", "kurulum_rapor_kucuk_birim", "base_net_birim", ...expenseKeys.map((key) => `base_gider_${key}_birim`), "base_birim_katki", "stress_birim_katki", "base_deneme_katki", "stress_deneme_katki", "deneme_sermaye", "sepette", "oneride", "dayanak_sayisi", "sepet_sermaye", "sepet_stres", "plan_sermaye_limiti", "plan_adet_limiti"];
  const rows = results.map(({ market, rate, normal, stress, reserve, reviewed }) => [
    expansionRules, plan.source, plan.title, plan.sku, plan.on, plan.base, market.id, market.name, market.region, market.route, market.currency, currencies[market.currency], currencies[plan.base],
    market.price, market.units, rate === "same" ? 1_000_000 : market.rate?.micros ?? null, market.rate?.on ?? null, market.rate?.ref ?? null, rate,
    plan.rateShockBps, plan.returnShockBps, market.taxBps, market.feeBps, market.returnBps, market.launch,
    normal?.net ?? null, ...expenseKeys.map((key) => normal?.expenses[key] ?? null), normal?.unit ?? null, stress?.unit ?? null,
    normal?.total ?? null, stress?.total ?? null, reserve, plan.selected.includes(market.id) ? 1 : 0, suggestion.ids.includes(market.id) ? 1 : 0,
    reviewed, basket.totals?.reserve ?? null, basket.totals?.stress ?? null, plan.budget, plan.capacity,
  ]);
  const basis = plan.basis, scope = basis?.pin.scope, quote = basis?.rate;
  header.push("plan_birim_maliyet", "maliyet_girdi_turu", "kaynak_kanal", "kaynak_surumu", "kaynak_baslangic", "kaynak_kesim", "kaynak_adet", "kaynak_toplam_kurus", "maliyet_kuru_mikro", "maliyet_kuru_gunu", "maliyet_kuru_notu");
  const cost = [plan.cost, basis ? plan.owner ? "ozel_defter_referansi" : "sentetik_defter_referansi" : "varsayim",
    scope?.channel ?? null, scope?.version ?? null, scope?.from ?? null, scope?.to ?? null, basis?.units ?? null, basis?.totalTry ?? null,
    quote?.micros ?? null, quote?.on ?? null, quote?.ref ?? null];
  return `\uFEFF${[header, ...rows.map((row) => [...row, ...cost])].map((row) => row.map(csvCell).join(";")).join("\r\n")}\r\n`;
}
