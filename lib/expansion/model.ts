import { maxAmountCents, maxLedgerEvents } from "../ledger/model";
import { readBasisPin, workspaceIdPattern, type BasisPin } from "./basis-location";

export const expansionRules = "MARKET-PLAN-1";
export const marketBasisRules = "MARKET-BASIS-TRY-1";
export const expansionStorageKey = "meridian.market-plan.1";
export const expansionFileBytes = 65_536;
export const expansionLimits = { markets: 8, price: 1_000_000, capital: 100_000_000, rate: 1_000_000_000, units: 500, capacity: 4_000, quoteAge: 7 } as const;
export const currencies = { TRY: 2, EUR: 2, USD: 2, GBP: 2, JPY: 0, CAD: 2, AUD: 2 } as const;
export type Currency = keyof typeof currencies;
export const regions = { TR: "Türkiye", DE: "Almanya", FR: "Fransa", NL: "Hollanda", GB: "Birleşik Krallık", US: "ABD", CA: "Kanada", JP: "Japonya", AU: "Avustralya" } as const;
export type Region = keyof typeof regions;
export const suggestedCurrency: Record<Region, Currency> = { TR: "TRY", DE: "EUR", FR: "EUR", NL: "EUR", GB: "GBP", US: "USD", CA: "CAD", JP: "JPY", AU: "AUD" };
export const routes = { store: "Kendi mağazası", marketplace: "Pazaryeri", partner: "Satış ortağı" } as const;
export type SalesRoute = keyof typeof routes;
export const checks = ["logistics", "fees", "returns", "import"] as const;
export type Check = (typeof checks)[number];
export type Proof = { ref: string; on: string };
export type Rate = { micros: number; on: string; ref: string };
export type BasisSnapshot = { rules: typeof marketBasisRules; pin: BasisPin; lines: number; units: number; totalTry: number; rate: Rate | null };
export type LaunchAction = { lead: string; due: string };
export type Market = {
  id: string;
  name: string;
  region: Region;
  route: SalesRoute;
  currency: Currency;
  rate: Rate | null;
  units: number;
  price: number;
  taxBps: number;
  feeBps: number;
  returnBps: number;
  ship: number;
  duty: number;
  acquisition: number;
  returnCost: number;
  launch: number;
  proofs: Record<Check, Proof | null>;
};
export type ExpansionPlan = {
  rules: typeof expansionRules;
  source: "sample" | "manual";
  title: string;
  sku: string;
  on: string;
  base: Currency;
  cost: number;
  budget: number;
  capacity: number;
  rateShockBps: number;
  returnShockBps: number;
  markets: Market[];
  selected: string[];
  /** Private artifacts remain in their workspace even if the cost reference is later detached. */
  owner?: string;
  basis?: BasisSnapshot;
  followups?: Record<string, LaunchAction>;
};

export class ExpansionError extends Error {}
const fail = (message: string): never => { throw new ExpansionError(message); };
const own = (obj: object, key: string) => Object.prototype.hasOwnProperty.call(obj, key);
function shape(value: unknown, keys: readonly string[], label: string, optional: readonly string[] = []): Record<string, unknown> {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return fail(`${label} okunamadı.`);
  const obj = value as Record<string, unknown>;
  if (keys.some((key) => !own(obj, key)) || Object.keys(obj).some((key) => !keys.includes(key) && !optional.includes(key))) return fail(`${label} beklenen alanları içermiyor.`);
  return obj;
}
function enumValue<T extends string>(value: unknown, options: Record<T, unknown>, label: string): T {
  return typeof value === "string" && own(options, value) ? value as T : fail(`${label} desteklenmiyor.`);
}
function whole(value: unknown, min: number, max: number, label: string) {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= min && value <= max ? value : fail(`${label} izin verilen aralıkta değil.`);
}
export function cleanText(value: unknown, max: number, label: string) {
  if (typeof value !== "string" || /[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}]/u.test(value) || !value.trim() || value.trim().length > max) return fail(`${label} için 1–${max} karakter yazın.`);
  return value.trim();
}
export function planDay(value: unknown, label = "Tarih"): string {
  if (typeof value !== "string" || !/^20\d\d-\d\d-\d\d$/.test(value)) return fail(`${label} geçerli bir gün olmalı.`);
  const date = new Date(`${value}T00:00:00Z`);
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== value) return fail(`${label} geçerli bir gün olmalı.`);
  return value;
}
export const todayForPlan = () => new Date().toISOString().slice(0, 10);
export const dayGap = (from: string, to: string) => (Date.parse(to) - Date.parse(from)) / 86_400_000;
export const emptyProofs = (): Market["proofs"] => ({ logistics: null, fees: null, returns: null, import: null });

