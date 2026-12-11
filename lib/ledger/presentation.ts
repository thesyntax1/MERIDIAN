import type { LedgerKind } from "./model";
import type { BatchStatus, LineIssue } from "./reconcile";

export const statusInfo: Record<BatchStatus, { title: string; tone: string; note: string }> = {
  platform_gap: { title: "Ekstre farkı", tone: "red", note: "Pazaryerinin kaydettiği tutar, dağıtılan beklenen tutardan farklı." },
  bank_gap: { title: "Banka farkı", tone: "red", note: "Yüklenen banka hareketleri ile ekstre tutarı farklı. Bölünmüş veya eksik banka kayıtlarını kontrol edin." },
  line_review: { title: "Satır incelemesi gerekli", tone: "amber", note: "Ekstre toplamı eşit, ancak kaynak eşleşmeleri veya satır tutarları açık." },
  missing_plan: { title: "Dağıtım eksik", tone: "neutral", note: "Bu hakediş için kaynaklara dayalı beklenen tutar bilinmiyor." },
  missing_statement: { title: "Ekstre bekleniyor", tone: "amber", note: "Bu hakedişe ait ekstre satırı yüklenmedi." },
  missing_bank: { title: "Banka kaydı yok", tone: "amber", note: "Ekstre banka tahsilatı değildir; banka hareketi yüklenmedi." },
  amounts_equal: { title: "Kayıtlı tutarlar eşit", tone: "green", note: "Yüklenen üç kaynak bu kesimde tutarlı; bu, dosyaların eksiksiz olduğunun kanıtı değildir." },
};
export const issueLabels: Record<LineIssue, string> = {
  unlinked: "Bağlantısız ekstre satırı", unknown_source: "Kaynak olayı bulunamadı", before_source: "Ekstre kaynak olayından önce",
  missing_allocation: "Dağıtımda kayıt yok", missing_statement_line: "Ekstrede satır yok", amount_diff: "Satır tutarı farklı",
};
export const eventLabels: Record<LedgerKind, string> = { sale: "Satış", refund: "İade", charge: "Maliyet / kesinti", allocation: "Dağıtım", statement: "Ekstre", transfer: "Banka" };
