import { compareText, identifierPattern, isLedgerDate } from "../ledger/model";
import { maxPurchaseLines, maxPurchaseUnits, PurchaseError, type DraftInput, type PurchaseMovement } from "./model";

export const purchaseSkuPattern = /^[a-z0-9][a-z0-9_.-]{0,39}$/i;
export const purchaseUuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const error = (message: string): never => { throw new PurchaseError(message); };
export function readPurchaseId(raw: unknown) {
  return typeof raw === "string" && purchaseUuid.test(raw) ? raw.toLowerCase() : error("Geçerli bir işlem veya kaynak kimliği gerekli.");
}
export function purchaseDay(value: unknown) {
  return typeof value === "string" && isLedgerDate(value) ? value : error("Geçerli bir tarih gerekli (2000–2099).");
}
function text(value: unknown, label: string, min: number, max: number) {
  const v = typeof value === "string" ? value.trim().normalize("NFC") : "";
  const n = [...v].length;
  if (n < min || n > max || /[\p{Cc}\p{Cf}\p{Cs}]/u.test(v)) return error(`${label}: ${min}–${max} karakter ve tek satır gerekli.`);
  return v;
}
export function readDraft(raw: Record<string, unknown>): DraftInput {
  const plan = readPurchaseId(raw.plan), requestId = readPurchaseId(raw.requestId);
  const { supplierCode, skus } = raw;
  if (typeof supplierCode !== "string" || !purchaseSkuPattern.test(supplierCode)) return error("Tedarikçi kodu 1–40 ASCII kimlik karakteri olmalı.");
  if (!Array.isArray(skus) || skus.length < 1 || skus.length > maxPurchaseLines || skus.some((sku) => typeof sku !== "string" || !purchaseSkuPattern.test(sku)) || new Set(skus).size !== skus.length) return error(`1–${maxPurchaseLines} farklı fonlanan SKU seçin.`);
  return { plan, requestId, supplierCode: supplierCode.toUpperCase(), supplier: text(raw.supplier, "Tedarikçi adı", 2, 80), note: text(raw.note, "Taslak notu", 4, 300), skus: (skus as string[]).slice().sort(compareText) };
}
export function readMovement(raw: unknown, today: string): PurchaseMovement {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return error("Geçerli bir tedarik hareketi gerekli.");
  const { date: value, kind, document: ref, sku, units, eta } = raw as Record<string, unknown>;
  const date = purchaseDay(value), note = text((raw as Record<string, unknown>).note, "İşlem notu", 4, 300);
  if (date > today) return error("Gerçek hareket tarihi bugünden sonra olamaz. Beklenen geliş için vade alanını kullanın.");
  if (kind === "void") return { kind, date, note };
  if (typeof ref !== "string" || !identifierPattern.test(ref)) return error("Belge referansı 1–80 ASCII kimlik karakteri olmalı.");
  const document = ref.toUpperCase();
  if (kind === "confirm") return { kind, date, note, document, eta: purchaseDay(eta) };
  if (typeof sku !== "string" || !purchaseSkuPattern.test(sku)) return error("Geçerli bir SKU seçin.");
  if (kind === "reschedule") return { kind, sku, date, note, document, eta: purchaseDay(eta) };
  if ((kind === "receive" || kind === "cancel") && typeof units === "number" && Number.isInteger(units) && units >= 1 && units <= maxPurchaseUnits) return { kind, sku, date, note, document, units };
  return error("Teslim ve iptal için pozitif tam adet ve geçerli hareket türü gerekli.");
}
