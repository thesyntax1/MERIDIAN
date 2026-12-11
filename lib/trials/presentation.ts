import type { Measurement, TrialEvent, TrialFilter, TrialState } from "./model";
export const trialLabels: Record<TrialFilter, string> = { all: "Tümü", due: "Vadesi geldi", soon: "7 gün içinde", draft: "Taslak", tracking: "Takipte", measured: "Ölçüm kaydedildi", cancelled: "İptal" };
export const trialTones: Record<TrialState, string> = { draft: "neutral", tracking: "blue", measured: "green", cancelled: "neutral" };
export const trialActionLabel: Record<TrialEvent["action"], string> = { create: "Taslak oluşturuldu", start: "Takibe alındı", note: "Not eklendi", measure: "Ölçüm sabitlendi", cancel: "Takip iptal edildi" };
export const comparisonInfo: Record<Measurement["comparison"], { name: string; note: string }> = {
  observed: { name: "Kayıtlı dönem kıyası", note: "Eşit işlem dönemlerinin farkı. Kararın bu değişimi yarattığını göstermez." },
  basis_changed: { name: "Taban dayanağı değişti", note: "Tabanın hareketleri, maliyet dayanağı veya hesap kuralı değişti. Orijinal taban korunur; kâr farkı hesaplanmaz." },
  missing_cost: { name: "Ürün maliyeti eksik", note: "Parçalı kayıtlı sonuç görünür fakat iki dönemin kâr farkı hesaplanmaz." },
  no_movement: { name: "Takipte SKU hareketi yok", note: "Kayıt yoksa sonuç sıfır veya zararsız kabul edilmez." },
};
