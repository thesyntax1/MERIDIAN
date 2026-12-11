import { addDays, channels, type Channel } from "../commerce";
import { earlierPeriod, firstLedgerDay, periodDays, type DecisionBoundary, type SkuAnchor } from "../decision/location";
import { checkGrowthScope, growthDays } from "../growth/query";
import type { LedgerScope } from "../ledger/contracts";
import { chargeCategories, identifierPattern, isLedgerDate, type ChargeCategory, type LedgerRange } from "../ledger/model";
import { OrderReadError } from "../ledger/orders";
import { planNumber } from "../planning/query";

export const controlRules = "KONTROL-TRY-1";
export const controlDays = growthDays;
export const controlPaths = { close: "/kapanis-kontrolu", expenses: "/gider-atlasi", bridge: "/satis-koprusu", pulse: "/maliyet-nabzi" } as const;
export type ControlTool = keyof typeof controlPaths;
export const controlTools = Object.keys(controlPaths) as ControlTool[];
export const expenseLinks = ["all", "linked", "unassigned", "cash_only"] as const;
export const expenseSorts = ["amount", "date"] as const;
export const bridgeFilters = ["all", "both", "entered", "exited"] as const;
export const pulseFilters = ["all", "rise", "fall", "stable", "review", "unpaired"] as const;
export const closeFilters = ["all", "review", "consistent"] as const;
export const pulseAges = [0, 2, 7, 14] as const;
export type ExpenseLink = typeof expenseLinks[number];
export type ExpenseSort = typeof expenseSorts[number];
export type BridgeFilter = typeof bridgeFilters[number];
export type PulseFilter = typeof pulseFilters[number];
export type CloseFilter = typeof closeFilters[number];
export type PulseAge = typeof pulseAges[number];
export type BatchAnchor = { id: string; channel: Channel };
export type ControlPath = { scope?: LedgerScope; q?: string; page?: number; proofPage?: number; openPage?: number; sku?: SkuAnchor | null; batch?: BatchAnchor | null;
  category?: ChargeCategory | "all"; link?: ExpenseLink; sort?: ExpenseSort; bridgeFilter?: BridgeFilter; pulseFilter?: PulseFilter; closeFilter?: CloseFilter;
  through?: string; age?: PulseAge };
const pins = ["version", "from", "to", "channel"];
const keys = { close: ["state", "batch", "batchChannel", "proofPage", "openPage"], expenses: ["category", "link", "sort"], bridge: ["state", "sku", "skuChannel", "proofPage"],
  pulse: ["state", "sku", "skuChannel", "proofPage", "through", "age"] } as const;