export function readMarket(value: unknown, base: Currency): Market {
  const market = shape(value, ["id", "name", "region", "route", "currency", "rate", "units", "price", "taxBps", "feeBps", "returnBps", "ship", "duty", "acquisition", "returnCost", "launch", "proofs"], "Pazar senaryosu");
  const id = typeof market.id === "string" && /^[a-z0-9][a-z0-9-]{0,39}$/.test(market.id) ? market.id : fail("Senaryo kimliği geçersiz.");
  const currency = enumValue(market.currency, currencies, "Satış para birimi");
  if (currency === base && market.rate !== null) return fail("Rapor para birimiyle aynı satış para birimine kur girilmez.");
  const quote = market.rate === null ? null : shape(market.rate, ["micros", "on", "ref"], "Kur dayanağı");
  const proofs = emptyProofs();
  const rawProofs = shape(market.proofs, checks, "Hazırlık dayanakları");
  for (const key of checks) {
    if (rawProofs[key] === null) continue;
    const proof = shape(rawProofs[key], ["ref", "on"], "Hazırlık dayanağı");
    proofs[key] = { ref: cleanText(proof.ref, 80, "Dayanak notu"), on: planDay(proof.on, "Dayanak günü") };
  }
  return {
    id, name: cleanText(market.name, 56, "Senaryo adı"), region: enumValue(market.region, regions, "Pazar"), route: enumValue(market.route, routes, "Satış yolu"), currency,
    rate: quote ? { micros: whole(quote.micros, 1, expansionLimits.rate, "Kur"), on: planDay(quote.on, "Kur günü"), ref: cleanText(quote.ref, 80, "Kur notu") } : null,
    units: whole(market.units, 1, expansionLimits.units, "Deneme adedi"), price: whole(market.price, 1, expansionLimits.price, "Brüt birim fiyat"),
    taxBps: whole(market.taxBps, 0, 10_000, "Satış vergisi oranı"), feeBps: whole(market.feeBps, 0, 10_000, "Kanal komisyonu"),
    returnBps: whole(market.returnBps, 0, 10_000, "İade oranı"), ship: whole(market.ship, 0, expansionLimits.price, "Sevkiyat"),
    duty: whole(market.duty, 0, expansionLimits.price, "Ek lojistik ve gümrük"), acquisition: whole(market.acquisition, 0, expansionLimits.price, "Edinim"),
    returnCost: whole(market.returnCost, 0, expansionLimits.price, "İade işlem bedeli"), launch: whole(market.launch, 0, expansionLimits.capital, "Kurulum gideri"), proofs,
  };
}

const readRate = (value: unknown, label: string): Rate => {
  const r = shape(value, ["micros", "on", "ref"], label);
  return { micros: whole(r.micros, 1, expansionLimits.rate, label), on: planDay(r.on, `${label} günü`), ref: cleanText(r.ref, 80, `${label} notu`) };
};

