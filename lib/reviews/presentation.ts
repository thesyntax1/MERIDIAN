import type { ReviewAction, ReviewFilter, ReviewState } from "./model";

export const reviewStateLabel: Record<ReviewState, string> = { open: "İncelemede", waiting: "Kaynak bekliyor", reviewed: "İnceleme tamamlandı" };
export const reviewTone: Record<ReviewState, string> = { open: "blue", waiting: "amber", reviewed: "green" };
export const reviewFilterLabel: Record<ReviewFilter, string> = { all: "Tüm dosyalar", due: "Takip günü geldi", soon: "7 gün içinde", ...reviewStateLabel };
export const reviewActionLabel: Record<"create" | ReviewAction, string> = { create: "İnceleme başlatıldı", note: "Not eklendi", reschedule: "Takip tarihi güncellendi", wait: "Kaynak beklemeye alındı", resume: "İncelemeye dönüldü", finish: "İnceleme tamamlandı", rebase: "Yeni dayanak eklendi" };
export const reviewActionButton: Record<ReviewAction, string> = { note: "Not ekle", reschedule: "Takip tarihini değiştir", wait: "Kaynak bekle", resume: "İncelemeye dön", finish: "İncelemeyi tamamla", rebase: "Yeni dayanağı dosyaya al" };
