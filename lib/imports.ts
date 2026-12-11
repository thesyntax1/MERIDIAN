import { channels, expenseKeys, type Channel, type Dataset, type Entry, type Product, type Settlement } from "./commerce";
import { importCsv, parseCents, readCsv } from "./csv";

const orderHeader = ["date", "channel", "order_id", "line_id", "payout_ref", "sku", "product", "units", "gross", ...expenseKeys];
const inventoryHeader = ["snapshot_date", "sku", "product", "on_hand", "unit_cost", "lead_days"];
const paymentsHeader = ["reference", "channel", "payment_date", "received"];

export const importKinds = ["sales", "inventory", "payments"] as const;
export type ImportKind = (typeof importKinds)[number];
export const kindLabels: Record<ImportKind, string> = { sales: "Satış", inventory: "Stok", payments: "Ödeme" };
export const importTemplates: Record<ImportKind, string> = {
  sales: `${orderHeader.join(",")}\n2026-10-22,Trendyol,SIP-100,L1,,SKU-101,Örnek Termos,6,6000,0,2640,720,480,250,249,96\n2026-11-11,Trendyol,SIP-101,L1,TY-1001,SKU-101,Örnek Termos,12,12000,1000,5280,1440,960,500,498,192\n2026-11-11,Trendyol,SIP-101,L2,TY-1001,SKU-201,Örnek Çanta,1,960.50,0,420.30,140.25,55,88.50,40,10.15\n2026-11-14,Web mağazası,SIP-102,L1,WEB-2001,SKU-201,Örnek Çanta,2,1921,0,840.60,80.50,110,177,80,20.30\n2026-11-18,Trendyol,SIP-103,L1,,SKU-101,Örnek Termos,10,10000,0,4400,1200,800,450,415,160\n`,
  inventory: `${inventoryHeader.join(",")}\n2026-11-18,SKU-101,Örnek Termos,3,440,10\n2026-11-18,SKU-201,Örnek Çanta,100,420.30,12\n`,
  payments: `${paymentsHeader.join(",")}\nTY-1001,Trendyol,2026-11-15,10080.25\nWEB-2001,Web mağazası,2026-11-16,\n`,
};

export type InventoryPayload = { date: string; products: Product[] };
export type PaymentPayload = { date: string; settlements: Settlement[] };
export type ImportPayload =
  | { kind: "sales"; count: number; data: Dataset }
  | { kind: "inventory"; count: number; data: InventoryPayload }
  | { kind: "payments"; count: number; data: PaymentPayload };

const compare = (a: string, b: string) => a < b ? -1 : a > b ? 1 : 0;
const headerMatches = (row: string[], fields: string[]) => row.length === fields.length && fields.every((field, i) => field === row[i]);
function expectHeader(row: string[], fields: string[]) {
  if (!headerMatches(row, fields)) throw new Error("Sütunlar şablonla aynı sırada olmalı. Örnek CSV’yi indirip başlığı koruyun.");
}
function record<T>(row: string[], index: number, width: number, parse: (row: string[]) => T) {
  try {
    if (row.length !== width) throw new Error(`Her kayıt ${width} sütun içermeli.`);
    return parse(row);
  } catch (error) {
    throw new Error(`Kayıt ${index + 2}: ${error instanceof Error ? error.message : "Geçersiz veri."}`);
  }
}
function dateField(value: string) {
  const d = new Date(`${value}T00:00:00Z`);
  if (!/^20\d\d-\d\d-\d\d$/.test(value) || !Number.isFinite(d.getTime()) || d.toISOString().slice(0, 10) !== value) throw new Error("Tarih YYYY-AA-GG biçiminde olmalı.");
  return value;
}
function identifier(value: string, label: string, max = 64) {
  if (!/^[a-zA-Z0-9][a-zA-Z0-9_.-]*$/.test(value) || value.length > max) throw new Error(`${label}: harf, rakam, nokta, alt çizgi veya kısa çizgi kullanın (en fazla ${max}).`);
  return value;
}
function nameField(value: string) {
  if (!value || value.length > 100 || /[\x00-\x1f\x7f]/.test(value)) throw new Error("Ürün adı boş veya geçersiz.");
  return value.normalize("NFC");
}
function channelField(value: string): Channel {
  if (!(channels as readonly string[]).includes(value)) throw new Error(`Kanal şu değerlerden biri olmalı: ${channels.join(", ")}.`);
  return value as Channel;
}
function quantity(value: string, label: string, max = 999999) {
  if (!/^\d{1,6}$/.test(value) || Number(value) > max) throw new Error(`${label}: 0–${max} arası tam sayı girin.`);
  return Number(value);
}

