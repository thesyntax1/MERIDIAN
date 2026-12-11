import { priceRules, samplePriceInput } from "../decision/price";
import { openBook } from "../ledger/book";
import { readLedgerPackage } from "../ledger/input";
import { ledgerRules } from "../ledger/model";
import { sampleFiles } from "../ledger/sample";
import { trialList, trialListOptions } from "./list";
import { observedSku, trialReview } from "./measure";
import { freezeModel, trialId, trialRules, trialWindow, TrialError, trialInputError, type TrialBasis, type TrialDetail, type TrialEntry, type TrialEvent, type TrialRecord } from "./model";

export const demoTrialDay = "2026-11-18";
const book = openBook(readLedgerPackage(sampleFiles).rows.map((r) => ({ ...r, version: 1 })));
function make(id: string, sku: string, title: string, hypothesis: string, from: string, to: string, start: string, state: "draft" | "tracking" | "measured") {
  const basis: TrialBasis = { channel: "Trendyol", sku, from, to, version: 1 };
  const actual = observedSku(book, basis, basis)!;
  const createdAt = `${to}T09:15:00.000Z`;
  const record: TrialRecord = { id, title, product: actual.product, hypothesis, basis, createdAt, window: trialWindow(basis, start), rules: trialRules, ledgerRules, model: freezeModel(samplePriceInput),
    plan: { rules: priceRules, input: samplePriceInput, choice: "b" }, baseline: actual.stats, basisDigest: "sample-fixture" };
  const events: TrialEvent[] = [{ revision: 1, action: "create", status: "draft", note: hypothesis, at: createdAt, measurement: null }];
  if (state !== "draft") events.unshift({ revision: 2, action: "start", status: "tracking", note: "Örnek takip başlatıldı; mağazaya işlem gönderilmedi.", at: `${start}T08:00:00.000Z`, measurement: null });
  const review = trialReview(record, book, 1, demoTrialDay, () => false);
  if (state === "measured") {
    if (review.state !== "ready") throw new Error("Malformed demo trial");
    events.unshift({ revision: 3, action: "measure", status: state, at: `${demoTrialDay}T08:00:00.000Z`, note: "Sentetik örnek: takipte yeni satış yok; eski satıştan net iade kaydedildi.", measurement: review.preview });
  }
  const { basisDigest: _omit, ...view } = record;
  return { record: view, events, revision: events[0].revision, status: state, review: state === "tracking" ? review : null, asOf: demoTrialDay } satisfies TrialDetail;
}
const demos = [
  make("377b7fcc-a440-4733-8da6-65db3b31964b", "SKU-T01", "Termos fiyat planı · sonuç", "Plan B’nin seçilen hacimdeki katkısını ayrı takip et; yeni fiyatın gerçek satış ve iade kayıtlarında nasıl göründüğünü kontrol et.", "2026-11-06", "2026-11-11", "2026-11-12", "measured"),
  make("b040a1e6-ecf1-49d6-a75b-e20d66cc611d", "SKU-T04", "Kanvas çanta · maliyet kontrolü", "İlk dönemde eksik ürün maliyetini doğrula. Kaynak eksikse fiyat değişiminin sonucu hakkında hüküm verme.", "2026-11-06", "2026-11-11", "2026-11-12", "tracking"),
  make("4ec4e541-40b6-49b7-aac3-a4b615f2338d", "SKU-T03", "Atölye lambası · fiyat takibi", "Yeni liste fiyatının birim katkı ve satış adetleriyle birlikte nasıl ilerlediğini gözle.", "2026-11-08", "2026-11-13", "2026-11-14", "tracking"),
  make("a19ce9da-e342-42fc-b46e-b17973fd2451", "SKU-T05", "Kahve filtresi · yeni plan", "Kargo ve komisyon sonrası negatif kalan ürün için iki fiyat varsayımından birini değerlendir.", "2026-11-18", "2026-11-18", "2026-11-20", "draft"),
];
const entries: TrialEntry[] = demos.map(({ record: r, status, revision }) => ({ id: r.id, title: r.title, product: r.product, sku: r.basis.sku, channel: r.basis.channel,
  window: r.window, status, revision, createdAt: r.createdAt }));
export function readTrialExample(params: URLSearchParams) {
  const trial = params.get("trial");
  if (trial === null) return trialList(entries, demoTrialDay, trialListOptions(params));
  if (params.size !== 1) trialInputError("Tek bir karar kaydı seçin.");
  const id = trialId(trial), detail = demos.find((d) => d.record.id === id);
  if (!detail) throw new TrialError(404, "Bu örnek karar kaydı bulunamadı.");
  return detail;
}
