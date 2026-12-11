import { addDays, channels, type Channel } from "../commerce";
import { periodDays, type SkuAnchor } from "../decision/location";
import { comparePrices, priceRules, validatePriceInput, type PriceComparison, type PriceInput } from "../decision/price";
import { identifierPattern, isLedgerDate, ledgerRules, maxLedgerEvents, type LedgerRange } from "../ledger/model";

export const trialRules = "SKU-TRIAL-TRY-1";
export const trialStates = ["draft", "tracking", "measured", "cancelled"] as const;
export type TrialState = (typeof trialStates)[number];
export const trialFilters = ["all", "due", "soon", ...trialStates] as const;
export type TrialFilter = (typeof trialFilters)[number];
export const trialActions = ["start", "note", "measure", "cancel"] as const;
export type TrialAction = (typeof trialActions)[number];
export const trialLimits = { records: 200, revisions: 40, days: 90, page: 12 } as const;
export const trialIdPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export type TrialBasis = LedgerRange & SkuAnchor & { version: number };
export type TrialWindow = LedgerRange & { review: string; days: number };
export type TrialPlan = { rules: typeof priceRules; input: PriceInput; choice: "a" | "b" };
export type FrozenModel = Omit<PriceComparison, "data">;
export function freezeModel(input: PriceInput): FrozenModel {
  const { a, b, delta } = comparePrices(input);
  return { a, b, delta };
}
export type RecordedSku = { result: number; netSales: number; sold: number; returned: number; meanPrice: number | null; costed: number; missingCost: number; movements: number };
export type TrialSeed = { title: string; hypothesis: string; basis: TrialBasis; window: TrialWindow; plan: TrialPlan };
export type TrialRecord = TrialSeed & { id: string; createdAt: string; rules: typeof trialRules; ledgerRules: typeof ledgerRules; product: string; baseline: RecordedSku; basisDigest: string; model: FrozenModel };
export type Measurement = { version: number; rules: typeof ledgerRules; assessedOn: string; sourceThrough: string; result: RecordedSku | null;
  comparison: "observed" | "basis_changed" | "no_movement" | "missing_cost"; delta: number | null };
export type TrialEvent = { revision: number; action: "create" | TrialAction; status: TrialState; note: string; at: string; measurement: Measurement | null };
export type TrialEntry = { id: string; title: string; product: string; channel: Channel; sku: string; window: TrialWindow; status: TrialState; revision: number; createdAt: string };
export type TrialDetail = { record: Omit<TrialRecord, "basisDigest">; events: TrialEvent[]; status: TrialState; revision: number; asOf: string; review: TrialReview | null };
export type TrialReview = { state: "window_open" } | { state: "source_short"; through: string | null; version: number } | { state: "ready"; preview: Measurement };
export type TrialCommand = { trial: string; requestId: string; revision: number; action: TrialAction; note: string } & ({ action: Exclude<TrialAction, "measure"> } | { action: "measure"; expectedVersion: number; confirmCoverage: true });

export const trialTransitions: Record<TrialState, readonly TrialAction[]> = {
  draft: ["start", "note", "cancel"], tracking: ["note", "measure", "cancel"], measured: [], cancelled: [],
};
export const nextTrialState = (state: TrialState, action: TrialAction): TrialState => action === "note" ? state : action === "start" ? "tracking" : action === "measure" ? "measured" : "cancelled";

