import { channels, type Channel } from "../commerce";
import { CsvSyntaxError, csvLimit, parseCents, readCsv } from "../csv";
import {
  chargeCategories, expectedKinds, identifierPattern, isLedgerDate, ledgerKinds, LedgerError, maxPackageBytes, maxPackageEvents,
  type ChargeCategory, type ExpectedKind, type InputRow, type LedgerEvent, type LedgerFile, type LedgerKind,
} from "./model";

const base = ["event_id", "date", "channel"];
export const ledgerHeaders: Record<LedgerKind, string[]> = {
  sale: [...base, "order_id", "line_id", "sku", "product", "units", "gross", "seller_discount"],
  refund: [...base, "sale_id", "units", "amount", "reverses"],
  charge: [...base, "sale_id", "category", "amount", "cash_source"],
  allocation: [...base, "batch_id", "source_kind", "source_id", "amount", "reverses"],
  statement: [...base, "batch_id", "source_kind", "source_id", "amount"],
  transfer: [...base, "batch_id", "amount"],
};
export const matchesLedgerHeader = (header: readonly string[] | undefined, kind: LedgerKind) =>
  header?.length === ledgerHeaders[kind].length && ledgerHeaders[kind].every((column, i) => column === header[i]);
export const ledgerNames: Record<LedgerKind, string> = {
  sale: "sales.csv", refund: "refunds.csv", charge: "charges.csv", allocation: "allocations.csv", statement: "statement.csv", transfer: "transfers.csv",
};
export const ledgerLabels: Record<LedgerKind, string> = {
  sale: "Satış kalemleri", refund: "İade ve iptaller", charge: "Maliyet ve kesintiler", allocation: "Hakediş dağıtımı", statement: "Pazaryeri ekstresi", transfer: "Banka hareketleri",
};

const encoder = new TextEncoder();
const fail = (message: string): never => { throw new Error(message); };
function id(value: string, label: string) {
  if (!identifierPattern.test(value)) fail(`${label} geçersiz. En fazla 80 karakter; harf, rakam, nokta, alt çizgi veya kısa çizgi kullanın.`);
  return value;
}
function optionalId(value: string, label: string) { return value ? id(value, label) : undefined; }
function units(value: string, allowZero: boolean) {
  if (!/^\d{1,6}$/.test(value) || (!allowZero && Number(value) === 0)) fail("Adet geçerli bir tam sayı olmalı.");
  return Number(value);
}
class AmountInputError extends Error {
  constructor(message: string, readonly field: string) { super(message); }
}
function money(raw: string, field: string, signed = false) {
  try { return signed && raw.startsWith("-") ? -parseCents(raw.slice(1)) || 0 : parseCents(raw); }
  catch (error) { throw new AmountInputError((error as Error).message, field); }
}
function typeOfSource(raw: string): ExpectedKind {
  if (!expectedKinds.includes(raw as ExpectedKind)) fail("Kaynak türü sale, refund veya charge olmalı.");
  return raw as ExpectedKind;
}

function rowEvent(kind: LedgerKind, [externalId, date, rawChannel, ...r]: string[]): LedgerEvent {
  id(externalId, "Olay kimliği");
  if (!isLedgerDate(date)) fail("Tarih YYYY-AA-GG biçiminde olmalı.");
  if (!channels.includes(rawChannel as Channel)) fail("Tanınmayan satış kanalı.");
  const base = { id: externalId, date, channel: rawChannel as Channel };
  switch (kind) {
    case "sale": {
      const [order, line, sku, title, quantity, amount, sellerDiscount] = r;
      const product = title.normalize("NFC");
      if (!product || product.length > 100 || /[\p{Cc}\p{Cf}\p{Cs}]/u.test(product)) fail("Ürün adı geçersiz.");
      const gross = money(amount, "gross"), discount = money(sellerDiscount, "seller_discount");
      if (discount > gross) fail("Satıcı indirimi brüt satış tutarını aşamaz.");
      return { kind, ...base, orderId: id(order, "Sipariş no"), lineId: id(line, "Satır no"), sku: id(sku, "SKU"), product, units: units(quantity, false), gross, discount };
    }
    case "refund": {
      const [sale, quantity, rawAmount, reversal] = r;
      const amount = money(rawAmount, "amount"), returned = units(quantity, true), reverses = optionalId(reversal, "İptal edilen iade");
      if (amount === 0 && returned === 0) fail("İade bedeli veya adedi sıfırdan büyük olmalı.");
      return { kind, ...base, saleId: id(sale, "Satış olayı"), units: returned, amount, ...(reverses ? { reverses } : {}) };
    }
    case "charge": {
      const [sale, rawCategory, rawAmount, cash] = r;
      const category = rawCategory as ChargeCategory, amount = money(rawAmount, "amount", true), saleId = optionalId(sale, "Satış olayı");
      if (!chargeCategories.includes(category)) fail("Tanınmayan gider veya kesinti kategorisi.");
      if (cash !== "platform" && cash !== "external") return fail("Nakit kaynağı platform veya external olmalı.");
      if (category === "cogs" && (!saleId || cash !== "external")) fail("Ürün maliyeti satışa bağlı ve platform dışı olmalı.");
      if ((category === "reserve" || category === "withholding") && cash !== "platform") fail("Rezerv ve mahsup yalnız platform hareketidir.");
      if (amount === 0 && category !== "cogs") fail("Sıfır maliyet beyanı yalnız ürün maliyetine uygulanır.");
      return { kind, ...base, ...(saleId ? { saleId } : {}), category, amount, cash };
    }
    case "allocation": {
      const [batch, rawKind, source, rawAmount, reversal] = r;
      const amount = money(rawAmount, "amount", true), reverses = optionalId(reversal, "İptal edilen dağıtım");
      if (amount === 0) fail("Hakediş dağıtımı sıfır olamaz.");
      return { kind, ...base, batchId: id(batch, "Hakediş no"), sourceKind: typeOfSource(rawKind), sourceId: id(source, "Kaynak olayı"), amount, ...(reverses ? { reverses } : {}) };
    }
    case "statement": {
      const [batch, rawKind, source, amount] = r;
      if (Boolean(rawKind) !== Boolean(source)) fail("Ekstre kaynak türü ve kimliği birlikte dolu veya boş olmalı.");
      return { kind, ...base, batchId: id(batch, "Hakediş no"), ...(rawKind ? { sourceKind: typeOfSource(rawKind), sourceId: id(source, "Kaynak olayı") } : {}), amount: money(amount, "amount", true) };
    }
    case "transfer": return { kind, ...base, batchId: id(r[0], "Hakediş no"), amount: money(r[1], "amount", true) };
  }
}

