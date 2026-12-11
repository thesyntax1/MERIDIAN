import { parseCents } from "../csv";
import { periodDays } from "../decision/location";
import type { LedgerRange } from "../ledger/model";

export const bundleRules = "PAKET-TRY-1", goalRules = "TEMPO-TRY-1";
export const maxAssumedCents = 999_999_999;
export const roundRatio = (numerator: number, denominator: number) => Math.floor(numerator / denominator) + Number(numerator % denominator >= denominator / 2);
function money(value: string, label: string, min = 0) {
  const p = value.trim().replace(",", ".");
  const error = `${label}: ${min > 0 ? "0’dan büyük" : "0 veya pozitif"}, en çok 9.999.999,99 ₺ girin; binlik ayıracı kullanmayın.`;
  if (!/^\d{1,7}(\.\d{1,2})?$/.test(p)) throw new Error(error);
  const v = parseCents(p);
  if (v < min || v > maxAssumedCents) throw new Error(error);
  return v;
}
function integer(value: string, label: string, min: number, max: number) {
  const n = Number(value);
  if (!/^\d{1,6}$/.test(value) || n < min || n > max) throw new Error(`${label}: ${min}–${max} arası tam sayı girin.`);
  return n;
}
export const bundleFields = ["priceA", "priceB", "costA", "costB", "qtyA", "qtyB", "price", "fee", "normalOrder", "bundleOrder", "reserve", "budget", "volume", "replaced", "floor"] as const;
export type BundleDraft = Record<(typeof bundleFields)[number], string>;
export const emptyBundle: BundleDraft = { priceA: "", priceB: "", costA: "", costB: "", qtyA: "1", qtyB: "1", price: "", fee: "", normalOrder: "", bundleOrder: "", reserve: "", budget: "", volume: "", replaced: "", floor: "" };
export const exampleBundle: BundleDraft = { priceA: "470,00", priceB: "125,00", costA: "210,00", costB: "44,00", qtyA: "1", qtyB: "1", price: "529,00", fee: "10", normalOrder: "30", bundleOrder: "23", reserve: "0", budget: "500", volume: "24", replaced: "16", floor: "170" };
export function readBundleDraft(draft: BundleDraft) {
  const qtyA = integer(draft.qtyA, "A adedi", 1, 10), qtyB = integer(draft.qtyB, "B adedi", 1, 10);
  const priceA = money(draft.priceA, "A ayrı satış fiyatı"), priceB = money(draft.priceB, "B ayrı satış fiyatı");
  const costA = money(draft.costA, "A birim maliyeti"), costB = money(draft.costB, "B birim maliyeti");
  const standalone = priceA * qtyA + priceB * qtyB;
  if (standalone <= 0) throw new Error("Ayrı ürünlerin aynı sepetteki toplam fiyatı pozitif olmalı.");
  const price = money(draft.price, "Paket fiyatı");
  if (price > standalone) throw new Error("İndirimli paket fiyatı, iki ürünün aynı sepetteki ayrı fiyat toplamını aşamaz.");
  const fee = money(draft.fee, "Komisyon oranı");
  if (fee > 5000) throw new Error("Komisyon oranı %0–%50 arasında olmalı.");
  const volume = integer(draft.volume, "Varsayılan paket sayısı", 1, 100000), replaced = integer(draft.replaced, "İkame paket sayısı", 0, volume);
  return { priceA, priceB, costA, costB, qtyA, qtyB, standalone, price, fee, volume, replaced, normalOrder: money(draft.normalOrder, "Ayrı ürün sepet gideri"),
    bundleOrder: money(draft.bundleOrder, "Paket sepet gideri"), reserve: money(draft.reserve, "Ek iade payı"), budget: money(draft.budget, "Sabit kampanya gideri"), floor: money(draft.floor, "Paket başına istenen katkı") };
}
function lowestPrice(limit: number, completes: (p: number) => boolean) {
  if (!completes(limit)) return null;
  let a = 0, b = limit;
  while (a < b) { const m = a + Math.floor((b - a) / 2); if (completes(m)) b = m; else a = m + 1; }
  return a;
}
export function bundleModel(draft: BundleDraft) {
  const input = readBundleDraft(draft);
  const { standalone, qtyA, qtyB, costA, costB, price, fee, volume, replaced, normalOrder, bundleOrder, reserve, budget, floor } = input;
  const goods = qtyA * costA + qtyB * costB;
  const commission = (p: number) => roundRatio(p * fee, 10_000);
  const expected = (p: number) => p - commission(p) - goods - bundleOrder - reserve;
  const normalContribution = standalone - commission(standalone) - goods - normalOrder;
  const contribution = expected(price), totalContribution = volume * contribution, replacedContribution = replaced * normalContribution;
  const plannedNew = volume - replaced, effect = totalContribution - replacedContribution - budget;
  const sensitivity = { allNew: totalContribution - budget, assumed: effect, allReplaced: totalContribution - volume * normalContribution - budget };
  const discount = standalone - price, cutoff = lowestPrice(standalone, (p) => expected(p) >= 0), floorPrice = lowestPrice(standalone, (p) => expected(p) >= floor);
  const gapWithoutNew = budget + replaced * (normalContribution - contribution);
  const newNeeded = gapWithoutNew <= 0 ? 0 : contribution > 0 ? Math.ceil(gapWithoutNew / contribution) : null;
  return { rules: bundleRules, input, goods, commission: commission(price), normalContribution, contribution, discount,
    discountPercent: discount / standalone * 100, totalContribution, replacedContribution, plannedNew, effect, sensitivity, cutoff, floorPrice,
    maxDiscount: floorPrice === null ? null : standalone - floorPrice, newNeeded };
}
export type BundleModel = ReturnType<typeof bundleModel>;

export type GoalDraft = { net: string; result: string };
export type GoalBasis = { net: number | null; result: number | null; missingCost: number };
export function goalTempo(target: number, actual: number | null, elapsed: number, left: number, allowed: boolean) {
  const scheduled = roundRatio(target * elapsed, elapsed + left);
  const available = allowed ? actual : null;
  const gap = available === null ? null : Math.max(0, target - available);
  return { target, scheduled, actual, gap, delta: available === null ? null : available - scheduled,
    progress: available === null ? null : available / target * 100,
    required: gap === null ? null : gap === 0 ? 0 : left ? Math.ceil(gap / left) : null };
}
export function goalModel(basis: GoalBasis, range: LedgerRange, cut: string, draft: GoalDraft) {
  if (!draft.net.trim() && !draft.result.trim()) throw new Error("En az bir dönem hedefi girin.");
  const elapsed = periodDays({ from: range.from, to: cut }), left = periodDays(range) - elapsed;
  return { rules: goalRules, elapsed, left, missingCost: basis.missingCost,
    net: draft.net.trim() ? goalTempo(money(draft.net, "Net satış hedefi", 1), basis.net, elapsed, left, true) : null,
    result: draft.result.trim() ? goalTempo(money(draft.result, "Kayıtlı sonuç hedefi", 1), basis.result, elapsed, left, basis.missingCost === 0) : null };
}
export type GoalModel = ReturnType<typeof goalModel>;