export class TrialError extends Error {
  constructor(readonly status: 400 | 404 | 409, message: string) { super(message); this.name = "TrialError"; }
}
export const trialInputError = (message: string): never => { throw new TrialError(400, message); };
function object(raw: unknown, keys: readonly string[], message: string) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw) || Object.keys(raw).length !== keys.length || keys.some((key) => !Object.hasOwn(raw, key))) return trialInputError(message);
  return raw as Record<string, unknown>;
}
function text(raw: unknown, min: number, max: number, label: string, multiline = false) {
  const value = typeof raw === "string" ? raw.trim().normalize("NFC").replaceAll("\r\n", "\n") : "";
  if ([...value].length < min || [...value].length > max || /[\p{Cc}\p{Cf}\p{Cs}]/u.test(multiline ? value.replaceAll("\n", "") : value))
    return trialInputError(`${label} ${min}–${max} karakter olmalı.`);
  return value;
}
export function trialId(id: unknown) {
  if (typeof id !== "string" || !trialIdPattern.test(id)) return trialInputError("Geçerli bir karar veya işlem kimliği gerekli.");
  return id.toLowerCase();
}
function version(raw: unknown) {
  if (typeof raw !== "number" || !Number.isInteger(raw) || raw < 1 || raw > maxLedgerEvents) return trialInputError("Geçerli bir defter sürümü gerekli.");
  return raw;
}
export function trialWindow(basis: LedgerRange, start: string): TrialWindow {
  if (!isLedgerDate(basis.from) || !isLedgerDate(basis.to) || basis.from > basis.to || !isLedgerDate(start) || start <= basis.to)
    return trialInputError("Takip başlangıcı, sıralı ve geçerli taban döneminden sonra olmalı.");
  const days = periodDays(basis);
  if (days > trialLimits.days) return trialInputError(`Karar takibi en çok ${trialLimits.days} günlük eşit dönemleri destekler.`);
  const review = addDays(start, days);
  if (!isLedgerDate(review)) return trialInputError("Takip ve inceleme tarihleri 2000–2099 içinde olmalı.");
  return { from: start, to: addDays(review, -1), review, days };
}
export function readTrialSeed(raw: unknown): TrialSeed & { requestId: string } {
  const r = object(raw, ["action", "requestId", "title", "hypothesis", "basis", "start", "plan"], "Karar taslağı alanları eksik veya fazladan.");
  if (r.action !== "create") return trialInputError("Geçerli bir karar taslağı gerekli.");
  const b = object(r.basis, ["version", "from", "to", "sku", "channel"], "Sabit SKU, kanal, sürüm ve dönem gerekli.");
  const p = object(r.plan, ["rules", "input", "choice"], "Geçerli fiyat planı gerekli.");
  if (typeof b.sku !== "string" || !identifierPattern.test(b.sku) || !channels.includes(b.channel as Channel) || typeof b.from !== "string" || typeof b.to !== "string" || typeof r.start !== "string")
    return trialInputError("Sabit SKU, kanal, sürüm ve dönem gerekli.");
  if (p.rules !== priceRules || (p.choice !== "a" && p.choice !== "b")) return trialInputError("Fiyat planı veya kural sürümü desteklenmiyor.");
  let input: PriceInput;
  try { input = validatePriceInput(p.input); }
  catch (e) { return trialInputError(e instanceof Error ? e.message : "Fiyat varsayımları geçersiz."); }
  if (p.choice === "b" && !input.b) return trialInputError("Takibe alınacak Plan B hesaplanmamış.");
  const basis = { version: version(b.version), from: b.from, to: b.to, sku: b.sku, channel: b.channel as Channel };
  return { requestId: trialId(r.requestId), title: text(r.title, 4, 84, "Karar adı"), hypothesis: text(r.hypothesis, 8, 600, "Hipotez", true), basis,
    window: trialWindow(basis, r.start), plan: { rules: priceRules, input, choice: p.choice } };
}
export function readTrialCommand(raw: Record<string, unknown>): TrialCommand {
  const action = raw.action as TrialAction;
  if (!trialActions.includes(action)) return trialInputError("Geçerli bir karar hareketi seçin.");
  const r = object(raw, ["trial", "requestId", "revision", "action", "note", ...(action === "measure" ? ["expectedVersion", "confirmCoverage"] : [])], "Karar hareketi alanları eksik veya fazladan.");
  if (typeof r.revision !== "number" || !Number.isInteger(r.revision) || r.revision < 1 || r.revision > trialLimits.revisions) return trialInputError("Geçerli bir karar revizyonu gerekli.");
  const base = { trial: trialId(r.trial), requestId: trialId(r.requestId), revision: r.revision, note: text(r.note, 4, 600, "İşlem notu", true) };
  if (action !== "measure") return { ...base, action };
  if (r.confirmCoverage !== true) return trialInputError("Kayıt kapsamını incelediğinizi açıkça onaylayın.");
  return { ...base, action, expectedVersion: version(r.expectedVersion), confirmCoverage: true };
}