export function readLedgerFile(file: LedgerFile): InputRow[] {
  let raw: string[][];
  try { raw = readCsv(file.csv); }
  catch (error) { throw new LedgerError("file", `${file.name}: ${error instanceof Error ? error.message : "CSV okunamadı."}`,
    { file: file.name, ...(error instanceof CsvSyntaxError ? { row: error.record } : {}) }); }
  const [head, ...rows] = raw;
  const columns = ledgerHeaders[file.kind];
  if (!matchesLedgerHeader(head, file.kind)) {
    throw new LedgerError("header", `${file.name}: Sütun sırası ${ledgerNames[file.kind]} şablonuyla aynı olmalı.`, { file: file.name });
  }
  if (!rows.length) throw new LedgerError("empty", `${file.name}: En az bir kayıt ekleyin.`, { file: file.name });
  return rows.map((row, index) => {
    // 1-based CSV record number (a quoted field may span multiple physical lines).
    const origin = { file: file.name, row: index + 2 };
    try {
      if (row.length !== columns.length) fail(`Her kayıt ${columns.length} sütun içermeli.`);
      return { event: rowEvent(file.kind, row), origin };
    } catch (error) { throw new LedgerError("row", `${origin.file} · kayıt ${origin.row}: ${(error as Error).message}`,
      error instanceof AmountInputError ? { ...origin, field: error.field } : origin); }
  });
}

export const validLedgerFilename = (name: unknown): name is string => typeof name === "string" && /^[^\p{Cc}\p{Cf}\p{Cs}/\\]{1,156}\.csv$/iu.test(name);

export function readLedgerPackage(raw: unknown, through?: string): { files: LedgerFile[]; rows: InputRow[] } {
  if (!Array.isArray(raw) || raw.length < 1 || raw.length > ledgerKinds.length) throw new LedgerError("package", "1–6 veri dosyası seçin.");
  const used = new Set<LedgerKind>();
  let bytes = 0;
  const files: LedgerFile[] = raw.map((entry: unknown) => {
    if (!entry || typeof entry !== "object") throw new LedgerError("file", "Geçersiz dosya tanımı.");
    const { kind, name, csv } = entry as Record<string, unknown>;
    if (!ledgerKinds.includes(kind as LedgerKind) || used.has(kind as LedgerKind)) throw new LedgerError("kind", "Her veri türünden bir dosya seçin.");
    if (!validLedgerFilename(name) || typeof csv !== "string") throw new LedgerError("file", "Geçerli bir .csv dosyası seçin.");
    used.add(kind as LedgerKind);
    const size = encoder.encode(csv).byteLength;
    bytes += size;
    if (size > csvLimit) throw new LedgerError("size", `${name}: Dosya sınırı 580 KB.`);
    if (bytes > maxPackageBytes) throw new LedgerError("size", "Paket toplamı 1,4 MB sınırını aşıyor.");
    return { kind: kind as LedgerKind, name: name.normalize("NFC"), csv };
  }).sort((a, b) => ledgerKinds.indexOf(a.kind) - ledgerKinds.indexOf(b.kind));
  const rows = files.flatMap(readLedgerFile);
  if (rows.length > maxPackageEvents) throw new LedgerError("limit", "Pakette en fazla 8.000 kayıt olabilir.");
  const future = through && rows.find(({ event }) => event.date > through);
  if (future) throw new LedgerError("future", "Gelecek tarihli kayıt.", future.origin);
  return { files, rows };
}