const bad = (message: string): never => { throw new OrderReadError(400, message); };
function choice<T extends string>(value: string, choices: readonly T[], label: string): T {
  if (!choices.includes(value as T)) return bad(`Geçerli bir ${label} seçin.`);
  return value as T;
}
export function checkControlScope(tool: ControlTool, scope: LedgerScope, through?: string, today?: string) {
  const result = checkGrowthScope(scope);
  if (today && scope.to > today) return bad("İşlem dönemi İstanbul gününden ileri olamaz.");
  if (tool === "pulse" && (!through || !isLedgerDate(through) || through < scope.to || periodDays({ from: scope.to, to: through }) > 91 || (today && through > today)))
    return bad("Maliyet gözlem kesimi dönem sonu ile sonraki 90 gün içinde ve bugün veya öncesinde olmalı.");
  return result;
}
export function controlOptions(tool: ControlTool, query: URLSearchParams) {
  const allowed = [...pins, "q", "page", "format", ...keys[tool]];
  for (const key of query.keys()) if (!allowed.includes(key) || query.getAll(key).length !== 1) return bad("Geçersiz veya tekrarlı kontrol filtresi.");
  const pinned = pins.every((key) => query.has(key));
  if (!pinned && query.size) return bad("Filtre ve CSV için sürümü, kanalı ve iki tarihi birlikte sabitleyin.");
  const scope = pinned ? checkGrowthScope({ version: planNumber(query.get("version")!, "defter sürümü"), from: query.get("from"), to: query.get("to"), channel: query.get("channel") }) : undefined;
  const format = choice(query.get("format") ?? "json", ["json", "csv"] as const, "rapor biçimi");
  const q = (query.get("q") ?? "").trim().normalize("NFC");
  if ([...q].length > 80 || /[\p{Cc}\p{Cf}\p{Cs}]/u.test(q)) return bad("Arama en fazla 80 karakter olabilir ve kontrol karakteri içeremez.");
  const page = planNumber(query.get("page") ?? "1", "sayfa"), proofPage = planNumber(query.get("proofPage") ?? "1", "dayanak sayfası"), openPage = planNumber(query.get("openPage") ?? "1", "açık kaynak sayfası");
  const through = query.get("through") ?? (tool === "pulse" ? scope?.to : undefined), rawAge = choice(query.get("age") ?? "2", ["0", "2", "7", "14"] as const, "maliyet gözlem yaşı");
  if (scope) checkControlScope(tool, scope, through);
  function anchor(idName: string, channelName: string) {
    const id = query.get(idName), raw = query.get(channelName) as Channel | null;
    if (id === null && raw === null) return null;
    if (!id || !identifierPattern.test(id) || !raw || !channels.includes(raw) || (scope?.channel !== "all" && scope?.channel !== raw))
      return bad("Dayanak için seçili kapsama ait geçerli kimlik ve kanal gerekli.");
    return { id, channel: raw };
  }
  const a = anchor("sku", "skuChannel"), batch = anchor("batch", "batchChannel"), sku = a && { sku: a.id, channel: a.channel };
  if (query.has("proofPage") && !sku && !batch) return bad("Dayanak sayfası için bir SKU veya hakediş seçin.");
  return { tool, scope, format, q, page, proofPage, openPage, through, age: Number(rawAge) as PulseAge, sku, batch,
    category: choice(query.get("category") ?? "all", ["all", ...chargeCategories] as const, "gider türü"), link: choice(query.get("link") ?? "all", expenseLinks, "gider bağlantısı"),
    sort: choice(query.get("sort") ?? "amount", expenseSorts, "gider sırası"), bridgeFilter: choice(tool === "bridge" ? query.get("state") ?? "all" : "all", bridgeFilters, "satış durumu"),
    pulseFilter: choice(tool === "pulse" ? query.get("state") ?? "all" : "all", pulseFilters, "maliyet durumu"), closeFilter: choice(tool === "close" ? query.get("state") ?? "all" : "all", closeFilters, "hakediş durumu") } as const;
}
export type ControlOptions = ReturnType<typeof controlOptions>;
export type ControlContext = { scope: LedgerScope; first: LedgerRange | null; through: string; today: string; latest: string | null; head: number; pinned: boolean; rules: typeof controlRules };
export function controlContext(opts: ControlOptions, head: number, latest: string | null, today: string): ControlContext {
  if (opts.scope && opts.scope.version > head) throw new OrderReadError(404, "Bu defter sürümü bulunamadı.");
  const to = latest ?? today, start = addDays(to, -6);
  const scope = opts.scope ?? { version: head, channel: "all", from: start < firstLedgerDay ? firstLedgerDay : start, to };
  // An unpinned cost view can observe newer COGS without moving its last-sale cohort.
  const liveThrough = opts.tool === "pulse" && !opts.scope ? [addDays(scope.to, 90), today].sort()[0] : scope.to;
  const through = opts.through ?? liveThrough;
  if (head > 0) checkControlScope(opts.tool, scope, through, today);
  return { scope, first: earlierPeriod(scope), through, today, latest, head, pinned: !!opts.scope, rules: controlRules };
}
export function controlParams(tool: ControlTool, path: ControlPath = {}) {
  const { scope, q, page, proofPage, openPage, category, link, sort, bridgeFilter, pulseFilter, closeFilter, through, age, sku, batch } = path;
  if (!scope?.version) return new URLSearchParams();
  const p = new URLSearchParams({ ...scope, version: String(scope.version) });
  if (q) p.set("q", q);
  if ((page ?? 1) > 1) p.set("page", String(page));
  if (tool === "expenses") {
    if (category && category !== "all") p.set("category", category);
    if (link && link !== "all") p.set("link", link);
    if (sort && sort !== "amount") p.set("sort", sort);
  } else if (tool === "close") {
    if (closeFilter && closeFilter !== "all") p.set("state", closeFilter);
    if ((openPage ?? 1) > 1) p.set("openPage", String(openPage));
    if (batch) { p.set("batch", batch.id); p.set("batchChannel", batch.channel); }
  } else {
    const state = tool === "bridge" ? bridgeFilter : pulseFilter;
    if (state && state !== "all") p.set("state", state);
    if (sku) { p.set("sku", sku.sku); p.set("skuChannel", sku.channel); }
    if (tool === "pulse") { p.set("through", through ?? scope.to); if (age !== undefined && age !== 2) p.set("age", String(age)); }
  }
  if (((tool === "close" && batch) || ((tool === "bridge" || tool === "pulse") && sku)) && (proofPage ?? 1) > 1) p.set("proofPage", String(proofPage));
  return p;
}
export function controlHref(tool: ControlTool, boundary?: DecisionBoundary, path?: ControlPath) {
  const p = controlParams(tool, path);
  if (boundary?.workspace) p.set("workspace", boundary.workspace);
  else if (boundary?.demo) p.set("demo", "1");
  return `${controlPaths[tool]}${p.size ? `?${p}` : ""}`;
}
