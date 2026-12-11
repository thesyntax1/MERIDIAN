import { csvLimit, readCsv } from "../csv";
import { compareText, isLedgerDate, maxAmountCents } from "../ledger/model";
import {
  PlanError, maxDemandBytes, maxDemandRows, maxPlanPackageBytes, percentileChoices, planKinds, reviewChoices, type Demand, type Incoming, type OrderPolicy,
  type PlanFile, type PlanInputs, type PlanKind, type Settings,
} from "./model";

export const planFileLimit = (kind: PlanKind) => kind === "demand" ? maxDemandBytes : csvLimit;
export const planLabels: Record<PlanKind, string> = { demand: "Günlük talep", incoming: "Açık satın alma", policy: "Alım kuralları" };
export const planNames: Record<PlanKind, string> = { demand: "daily-demand.csv", incoming: "incoming.csv", policy: "purchase-policy.csv" };
export const planHeaders: Record<PlanKind, string[]> = {
  demand: ["date", "sku", "units", "availability"],
  incoming: ["purchase_id", "line_id", "sku", "eta", "open_units"],
  policy: ["sku", "pack_size", "minimum_order"],
};
const encoder = new TextEncoder();
const fail = (message: string): never => { throw new PlanError(message); };
const skuPattern = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,39}$/;
function valueId(value: string, label: string) { return skuPattern.test(value) ? value : fail(`${label} geçersiz (en fazla 40 ASCII karakter).`); }
function valueDate(value: string) { return isLedgerDate(value) ? value : fail("YYYY-AA-GG biçiminde geçerli tarih gerekli."); }
function quantity(value: string, min: number, max: number) {
  if (!/^\d{1,6}$/.test(value) || Number(value) < min || Number(value) > max) return fail(`Adet ${min}–${max} arasında tam sayı olmalı.`);
  return Number(value);
}

export function readSettings(raw: unknown): Settings {
  if (!raw || typeof raw !== "object") return fail("Plan ayarları gerekli.");
  const { budget, reviewDays, percentile } = raw as Settings;
  if (!Number.isSafeInteger(budget) || budget < 0 || budget > maxAmountCents) return fail("Bütçeyi geçerli bir TRY tutarı olarak girin.");
  if (!reviewChoices.includes(reviewDays) || !percentileChoices.includes(percentile)) return fail("Geçerli bir plan dönemi ve tampon yüzdeliği seçin.");
  return { budget, reviewDays, percentile };
}

export function parsePlanFiles(raw: unknown, stockSkus: Set<string>, asOf: string) {
  if (!Array.isArray(raw) || raw.length < 1 || raw.length > planKinds.length) return fail("Günlük talep dosyasını ve varsa diğer iki dosyayı seçin.");
  const seenKinds = new Set<PlanKind>();
  let bytes = 0;
  const files: PlanFile[] = raw.map((item: unknown) => {
    if (!item || typeof item !== "object") return fail("Geçersiz dosya.");
    const { kind, name, csv } = item as PlanFile;
    if (!planKinds.includes(kind) || seenKinds.has(kind)) return fail("Her türden en fazla bir dosya seçin.");
    if (typeof name !== "string" || !/^[^\p{Cc}\p{Cf}\p{Cs}/\\]{1,156}\.csv$/iu.test(name) || typeof csv !== "string") return fail("Geçerli bir CSV dosyası seçin.");
    const size = encoder.encode(csv).byteLength;
    bytes += size;
    if (size > planFileLimit(kind)) return fail(`${name}: Dosya sınırı ${kind === "demand" ? "2,3 MB" : "580 KB"}.`);
    if (bytes > maxPlanPackageBytes) return fail("Plan paketi en fazla 3 MB olabilir.");
    seenKinds.add(kind);
    return { kind, name, csv };
  }).sort((a, b) => planKinds.indexOf(a.kind) - planKinds.indexOf(b.kind));
  if (!seenKinds.has("demand")) return fail("Günlük talep dosyası gerekli.");
  const inputs: PlanInputs = { demand: [], incoming: [], policy: [] };
  const counts = new Map<PlanKind, number>();
  const skuOf = (raw: string) => { const sku = valueId(raw, "SKU"); return stockSkus.has(sku) ? sku : fail(`${sku} stok kesiminde bulunamadı.`); };
  for (const file of files) {
    let rows: string[][];
    try { rows = readCsv(file.csv, { maxBytes: planFileLimit(file.kind), maxRecords: file.kind === "demand" ? maxDemandRows : 4_000 }); }
    catch (error) { return fail(`${file.name}: ${(error as Error).message}`); }
    const [head, ...data] = rows, columns = planHeaders[file.kind];
    if (!head || head.length !== columns.length || !columns.every((col, i) => head[i] === col)) return fail(`${file.name}: Sütun sırası ${planNames[file.kind]} şablonuyla aynı olmalı.`);
    if (file.kind === "demand" && data.length === 0) return fail(`${file.name}: En az bir talep kaydı girin.`);
    const seen = new Set<string>();
    function unique(key: string) { if (seen.has(key)) fail("Aynı kayıt bu dosyada ikinci kez kullanılamaz."); seen.add(key); }
    for (const [index, row] of data.entries()) {
      try {
        if (row.length !== columns.length) fail(`Her kayıt ${columns.length} sütun içermeli.`);
        if (file.kind === "demand") {
          const [date, sku, units, availability] = row;
          const day = valueDate(date), product = skuOf(sku);
          if (day > asOf) fail("Talep, seçili stok kesiminden sonra olamaz.");
          if (availability !== "observed" && availability !== "censored") fail("availability: observed veya censored olmalı.");
          unique(`${product}:${day}`);
          inputs.demand.push({ date: day, sku: product, units: quantity(units, 0, 100_000), observed: availability === "observed" } satisfies Demand);
        } else if (file.kind === "incoming") {
          const [order, line, rawSku, eta, units] = row;
          const orderId = valueId(order, "Satın alma no"), lineId = valueId(line, "Satın alma kalemi"), sku = skuOf(rawSku);
          unique(`${orderId}:${lineId}`);
          inputs.incoming.push({ orderId, lineId, sku, eta: valueDate(eta), units: quantity(units, 1, 999_999) } satisfies Incoming);
        } else {
          const [rawSku, pack, minimum] = row;
          const sku = skuOf(rawSku);
          unique(sku);
          inputs.policy.push({ sku, pack: quantity(pack, 1, 9_999), minimum: quantity(minimum, 1, 999_999) } satisfies OrderPolicy);
        }
      } catch (error) { return fail(`${file.name} · kayıt ${index + 2}: ${(error as Error).message}`); }
    }
    counts.set(file.kind, data.length);
  }
  inputs.demand.sort((a, b) => compareText(`${a.sku}:${a.date}`, `${b.sku}:${b.date}`));
  inputs.incoming.sort((a, b) => compareText(`${a.sku}:${a.eta}:${a.orderId}:${a.lineId}`, `${b.sku}:${b.eta}:${b.orderId}:${b.lineId}`));
  inputs.policy.sort((a, b) => compareText(a.sku, b.sku));
  return { inputs, files, counts };
}