/** Calculate a rounded minor-unit cost from the unrounded TRY cohort mean. */
export function basisCost(snapshot: BasisSnapshot, base: Currency, on: string) {
  if (on < snapshot.pin.scope.to) return fail("Plan günü kaynak kesiminden önce olamaz.");
  const quote = snapshot.rate;
  if (base === "TRY" ? quote !== null : quote === null) return fail(base === "TRY" ? "TRY için ayrı maliyet kuru girilmez." : "Rapor parası için yönlü TRY kuru gerekli.");
  if (quote && (quote.on > on || dayGap(quote.on, on) > expansionLimits.quoteAge)) return fail("Maliyet kuru plan gününden ileri veya 7 günden eski olamaz.");
  const total = BigInt(snapshot.totalTry), units = BigInt(snapshot.units);
  const numerator = quote ? total * BigInt(quote.micros) * (10n ** BigInt(currencies[base])) : total;
  const denominator = quote ? units * 100_000_000n : units;
  const cost = Number((numerator + denominator / 2n) / denominator);
  if (cost === 0 && total > 0n) return fail("Dönüşüm birim maliyeti sıfıra yuvarlıyor. Daha hassas bir rapor para birimi seçin.");
  return whole(cost, 0, expansionLimits.price, "Hesaplanan birim maliyet");
}

export function readBasisSnapshot(value: unknown): BasisSnapshot {
  const obj = shape(value, ["rules", "pin", "lines", "units", "totalTry", "rate"], "Maliyet dayanağı");
  if (obj.rules !== marketBasisRules) return fail("Maliyet dayanağının kuralı desteklenmiyor.");
  const p = shape(obj.pin, ["origin", "sku", "scope"], "Maliyet kapsamı");
  const { version, from, to, channel } = shape(p.scope, ["version", "from", "to", "channel"], "Defter kesimi");
  if (typeof version !== "number" || typeof from !== "string" || typeof to !== "string" || typeof channel !== "string" || typeof p.sku !== "string" || typeof p.origin !== "string") return fail("Maliyet kapsamı geçersiz.");
  const pin = readBasisPin(new URLSearchParams({ basis: p.origin, version: String(version), from, to, channel, sku: p.sku }));
  const lines = whole(obj.lines, 1, maxLedgerEvents, "Maliyet kapsamındaki satış kalemi");
  return { rules: marketBasisRules, pin, lines, units: whole(obj.units, lines, lines * 999_999, "Maliyet kapsamındaki adet"),
    totalTry: whole(obj.totalTry, 0, maxAmountCents * maxLedgerEvents, "Toplam kayıtlı maliyet"), rate: obj.rate === null ? null : readRate(obj.rate, "Maliyet kuru") };
}

export function readLaunchAction(value: unknown): LaunchAction {
  const action = shape(value, ["lead", "due"], "Pazar takibi");
  return { lead: cleanText(action.lead, 48, "Sorumlu"), due: planDay(action.due, "Takip günü") };
}

