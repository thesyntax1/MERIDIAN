import type { LedgerBook } from "./book";
import { groupKey, identifierPattern, isLedgerDate, LedgerError } from "./model";
import { reconcileLedger } from "./reconcile";
import { isTrendyolId, jsonObject, jsonScalarText as digits, readTrendyolJson, TrendyolJsonError } from "./trendyol-json";
export { isTrendyolId } from "./trendyol-json";

export const maxPaidOrderPageBytes = 128_000;
export type PaidOrder = { sellerId: string; id: string; payoutDate: string; amount: number; page: number };
const localDate = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Istanbul", year: "numeric", month: "2-digit", day: "2-digit" });
const reject = (reason: string): never => { throw new LedgerError("trendyol-payment-order", reason); };

function record(value: unknown, message: string): Record<string, unknown> {
  return jsonObject(value) ?? reject(message);
}
function smallInt(value: unknown, label: string) {
  const raw = digits(value);
  if (!/^\d{1,10}$/.test(raw)) return reject(`payment-order sayfa alanı geçersiz: ${label}.`);
  return Number(raw);
}

// Read one documented payment-order response page; no inference about bank receipts or source completeness.
// Preserve JSON numeral spellings to handle int64 identifiers and reject fractional cents before conversion.
export function readTrendyolPaidOrder(raw: string, sellerId: string, payoutId: string): PaidOrder {
  if (!isTrendyolId(sellerId) || !isTrendyolId(payoutId)) return reject("Satıcı ve ödeme emri kimlikleri pozitif, tam int64 olmalı.");
  if (new TextEncoder().encode(raw).byteLength > maxPaidOrderPageBytes) return reject("payment-order sayfası 128 KB sınırını aşıyor.");
  let parsed: unknown;
  try { parsed = readTrendyolJson(raw); }
  catch (error) {
    if (error instanceof TrendyolJsonError) {
      if (error.code === "missing_numeric_source") return reject("JSON sayı hassasiyeti için Node.js 22 gerekli.");
      if (error.code === "duplicate_json_key") return reject("payment-order JSON nesnesinde yinelenen alan var.");
    }
    return reject("Trendyol payment-order JSON sayfası okunamadı.");
  }
  const body = record(parsed, "Trendyol payment-order JSON nesnesi gerekli.");
  const page = smallInt(body.page, "page"), size = smallInt(body.size, "size"), pageCount = smallInt(body.totalPages, "totalPages");
  if (!Array.isArray(body.content) || size < 1 || size > 10 || body.content.length > size || (pageCount > 0 && page >= pageCount) || (pageCount === 0 && body.content.length > 0)) return reject("Trendyol payment-order sayfa yapısı geçersiz.");
  const matching = body.content.map((row) => record(row, "Geçersiz payment-order satırı.")).filter((row) => digits(row.id) === payoutId);
  if (matching.length !== 1) return reject("Bu ödeme emri sayfada tam olarak bir kez bulunmalı.");
  const row = matching[0];
  if (digits(row.sellerId) !== sellerId) return reject("Ödeme emri seçilen satıcıya ait değil.");
  if (row.status !== "PAID" || row.paymentType !== "PAYMENT" || row.regionCode !== "TR" || (row.currency != null && row.currency !== "TRY")) return reject("Yalnız TR / TRY PAID ödeme emirleri desteklenir.");
  const amountText = digits(row.amount);
  // Trailing zeros beyond two places are fine, but never round a sub-kuruş difference away.
  const value = /^(\d{1,9})(?:\.(\d{1,2})0{0,8})?$/.exec(amountText);
  if (!value) return reject("Ödeme emri tutarı kuruşa tam çevrilemiyor veya pilot sınırını aşıyor.");
  const amount = Number(value[1]) * 100 + Number((value[2] ?? "").padEnd(2, "0"));
  const millis = digits(row.payoutDate);
  if (!/^\d{12,13}$/.test(millis)) return reject("Geçerli payoutDate milisaniye değeri gerekli.");
  const payoutDate = localDate.format(new Date(Number(millis)));
  if (!isLedgerDate(payoutDate)) return reject("Ödeme tarihi pilot tarih sınırının dışında.");
  return { sellerId, id: payoutId, payoutDate, amount, page };
}

export function comparePaidOrder(book: LedgerBook, paid: PaidOrder, batchId: string) {
  if (!identifierPattern.test(batchId)) return reject("Geçerli bir defter hakediş kimliği seçin.");
  const range = { from: book.rows[0]?.event.date ?? paid.payoutDate, to: book.rows[book.rows.length - 1]?.event.date ?? paid.payoutDate };
  const batch = reconcileLedger(book, range, "Trendyol").batches.get(groupKey("Trendyol", batchId))?.summary;
  const posted = batch?.posted ?? null;
  return {
    ok: posted !== null && posted === paid.amount, provider: "Trendyol" as const, paid, batchId,
    ledgerStatement: posted, ledgerStatementMinusPaidOrder: posted === null ? null : posted - paid.amount,
    ledgerBank: batch?.bank ?? null, statementRecords: batch?.statementCount ?? 0,
    note: "PAID yalnız pazaryeri kontrolüdür; banka tahsilatını veya satır kapsamını doğrulamaz.",
  };
}
