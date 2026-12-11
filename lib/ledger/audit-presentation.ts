import type { AuditItem } from "./audit";

const missingStage = { allocation: "Hakediş dağıtımı yok", statement: "Ekstre kaydı yok", bank: "Banka kaydı yok" };
export function auditFindingTitle(item: AuditItem) {
  switch (item.kind) {
    case "sku_loss": return item.periodSales ? "SKU sonucu negatif" : "Geç hareket sonucu negatif";
    case "statement_below": return "Ekstre beklenenin altında";
    case "bank_below": return "Banka ekstrenin altında";
    case "cost_missing": return "Ürün maliyeti eksik";
    case "line_review": return "Satırlar ayrıca incelenmeli";
    case "stage_missing": return item.missing ? missingStage[item.missing] : "Kaynak kaydı eksik";
  }
}
export function auditNextCheck(item: AuditItem) {
  switch (item.kind) {
    case "sku_loss": return item.periodSales ? "Ürün maliyeti, iade ve kesintileri aynı dönemden kontrol edin." : "Bu dönemde yeni satış yok. Bağlı eski satışın iade ve gider kayıtlarına bakın; birim zarar olarak okumayın.";
    case "statement_below": return "İade, komisyon, kargo ve bağlantısız ekstre satırlarını dağıtımla karşılaştırın.";
    case "bank_below": return "Bölünmüş tahsilat, zamanlama, ters hareket ve eksik banka satırını kontrol edin.";
    case "cost_missing": return "Eksik satış kalemlerine kaynaklı maliyet kaydı ekleyin; bu SKU zarar sırasına girmez.";
    case "line_review": return "Birbirini götüren veya kaynağı belirsiz satırları tek tek inceleyin.";
    case "stage_missing": return "Karşılaştırmayı tamamlamak için eksik kaynak kaydını ekleyin. Eksik tutar sıfır değildir.";
  }
}