/** Normalization, including ordering, makes retry keys independent of row order and line endings. */
export function normalizeImport(kind: ImportKind, text: string): ImportPayload {
  const [head = [], ...rows] = readCsv(text);
  if (rows.length === 0 && [orderHeader, inventoryHeader, paymentsHeader].some((header) => headerMatches(head, header))) throw new Error("Dosya en az bir kayıt içermeli.");
  if (kind === "sales") {
    if (!headerMatches(head, orderHeader)) {
      const data = importCsv(text);
      data.entries.sort((a, b) => compare(`${a.date}:${a.sku}:${a.channel}`, `${b.date}:${b.sku}:${b.channel}`));
      data.products.sort((a, b) => compare(a.sku, b.sku));
      return { kind, count: data.entries.length, data };
    }
    const orders = new Map<string, string>();
    const products = new Map<string, Product>();
    const seen = new Set<string>();
    const entries: Entry[] = rows.map((row, index) => record(row, index, orderHeader.length, (r) => {
      const [date, channel, orderId, lineId, payoutRef, sku, name, units, gross] = r;
      dateField(date); channelField(channel); identifier(orderId, "Sipariş no"); identifier(lineId, "Satır no");
      if (payoutRef) identifier(payoutRef, "Ödeme referansı");
      identifier(sku, "SKU", 40);
      const productName = nameField(name);
      if (products.has(sku) && products.get(sku)!.name !== productName) throw new Error("Aynı SKU için tek bir ürün adı kullanın.");
      products.set(sku, { sku, name: productName, style: "generic" });
      const orderKey = `${channel}:${orderId}`;
      const key = `${orderKey}:${lineId}`;
      if (seen.has(key)) throw new Error("Aynı kanal, sipariş ve satır numarası bir kez kullanılabilir.");
      if (orders.has(orderKey) && orders.get(orderKey) !== date) throw new Error("Bir siparişin tüm satırları aynı satış tarihini taşımalı.");
      seen.add(key);
      orders.set(orderKey, date);
      const expenses = Object.fromEntries(expenseKeys.map((field, i) => [field, parseCents(r[i + 9])])) as Pick<Entry, (typeof expenseKeys)[number]>;
      return { date, channel: channel as Channel, sku, orderId, lineId, ...(payoutRef ? { payoutRef } : {}), orders: 1, units: quantity(units, "Satılan adet"), gross: parseCents(gross), ...expenses };
    }));
    entries.sort((a, b) => compare(`${a.date}:${a.channel}:${a.orderId}:${a.lineId}`, `${b.date}:${b.channel}:${b.orderId}:${b.lineId}`));
    return { kind, count: entries.length, data: { entries, products: Array.from(products.values()).sort((a, b) => compare(a.sku, b.sku)), settlements: [], endDate: entries.at(-1)!.date, salesMode: "orders" } };
  }
  if (kind === "inventory") {
    expectHeader(head, inventoryHeader);
    let date = "";
    let capital = 0;
    const seen = new Set<string>();
    const products = rows.map((row, index) => record(row, index, inventoryHeader.length, ([asOf, sku, name, onHand, unitCost, lead]) => {
      dateField(asOf); identifier(sku, "SKU", 40);
      if (date && date !== asOf) throw new Error("Bir stok dosyası yalnızca tek bir kesim tarihi içerebilir.");
      if (seen.has(sku)) throw new Error("Aynı SKU için bir stok kaydı ekleyin.");
      seen.add(sku);
      date = asOf;
      const p = { sku, name: nameField(name), style: "generic", onHand: quantity(onHand, "Eldeki adet"), unitCost: parseCents(unitCost), lead: quantity(lead, "Tedarik günü", 365) };
      capital += p.onHand * p.unitCost;
      if (!Number.isSafeInteger(capital)) throw new Error("Stok maliyet toplamı hesap aralığını aşıyor.");
      return p;
    }));
    return { kind, count: products.length, data: { date, products: products.sort((a, b) => compare(a.sku, b.sku)) } };
  }
  expectHeader(head, paymentsHeader);
  let date = "";
  const references = new Set<string>();
  const settlements: Settlement[] = rows.map((row, index) => record(row, index, paymentsHeader.length, ([id, c, paidOn, received]) => {
    identifier(id, "Ödeme referansı");
    const channel = channelField(c);
    dateField(paidOn);
    if (paidOn > date) date = paidOn;
    const key = `${channel}:${id}`;
    if (references.has(key)) throw new Error("Aynı kanal ve ödeme referansı bir kez kullanılabilir.");
    references.add(key);
    const amount = received === "" ? null : received.startsWith("-") ? -parseCents(received.slice(1)) || 0 : parseCents(received);
    return { id, channel, date: paidOn, received: amount, matching: "reference" as const, reason: "Yüklenen ödeme satırı ile aynı kanal ve referansı taşıyan sipariş satırları karşılaştırılır." };
  }));
  return { kind: "payments", count: settlements.length, data: { date, settlements: settlements.sort((a, b) => compare(`${a.channel}:${a.id}`, `${b.channel}:${b.id}`)) } };
}

export function combineImports(parts: ImportPayload[], fallbackDate: string): Dataset {
  const sales = parts.find((part) => part.kind === "sales")?.data;
  const inventory = parts.find((part) => part.kind === "inventory")?.data;
  const payments = parts.find((part) => part.kind === "payments")?.data;
  const products = new Map(sales?.products.map((p) => [p.sku, p]) ?? []);
  for (const stock of inventory?.products ?? []) {
    const product = products.get(stock.sku);
    products.set(stock.sku, product ? { ...product, onHand: stock.onHand, lead: stock.lead, unitCost: stock.unitCost } : stock);
  }
  return { entries: sales?.entries ?? [], products: Array.from(products.values()), settlements: payments?.settlements ?? [], endDate: sales?.endDate ?? inventory?.date ?? payments?.date ?? fallbackDate, salesMode: sales?.salesMode, inventoryDate: inventory?.date, paymentDate: payments?.date };
}
