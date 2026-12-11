import { basisSourceHref } from "./basis-location";
import { marketSignal, rateUsable, type Basket, type MarketResult } from "./calculate";
import { checks, type Check, type ExpansionPlan, type LaunchAction } from "./model";
import { displayDay, planInteger, planMoney, planRate, proofLabels, rateLabels } from "./presentation";

export function launchReview(plan: ExpansionPlan, basket: Basket, basisVerified: boolean) {
  const blocks: { key: "empty" | "scope" | "units" | "budget" | "basis" | "zero"; text: string }[] = [];
  if (!basket.rows.length) blocks.push({ key: "empty", text: "Deneme sepetine en az bir senaryo alın." });
  if (basket.duplicates.length) blocks.push({ key: "scope", text: "Aynı pazarın alternatiflerinden yalnız birini bırakın." });
  if (basket.overUnits) blocks.push({ key: "units", text: "Seçili deneme adedi plan sınırını aşıyor." });
  if (basket.overBudget) blocks.push({ key: "budget", text: "Ayrılacak sermaye plan sınırını aşıyor." });
  if (plan.basis && !basisVerified) blocks.push({ key: "basis", text: "Dosyadaki maliyet dayanağını sabit kesimden doğrulayın." });
  if (!plan.basis && plan.cost === 0) blocks.push({ key: "zero", text: "Sıfır maliyet varsayımını inceleyin; kayıtlı sıfır için defter dayanağı kullanın." });
  const rows = basket.rows.map((row) => launchMarket(plan, row));
  const pending = rows.reduce((sum, row) => sum + row.tasks.length, 0);
  return { blocks, rows, pending, ready: blocks.length === 0 && pending === 0 && !!basket.totals };
}
export type LaunchReview = ReturnType<typeof launchReview>;
export const followupFor = (plan: ExpansionPlan, id: string): LaunchAction | null => plan.followups && Object.prototype.hasOwnProperty.call(plan.followups, id) ? plan.followups[id] : null;
function launchMarket(plan: ExpansionPlan, row: MarketResult) {
  const { market } = row;
  const action = followupFor(plan, market.id);
  const tasks: { key: "rate" | "economy" | "followup" | Check; text: string }[] = [];
  if (!rateUsable(row)) tasks.push({ key: "rate", text: `${rateLabels[row.rate]}: plan gününde kullanılabilir satış kuru girin.` });
  else if (marketSignal(row) !== "positive") tasks.push({ key: "economy", text: "Baz ve stres katkısının ikisi de pozitif olmalı. Fiyatı, giderleri veya deneme adedini gözden geçirin." });
  for (const key of checks) {
    const proof = market.proofs[key];
    if (!proof || proof.on > plan.on) tasks.push({ key, text: `${proofLabels[key]}: ${proof ? "referans tarihi plan gününden sonra." : "tarihli dayanak bekleniyor."}` });
  }
  if (!action || action.due < plan.on) tasks.push({ key: "followup", text: action ? "Takip günü plan gününden önce. Yeni bir gün belirleyin." : "Bir sorumlu ve takip günü belirleyin." });
  return { row, action, tasks };
}

export function launchText(plan: ExpansionPlan, basket: Basket, review: LaunchReview, basisVerified: boolean) {
  const money = (value: number | null) => planMoney(value, plan.base);
  const basis = plan.basis;
  const synthetic = plan.source === "sample" || (basis && !plan.owner);
  const lines = ["MERIDIAN · Lansman hazırlığı / İnceleme taslağı", review.ready ? "İncelemeye devredilebilir · Lansman onayı değil" : "Beklemede · Açık kontroller var", "",
    `${plan.title} · ${plan.sku} · Plan günü ${plan.on} · Rapor parası ${plan.base}`,
    synthetic ? "Sentetik girdi içerir; gerçek ticari karar için kullanılmaz." : plan.owner ? "Özel çalışma alanı · Yalnız yetkili kişilerle paylaşın." : "Yerel varsayım planı.",
    `Plan birim maliyeti: ${money(plan.cost)} · ${basis ? basisVerified ? "Sabit kesimden okundu" : "Dosya referansı, doğrulanmadı" : "Varsayım"}`];
  if (basis) {
    const { scope } = basis.pin;
    lines.push(`${scope.channel} · Defter v${scope.version} · ${scope.from} – ${scope.to} · ${planInteger(basis.units)} adet / ${planMoney(basis.totalTry, "TRY")}`,
      `Kesim: ${basisSourceHref(basis.pin, plan.owner ? { workspace: plan.owner } : { demo: true })}`);
    if (basis.rate) lines.push(`Maliyet kuru (elle girilen): 1 TRY = ${planRate(basis.rate.micros)} ${plan.base} · ${basis.rate.on} · ${basis.rate.ref}`);
  }
  lines.push("", "SEÇİLİ DENEME · TAHMİN", `${planInteger(basket.units)} / ${planInteger(plan.capacity)} adet · ${basket.rows.length} senaryo`,
    basket.rows.length && basket.totals ? `Ayrılacak sermaye: ${money(basket.totals.reserve)} / ${money(plan.budget)} · Baz: ${money(basket.totals.normal)} · Stres: ${money(basket.totals.stress)}` : `Birleşik tutar yok · Limit: ${money(plan.budget)}`);
  for (const block of review.blocks) lines.push(`- ${block.text}`);
  for (const { row, action, tasks } of review.rows) {
    lines.push("", `${row.market.name} · ${row.market.region} · ${row.market.currency} · ${planInteger(row.market.units)} adet`,
      rateUsable(row) ? `Tahmini baz ${money(row.normal?.total ?? null)} · stres ${money(row.stress?.total ?? null)} · sermaye ${money(row.reserve)}` : `Kullanılabilir hesap yok · ${rateLabels[row.rate]}`,
      action ? `Sorumlu: ${action.lead} · Takip: ${displayDay(action.due)}` : "Sorumlu ve takip günü bekleniyor.");
    for (const t of tasks) lines.push(`- ${t.text}`);
    for (const key of checks) {
      const proof = row.market.proofs[key];
      if (proof && proof.on <= plan.on) lines.push(`  ${proofLabels[key]}: ${proof.ref} · ${proof.on} (girilen referans)`);
    }
  }
  lines.push("", "Bu kopya otomatik güncellenmez. Fiyat, kur, kanal ve sevkiyat koşullarını uygulamadan önce yeniden kontrol edin.",
    "Notlar doğrulanmış hukuki uygunluk, tahsilat, stok rezervasyonu veya satış emri değildir.", "");
  return lines.join("\n");
}
