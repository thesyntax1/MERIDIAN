import { channels, expenseKeys, type Channel, type Dataset, type Entry, type Product, type Report } from "./commerce";

const header = ["date", "sku", "product", "channel", "orders", "units", "gross", ...expenseKeys] as const;
export const csvLimit = 580_000;
export const csvSample = `${header.join(",")}\n2026-11-18,SKU-101,Örnek Termos,Trendyol,2,2,1500.00,0,660,180,120,75,62,16\n2026-11-17,SKU-101,Örnek Termos,Trendyol,1,1,750.00,0,330,90,60,25,31,8\n2026-11-18,SKU-201,Örnek Çanta,Web mağazası,1,1,960.50,0,420.30,40.25,55,88.50,40,10.15\n`;

export class CsvSyntaxError extends Error {
  constructor(message: string, readonly record: number) { super(message); }
}

function parseRows(text: string, maxRecords: number, headerOnly = false): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;
  let closedQuote = false;
  function endField() {
    row.push(field.trim());
    field = "";
    closedQuote = false;
  }
  function endRow() {
    endField();
    if (row.some(Boolean)) {
      if (rows.length > maxRecords) throw new Error(`Dosya en fazla ${maxRecords.toLocaleString("tr-TR")} veri kaydı içerebilir.`);
      rows.push(row);
    }
    row = [];
  }
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch !== '"') field += ch;
      else if (text[i + 1] === '"') { field += '"'; i++; }
      else { inQuotes = false; closedQuote = true; }
      continue;
    }
    if (closedQuote && ch !== "," && ch !== "\n" && ch !== "\r") throw new CsvSyntaxError(`Kayıt ${rows.length + 1}: kapanış tırnağından sonra ayraç bekleniyor.`, rows.length + 1);
    if (ch === '"') {
      if (field !== "") throw new CsvSyntaxError(`Kayıt ${rows.length + 1}: beklenmeyen tırnak işareti.`, rows.length + 1);
      inQuotes = true;
    } else if (ch === ",") endField();
    else if (ch === "\n" || ch === "\r") {
      endRow();
      if (headerOnly && rows.length) return rows;
      if (ch === "\r" && text[i + 1] === "\n") i++;
    } else field += ch;
  }
  if (inQuotes) throw new CsvSyntaxError("CSV dosyasında kapanmamış bir tırnak var.", rows.length + 1);
  endRow();
  return rows;
}

export function parseCents(raw: string) {
  if (!/^\d{1,9}(\.\d{1,2})?$/.test(raw)) throw new Error("Tutarlar pozitif olmalı (sıfır kabul edilir); ondalık ayracı olarak nokta kullanın.");
  const [whole, fraction = ""] = raw.split(".");
  return Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
}

function boundedText(text: string, maxBytes: number) {
  if (new TextEncoder().encode(text).length > maxBytes) throw new Error(`Dosya boyutu ${(maxBytes / 1000).toLocaleString("tr-TR")} KB sınırını aşıyor.`);
  return text.replace(/^\uFEFF/, "");
}
export function readCsv(text: string, { maxBytes = csvLimit, maxRecords = 4_000 } = {}): string[][] {
  return parseRows(boundedText(text, maxBytes), maxRecords);
}

/** Same quoting and blank-record rules as the full reader, but stop at the header. */
export function readCsvHeader(text: string): string[] | undefined {
  return parseRows(boundedText(text, csvLimit), 0, true)[0];
}

export function importCsv(text: string): Dataset {
  const rows = readCsv(text);
  if (rows[0]?.length !== header.length || !header.every((column, i) => rows[0][i] === column)) {
    throw new Error("Sütunlar şablonla aynı sırada olmalı. Örnek CSV’yi indirip başlığı koruyun.");
  }
  if (rows.length < 2) throw new Error("Dosya en az bir kayıt içermeli.");
  const products = new Map<string, Product>();
  const keys = new Set<string>();
  let endDate = "";
  const entries: Entry[] = rows.slice(1).map((row, index) => {
    try {
      if (row.length !== header.length) throw new Error(`Her kayıt ${header.length} sütun içermeli.`);
      const [date, sku, name, channel, orders, units, gross] = row;
      const parsed = new Date(`${date}T00:00:00Z`);
      if (!/^20\d\d-\d\d-\d\d$/.test(date) || !Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== date) throw new Error("Tarih YYYY-AA-GG biçiminde olmalı.");
      if (!/^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,39}$/.test(sku) || !name || name.length > 100 || /[\x00-\x1f]/.test(name)) throw new Error("SKU ve ürün adı eksik ya da geçersiz.");
      const existing = products.get(sku);
      if (existing && existing.name !== name) throw new Error("Aynı SKU için tek bir ürün adı kullanın.");
      if (!(channels as readonly string[]).includes(channel)) throw new Error(`Kanal şu değerlerden biri olmalı: ${channels.join(", ")}.`);
      if (!/^\d{1,6}$/.test(orders) || !/^\d{1,6}$/.test(units)) throw new Error("Sipariş ve adet tam sayı olmalı (sıfır kabul edilir).");
      const key = `${date}:${sku}:${channel}`;
      if (keys.has(key)) throw new Error("Aynı tarih, SKU ve kanal için yalnızca bir toplu kayıt ekleyin.");
      const expenses = Object.fromEntries(expenseKeys.map((field, i) => [field, parseCents(row[i + 7])])) as Pick<Entry, (typeof expenseKeys)[number]>;
      keys.add(key);
      products.set(sku, { sku, name, style: "generic" });
      if (date > endDate) endDate = date;
      return { date, sku, channel: channel as Channel, orders: Number(orders), units: Number(units), gross: parseCents(gross), ...expenses };
    } catch (error) {
      throw new Error(`Kayıt ${index + 2}: ${error instanceof Error ? error.message : "Beklenmeyen veri."}`);
    }
  });
  return { entries, products: Array.from(products.values()), settlements: [], endDate, salesMode: "daily" };
}

// Text cells are escaped and prevented from becoming executable spreadsheet formulas.
export function spreadsheetText(value: string) {
  const safe = /^[\s]*[=+\-@]/.test(value) || /^[\t\r\n]/.test(value) ? `'${value}` : value;
  return `"${safe.replaceAll('"', '""')}"`;
}

export function reportCsv(report: Report): string {
  const headings = ["SKU", "Ürün", "Sipariş", "Adet", "Brüt satış (TRY)", "İadeler (TRY)", "Ürün maliyeti (TRY)", "Komisyonlar (TRY)", "Kargo (TRY)", "Reklam (TRY)", "Vergi (TRY)", "Diğer giderler (TRY)", "Net satış (TRY)", "Kayıtlı kâr (TRY)", "Marj (%)"];
  const rows = report.products.map((p) => [spreadsheetText(p.sku), spreadsheetText(p.name), p.orders, p.units, ...[p.gross, ...expenseKeys.map((key) => p[key]), p.netSales, p.profit].map((cents) => (cents / 100).toFixed(2)), p.netSales > 0 ? p.margin.toFixed(2) : ""].join(","));
  return [headings.map(spreadsheetText).join(","), ...rows].join("\r\n");
}
