import { addDays, channels, type Channel, type ChannelFilter } from "../commerce";
import { firstLedgerDay, periodDays, type DecisionBoundary, type SkuAnchor } from "../decision/location";
import type { LedgerScope } from "../ledger/contracts";
import { compareText, identifierPattern, isLedgerDate, maxLedgerEvents } from "../ledger/model";
import { OrderReadError } from "../ledger/orders";

export const growthRules = "GROWTH-TRY-1";
export const growthDays = 90;
export const growthPaths = { portfolio: "/urun-portfoyu", baskets: "/sepet-laboratuvari", costs: "/maliyet-tamamlama" } as const;
export type GrowthTool = keyof typeof growthPaths;
export const growthTools = Object.keys(growthPaths) as GrowthTool[];
export const segments = ["all", "A", "B", "C", "none"] as const;
export const portfolioSorts = ["sales", "result", "units"] as const;
export const basketSorts = ["count", "lift"] as const;
export const supportThresholds = [2, 3, 5, 10] as const;
export const costStatuses = ["missing", "after", "costed", "all"] as const;
export type Segment = (typeof segments)[number];
export type PortfolioSort = (typeof portfolioSorts)[number];
export type BasketSort = (typeof basketSorts)[number];
export type Support = (typeof supportThresholds)[number];
export type CostStatus = (typeof costStatuses)[number];
export type PairKey = { left: string; right: string; channel: Channel };
export type GrowthPath = {
  scope?: LedgerScope; q?: string; page?: number; proofPage?: number;
  segment?: Segment; portfolioSort?: PortfolioSort; sku?: SkuAnchor | null;
  minimum?: Support; basketSort?: BasketSort; pair?: PairKey | null; status?: CostStatus;
};
const pins = ["version", "from", "to", "channel"] as const;
const tools: Record<GrowthTool, readonly string[]> = {
  portfolio: ["segment", "sort", "sku", "skuChannel", "proofPage"],
  baskets: ["min", "sort", "left", "right", "pairChannel", "proofPage"],
  costs: ["status"],
};
export const badGrowth = (text: string): never => { throw new OrderReadError(400, text); };
const integer = (s: string, label: string) => {
  if (!/^[1-9]\d{0,4}$/.test(s) || Number(s) > maxLedgerEvents) return badGrowth(`${label} için geçerli bir sayı seçin.`);
  return Number(s);
};
function choice<T extends string>(raw: string, values: readonly T[], label: string): T {
  if (!values.includes(raw as T)) return badGrowth(`Geçerli bir ${label} seçin.`);
  return raw as T;
}
export function checkGrowthScope(value: { version: unknown; from: unknown; to: unknown; channel: unknown }): LedgerScope {
  const { version, from, to, channel } = value;
  if (typeof version !== "number" || !Number.isSafeInteger(version) || version < 1 || version > maxLedgerEvents) return badGrowth("Geçerli bir defter sürümü seçin.");
  if (typeof from !== "string" || typeof to !== "string" || !isLedgerDate(from) || !isLedgerDate(to) || to < from || periodDays({ from, to }) > growthDays)
    return badGrowth(`Sıralı ve en çok ${growthDays} günlük bir dönem seçin.`);
  if (typeof channel !== "string" || (channel !== "all" && !channels.includes(channel as Channel))) return badGrowth("Geçerli bir kanal seçin.");
  return { version, from, to, channel: channel as ChannelFilter };
}
export function growthOptions(tool: GrowthTool, search: URLSearchParams) {
  const keys = [...pins, "q", "page", "format", ...tools[tool]];
  for (const key of search.keys()) if (!keys.includes(key) || search.getAll(key).length !== 1) return badGrowth("Geçersiz veya tekrarlı büyüme filtresi.");
  const pinned = pins.every((key) => search.has(key));
  if (!pinned && search.size) return badGrowth("Filtreler ve CSV için sürümü, kanalı ve iki tarihi birlikte sabitleyin.");
  const scope = pinned ? checkGrowthScope({ version: integer(search.get("version")!, "Defter sürümü"), from: search.get("from"), to: search.get("to"), channel: search.get("channel") }) : null;
  const format = choice(search.get("format") ?? "json", ["json", "csv"] as const, "rapor biçimi");
  const q = (search.get("q") ?? "").trim().normalize("NFC");
  if ([...q].length > 80 || /[\p{Cc}\p{Cf}\p{Cs}]/u.test(q)) return badGrowth("Arama en fazla 80 karakter olabilir ve kontrol karakteri içeremez.");
  const page = integer(search.get("page") ?? "1", "Sayfa"), proofPage = integer(search.get("proofPage") ?? "1", "Dayanak sayfası");
  const segment = choice(search.get("segment") ?? "all", segments, "portföy grubu");
  const portfolioSort = choice(tool === "portfolio" ? search.get("sort") ?? "sales" : "sales", portfolioSorts, "portföy sıralaması");
  const basketSort = choice(tool === "baskets" ? search.get("sort") ?? "count" : "count", basketSorts, "sepet sıralaması");
  const rawMin = search.get("min") ?? "2", minimum = Number(rawMin) as Support;
  if (String(minimum) !== rawMin || !supportThresholds.includes(minimum)) return badGrowth("Geçerli bir birlikte sipariş eşiği seçin.");
  const status = choice(search.get("status") ?? "missing", costStatuses, "maliyet durumu");
  const rawSku = search.get("sku"), skuChannel = search.get("skuChannel") as Channel | null;
  const left = search.get("left"), right = search.get("right"), pairChannel = search.get("pairChannel") as Channel | null;
  function anchorChannel(c: Channel | null): c is Channel { return !!c && channels.includes(c) && (scope?.channel === "all" || scope?.channel === c); }
  let sku: SkuAnchor | null = null, pair: PairKey | null = null;
  if (rawSku !== null || skuChannel !== null) {
    if (!rawSku || !identifierPattern.test(rawSku) || !anchorChannel(skuChannel)) return badGrowth("Ürün dayanağı için geçerli SKU ve kanal gerekli.");
    sku = { sku: rawSku, channel: skuChannel };
  }
  if (left !== null || right !== null || pairChannel !== null) {
    if (!left || !right || !identifierPattern.test(left) || !identifierPattern.test(right) || compareText(left, right) >= 0 || !anchorChannel(pairChannel))
      return badGrowth("Sepet dayanağı için aynı kanaldan iki farklı, sıralı SKU gerekli.");
    pair = { left, right, channel: pairChannel };
  }
  if (search.has("proofPage") && !sku && !pair) return badGrowth("Dayanak sayfası için bir ürün veya ürün çifti seçin.");
  return { tool, scope, format, q, page, proofPage, segment, portfolioSort, sku, basketSort, minimum, pair, status };
}
export type GrowthOptions = ReturnType<typeof growthOptions>;
export type GrowthContext = { scope: LedgerScope; head: number; bounds: { from: string; to: string }; pinned: boolean; rules: typeof growthRules };
export function growthContext(opts: GrowthOptions, head: number, bounds: GrowthContext["bounds"], cut: string): GrowthContext {
  if (opts.scope && opts.scope.version > head) throw new OrderReadError(404, "Bu defter sürümü bulunamadı.");
  const start = addDays(cut, -13);
  const scope = opts.scope ?? { from: start < firstLedgerDay ? firstLedgerDay : start, to: cut, channel: "all", version: head };
  return { scope, head, bounds, pinned: !!opts.scope, rules: growthRules };
}
export const scopeKey = (s: LedgerScope) => `${s.version}:${s.from}:${s.to}:${s.channel}`;
export function growthParams(tool: GrowthTool, options: GrowthPath = {}) {
  const { scope, q, page, proofPage, segment, portfolioSort, sku, minimum, basketSort, pair, status } = options;
  if (!scope?.version) return new URLSearchParams();
  const query = new URLSearchParams({ version: String(scope.version), from: scope.from, to: scope.to, channel: scope.channel });
  if (q) query.set("q", q);
  if ((page ?? 1) > 1) query.set("page", String(page));
  if (tool === "portfolio") {
    if (segment && segment !== "all") query.set("segment", segment);
    if (portfolioSort && portfolioSort !== "sales") query.set("sort", portfolioSort);
    if (sku) { query.set("sku", sku.sku); query.set("skuChannel", sku.channel); }
  } else if (tool === "baskets") {
    if (minimum && minimum !== 2) query.set("min", String(minimum));
    if (basketSort && basketSort !== "count") query.set("sort", basketSort);
    if (pair) { query.set("left", pair.left); query.set("right", pair.right); query.set("pairChannel", pair.channel); }
  } else if (status && status !== "missing") query.set("status", status);
  if (((tool === "portfolio" && sku) || (tool === "baskets" && pair)) && (proofPage ?? 1) > 1) query.set("proofPage", String(proofPage));
  return query;
}
export function growthHref(tool: GrowthTool, boundary?: DecisionBoundary, options?: GrowthPath) {
  const q = growthParams(tool, options);
  if (boundary?.workspace) q.set("workspace", boundary.workspace);
  else if (boundary?.demo) q.set("demo", "1");
  return `${growthPaths[tool]}${q.size ? `?${q}` : ""}`;
}
