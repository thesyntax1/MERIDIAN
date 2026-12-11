import { inPeriod, matchesChannel } from "../analysis/source";
import { channels, type Channel } from "../commerce";
import { parseCents } from "../csv";
import { mergeLedger, type LedgerBook } from "../ledger/book";
import type { LedgerScope } from "../ledger/contracts";
import { tryText } from "../ledger/export";
import { ledgerHeaders, readLedgerFile } from "../ledger/input";
import { compareText, eventKey, identifierPattern, isLedgerDate, type LedgerFile, type Sale, type StoredRow } from "../ledger/model";
import { calculateProfit, type ProfitTotals } from "../ledger/profit";
import { firstCostRows, type CostSale } from "./costs";
import { checkGrowthScope } from "./query";

export const costPlanRules = "COGS-TRY-1";
export const maxCostRows = 12;
export class CostPlanError extends Error {
  constructor(readonly status: 400 | 404 | 409, message: string) { super(message); this.name = "CostPlanError"; }
}
const invalid = (text: string): never => { throw new CostPlanError(400, text); };
const record = (raw: unknown, keys: readonly string[]) => {
  if (!raw || typeof raw !== "object" || Array.isArray(raw) || Object.keys(raw).some((key) => !keys.includes(key))) return invalid("Geçersiz maliyet taslağı alanı.");
  return raw as Record<string, unknown>;
};
type Entry = { id: string; channel: Channel; date: string; cents: number };
export type CostEntryInput = Omit<Entry, "cents"> & { amount: string };
export type CostPlanInput = { scope: LedgerScope; document: string; rows: CostEntryInput[] };
export type CostCommandInput = CostPlanInput & ({ action: "preview" } | { action: "commit"; fingerprint: string; consent: true });
export function readCostCommand(value: unknown) {
  const raw = record(value, ["action", "scope", "document", "rows", "fingerprint", "consent"]);
  const { action, document, rows, fingerprint, consent } = raw;
  if (action !== "preview" && action !== "commit") return invalid("Geçerli maliyet işlemini seçin.");
  if (action === "commit" && (consent !== true || typeof fingerprint !== "string" || !/^[0-9a-f]{64}$/.test(fingerprint))) return invalid("Maliyetleri önce doğrulayın ve kaydı açıkça onaylayın.");
  if (action === "preview" && ("fingerprint" in raw || "consent" in raw)) return invalid("Ön izleme kaydetme onayı içermez.");
  const src = record(raw.scope, ["version", "from", "to", "channel"]);
  const scope = checkGrowthScope({ version: src.version, from: src.from, to: src.to, channel: src.channel });
  if (typeof document !== "string" || !/^[A-Za-z0-9][A-Za-z0-9_.-]{0,39}$/.test(document)) return invalid("Belge referansı 1–40 harf, rakam, nokta, kısa çizgi veya alt çizgi olmalı; kişisel bilgi girmeyin.");
  if (!Array.isArray(rows) || rows.length < 1 || rows.length > maxCostRows) return invalid(`Belge başına 1–${maxCostRows} satış kalemi seçin.`);
  const seen = new Set<string>();
  const entries = rows.map((data): Entry => {
    const { id, channel, date, amount } = record(data, ["id", "channel", "date", "amount"]);
    if (typeof id !== "string" || !identifierPattern.test(id) || typeof channel !== "string" || !channels.includes(channel as Channel) || (scope.channel !== "all" && scope.channel !== channel))
      return invalid("Satış kimliği veya kanalı seçili kapsamda değil.");
    if (typeof date !== "string" || !isLedgerDate(date)) return invalid(`Geçerli gider günü seçin: ${id}.`);
    const k = eventKey("sale", channel as Channel, id);
    if (seen.has(k)) return invalid("Aynı satış kalemi taslakta yalnız bir kez bulunabilir.");
    seen.add(k);
    if (typeof amount !== "string" || amount.length > 16 || !/^\d{1,9}([.,]\d{1,2})?$/.test(amount.trim())) return invalid(`Birim değil, belgeli satır toplamını girin: ${id}. Örnek: 125,50. Belgeli sıfır için 0 yazın.`);
    return { id, channel: channel as Channel, date, cents: parseCents(amount.trim().replace(",", ".")) };
  }).sort((a, b) => compareText(a.channel, b.channel) || compareText(a.id, b.id));
  return { action, scope, document, entries, fingerprint: action === "commit" ? fingerprint as string : null };
}
export type CostCommand = ReturnType<typeof readCostCommand>;

const totals = (r: ProfitTotals) => ({ result: r.result, missing: r.missingCostLines, costed: r.costedLines, net: r.netSales });
export function prepareCosts(book: LedgerBook<StoredRow>, { scope, entries, document }: CostCommand, today: string, idOf: (s: Sale, index: number) => string) {
  const known = firstCostRows(book);
  const file = `maliyet-${document}-v${scope.version + 1}.csv`;
  const lines = entries.map(({ id, channel, date, cents }, i) => {
    const k = eventKey("sale", channel, id), row = book.byKey.get(k), e = row?.event;
    if (!row || !e || e.kind !== "sale" || !inPeriod(e.date, scope) || !matchesChannel(e, scope.channel)) throw new CostPlanError(404, "Bu satış seçili kapsamda bulunamadı.");
    if (known.has(k)) throw new CostPlanError(409, `Bu satışın defterde zaten bir maliyet kaydı var (kesim sonrasındakiler dahil): ${e.id}.`);
    if (date < e.date || date > scope.to || date > today) return invalid(`Gider günü ${e.id} için satış ile kapatılan işlem aralığı arasında ve bugün veya öncesinde olmalı.`);
    const eventId = idOf(e, i);
    if (book.byKey.has(eventKey("charge", channel, eventId))) throw new CostPlanError(409, "Yeni gider kimliği defterde kullanılmış. Finans aktarımındaki dayanağı inceleyin.");
    return { sale: { ...row, event: e } as CostSale, date, cents, eventId };
  });
  const csv = `${ledgerHeaders.charge.join(",")}\n${lines.map(({ sale: { event: e }, date, cents, eventId }) => [eventId, date, e.channel, e.id, "cogs", tryText(cents), "external"].join(",")).join("\n")}\n`;
  const upload: LedgerFile = { kind: "charge", name: file, csv };
  const merged = mergeLedger(book.rows, readLedgerFile(upload));
  const before = totals(calculateProfit(book, scope, scope.channel).totals), after = totals(calculateProfit(merged.book, scope, scope.channel).totals);
  const sum = lines.reduce((n, v) => n + v.cents, 0);
  return { upload, preview: { rules: costPlanRules, scope, document, file, lines, sum, before, after, delta: -sum || 0 } };
}
export type CostPreview = ReturnType<typeof prepareCosts>["preview"] & { fingerprint: string | null };
export type CostSaved = { version: number; file: string; count: number };
