import { addDays, channels, type Channel } from "../commerce";
import { firstLedgerDay, type DecisionBoundary } from "../decision/location";
import { checkGrowthScope, growthDays } from "../growth/query";
import type { LedgerScope } from "../ledger/contracts";
import { identifierPattern, isLedgerDate, maxLedgerEvents } from "../ledger/model";
import { OrderReadError } from "../ledger/orders";

export const planningRules = "PLAN-TRY-1";
export const planningDays = growthDays;
export const planningPaths = { rhythm: "/satis-ritmi", bundle: "/paket-planlayici", goals: "/hedef-pusulasi" } as const;
export type PlanTool = keyof typeof planningPaths;
export const planTools = Object.keys(planningPaths) as PlanTool[];
export const rhythmMetrics = ["units", "sales", "orders"] as const;
export type RhythmMetric = (typeof rhythmMetrics)[number];
export type BundlePair = { a: string; b: string };
export type PlanPath = { scope?: LedgerScope; cut?: string; day?: string | null; proofPage?: number; metric?: RhythmMetric; sku?: string | null; pair?: BundlePair | null };
const pins = ["version", "from", "to", "channel"];
const byTool = { rhythm: ["day", "proofPage", "metric", "sku"], bundle: ["a", "b", "proofPage"], goals: ["through", "day", "proofPage"] } as const;
const bad = (message: string): never => { throw new OrderReadError(400, message); };
export function planNumber(raw: string, label: string) {
  if (!/^[1-9]\d{0,4}$/.test(raw) || Number(raw) > maxLedgerEvents) return bad(`Geçerli bir ${label} seçin.`);
  return Number(raw);
}
export function planDate(day: unknown, scope: LedgerScope, last = scope.to) {
  if (typeof day !== "string" || !isLedgerDate(day) || day < scope.from || day > last) return bad("Gün, seçili işlem dönemi ve kesimin içinde olmalı.");
  return day;
}
export function checkPlan(tool: PlanTool, { scope, cut, day, sku, pair }: PlanPath) {
  if (!scope) return bad("Önce defter kesimini seçin.");
  checkGrowthScope(scope);
  if (tool === "goals") planDate(cut, scope);
  if (day !== undefined && day !== null) planDate(day, scope, cut);
  if (sku != null && (scope.channel === "all" || !identifierPattern.test(sku))) return bad("SKU’yu tek bir kanalda, geçerli ürün koduyla seçin.");
  if (pair != null && (scope.channel === "all" || !identifierPattern.test(pair.a) || !identifierPattern.test(pair.b) || pair.a === pair.b))
    return bad("Aynı kanaldan iki farklı geçerli SKU seçin.");
}
export function planningOptions(tool: PlanTool, search: URLSearchParams) {
  const allowed = [...pins, "format", ...byTool[tool]];
  for (const key of search.keys()) if (!allowed.includes(key) || search.getAll(key).length !== 1) return bad("Geçersiz veya tekrarlı planlama filtresi.");
  const pinned = pins.every((key) => search.has(key));
  if (!pinned && search.size) return bad("Filtre ve CSV için sürümü, kanalı ve iki tarihi birlikte sabitleyin.");
  const format = search.get("format") ?? "json";
  if (format !== "json" && format !== "csv") return bad("Geçerli bir rapor biçimi seçin.");
  const scope = pinned ? checkGrowthScope({ version: planNumber(search.get("version")!, "defter sürümü"), from: search.get("from"), to: search.get("to"), channel: search.get("channel") }) : undefined;
  const day = search.get("day"), cut = search.get("through") ?? undefined, sku = search.get("sku");
  const metric = (search.get("metric") ?? "units") as RhythmMetric;
  if (!rhythmMetrics.includes(metric)) return bad("Geçerli bir ritim ölçüsü seçin.");
  const a = search.get("a"), b = search.get("b"), pair = a !== null || b !== null ? { a: a ?? "", b: b ?? "" } : null;
  if (scope) checkPlan(tool, { scope, cut, day, sku, pair });
  if (search.has("proofPage") && !day && !pair) return bad("Dayanak sayfası için bir gün veya ürün çifti seçin.");
  return { tool, scope, cut, day, sku, pair, metric, format, proofPage: planNumber(search.get("proofPage") ?? "1", "dayanak sayfası") } as const;
}
export type PlanOptions = ReturnType<typeof planningOptions>;
export type PlanContext = { scope: LedgerScope; cut: string; today: string; lastSource: string | null; pinned: boolean; head: number; rules: typeof planningRules };
export function calendarMonth(day: string) {
  const from = `${day.slice(0, 7)}-01`;
  const next = new Date(`${from}T00:00:00Z`); next.setUTCMonth(next.getUTCMonth() + 1);
  return { from, to: addDays(next.toISOString().slice(0, 10), -1) };
}
export function planContext(opts: PlanOptions, head: number, lastSource: string | null, today: string, defaultChannel: Channel | "all" = "all"): PlanContext {
  if (opts.scope && opts.scope.version > head) throw new OrderReadError(404, "Bu defter sürümü bulunamadı.");
  const latest = lastSource ?? today;
  const start = addDays(latest, -13), range = opts.tool === "goals" ? calendarMonth(latest) : { from: start < firstLedgerDay ? firstLedgerDay : start, to: latest };
  const scope = opts.scope ?? { ...range, channel: defaultChannel, version: head };
  const cut = opts.tool === "goals" ? opts.cut ?? latest : scope.to;
  if (opts.tool === "goals" && cut > today) return bad("Hedef kesimi İstanbul gününden ileri olamaz.");
  return { scope, cut, today, lastSource, pinned: !!opts.scope, head, rules: planningRules };
}
export function planParams(tool: PlanTool, path: PlanPath = {}) {
  const { scope, cut, day, proofPage, metric, pair, sku } = path;
  if (!scope?.version) return new URLSearchParams();
  const p = new URLSearchParams({ version: String(scope.version), from: scope.from, to: scope.to, channel: scope.channel });
  if (tool === "goals" && cut) p.set("through", cut);
  if (tool !== "bundle" && day) p.set("day", day);
  if (tool === "rhythm" && metric && metric !== "units") p.set("metric", metric);
  if (tool === "rhythm" && sku) p.set("sku", sku);
  if (tool === "bundle" && pair) { p.set("a", pair.a); p.set("b", pair.b); }
  if ((day || pair) && (proofPage ?? 1) > 1) p.set("proofPage", String(proofPage));
  return p;
}
export function planHref(tool: PlanTool, boundary?: DecisionBoundary, path?: PlanPath) {
  const p = planParams(tool, path);
  if (boundary?.workspace) p.set("workspace", boundary.workspace);
  else if (boundary?.demo) p.set("demo", "1");
  return `${planningPaths[tool]}${p.size ? `?${p}` : ""}`;
}