export function readPlan(value: unknown): ExpansionPlan {
  const obj = shape(value, ["rules", "source", "title", "sku", "on", "base", "cost", "budget", "capacity", "rateShockBps", "returnShockBps", "markets", "selected"], "Pazar planı", ["owner", "basis", "followups"]);
  if (obj.rules !== expansionRules || (obj.source !== "sample" && obj.source !== "manual")) return fail("Plan kuralı veya sürümü desteklenmiyor.");
  const base = enumValue(obj.base, currencies, "Rapor para birimi");
  if (!Array.isArray(obj.markets) || obj.markets.length > expansionLimits.markets || !Array.isArray(obj.selected) || obj.selected.length > obj.markets.length) return fail("Senaryo veya sepet sınırı aşıldı.");
  const markets = obj.markets.map((market) => readMarket(market, base));
  const ids = new Set(markets.map(({ id }) => id));
  const selected = obj.selected.map((id) => typeof id === "string" && ids.has(id) ? id : fail("Sepet, planda olmayan bir senaryoya bağlı."));
  if (new Set(selected).size !== selected.length || ids.size !== markets.length) return fail("Pazar kimlikleri veya sepet tekrarlanamaz.");
  const owner = own(obj, "owner") ? obj.owner : undefined;
  if (own(obj, "owner") && (typeof owner !== "string" || !workspaceIdPattern.test(owner) || obj.source === "sample")) return fail("Özel planın çalışma alanı geçersiz.");
  const sku = cleanText(obj.sku, 80, "Ürün kodu"), on = planDay(obj.on, "Plan günü"), cost = whole(obj.cost, 0, expansionLimits.price, "Birim ürün maliyeti");
  const basis = own(obj, "basis") ? readBasisSnapshot(obj.basis) : undefined;
  if (basis && (sku !== basis.pin.sku || cost !== basisCost(basis, base, on))) return fail("SKU veya tutar kayıtlı maliyet dayanağıyla eşleşmiyor.");
  let followups: ExpansionPlan["followups"];
  if (own(obj, "followups")) {
    const next = shape(obj.followups, [], "Pazar takipleri", [...ids]);
    followups = Object.fromEntries(Object.entries(next).map(([id, action]) => [id, readLaunchAction(action)]));
  }
  return {
    rules: expansionRules, source: obj.source, title: cleanText(obj.title, 60, "Plan adı"), sku, on, base,
    cost, budget: whole(obj.budget, 0, expansionLimits.capital, "Sermaye sınırı"),
    capacity: whole(obj.capacity, 0, expansionLimits.capacity, "Adet sınırı"), rateShockBps: whole(obj.rateShockBps, 0, 9_900, "Kur stres oranı"),
    returnShockBps: whole(obj.returnShockBps, 0, 10_000, "İade stres puanı"), markets, selected,
    ...(typeof owner === "string" && { owner }), ...(basis && { basis }), ...(followups && { followups }),
  };
}

export function parsePlanJson(text: string) {
  if (new TextEncoder().encode(text).length > expansionFileBytes) return fail("Plan dosyası 64 KB sınırını aşıyor.");
  let value: unknown;
  try { value = JSON.parse(text.replace(/^\uFEFF/, "")); } catch { return fail("Geçerli bir JSON plan dosyası seçin."); }
  return readPlan(value);
}

// The decimal separator may be a comma or dot; grouping and exponent notation are never inferred.
export function scaledNumber(text: string, precision: number, label: string, max: number, min = 0) {
  const match = /^([0-9]{1,12})(?:[.,]([0-9]{1,6}))?$/.exec(text.trim());
  if (!match || (match[2]?.length ?? 0) > precision) return fail(`${label} için binlik ayırıcı kullanmadan ${precision ? `en çok ${precision} ondalıkla` : "tam sayı"} yazın.`);
  const integer = Number(match[1]) * 10 ** precision + Number((match[2] ?? "").padEnd(precision, "0"));
  return whole(integer, min, max, label);
}
export function inputDecimal(value: number, digits: number) {
  return (value / 10 ** digits).toFixed(digits).replace(/(?:\.0+|(\.\d*?[1-9])0+)$/, "$1").replace(".", ",");
}

export function newPlan(base: Currency, on: string): ExpansionPlan {
  return readPlan({ rules: expansionRules, source: "manual", title: "Yeni pazar planı", sku: "SKU-01", on, base, cost: 0, budget: 0, capacity: 0,
    rateShockBps: 1_000, returnShockBps: 500, markets: [], selected: [] });
}

export function updatedProofs(before: Market | undefined, after: Market): Market["proofs"] {
  if (!before || before.region !== after.region || before.route !== after.route || before.currency !== after.currency) return emptyProofs();
  return {
    logistics: before.ship === after.ship ? before.proofs.logistics : null,
    fees: before.feeBps === after.feeBps ? before.proofs.fees : null,
    returns: before.returnBps === after.returnBps && before.returnCost === after.returnCost ? before.proofs.returns : null,
    import: before.taxBps === after.taxBps && before.duty === after.duty ? before.proofs.import : null,
  };
}
