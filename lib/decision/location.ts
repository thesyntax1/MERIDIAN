import { addDays, channels, type Channel } from "../commerce";
import type { LedgerScope } from "../ledger/contracts";
import { identifierPattern, isLedgerDate, type LedgerRange } from "../ledger/model";
import { OrderReadError, orderReadOptions, orderScope } from "../ledger/orders";
import { ledgerHref } from "../ledger/order-links";

export type DecisionBoundary = { workspace: string; demo?: never } | { demo: true; workspace?: never };
export type SkuAnchor = { sku: string; channel: Channel };
const dateKeys = ["version", "from", "to", "channel"];
const options = [...dateKeys, "q", "page", "sku", "skuChannel"];
const invalid = (message: string): never => { throw new OrderReadError(400, message); };
const dayMs = 86_400_000;
export const firstLedgerDay = "2000-01-01";
export const lastLedgerDay = "2099-12-31";
export const periodDays = ({ from, to }: LedgerRange) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / dayMs) + 1;
export function earlierPeriod(range: LedgerRange): LedgerRange | null {
  const from = addDays(range.from, -periodDays(range));
  return isLedgerDate(from) ? { from, to: addDays(range.from, -1) } : null;
}
export function decisionOptions(search: URLSearchParams) {
  for (const key of search.keys()) if (!options.includes(key) || search.getAll(key).length !== 1) invalid("Geçersiz veya tekrarlı ürün filtresi.");
  const rest = new URLSearchParams(search); rest.delete("q");
  const common = orderReadOptions(rest);
  const pinned = dateKeys.every((key) => search.has(key));
  if (!pinned && (dateKeys.some((key) => search.has(key)) || options.slice(4).some((key) => search.has(key))))
    invalid("Ürün seçimi ve filtreler için defter sürümünü, iki tarihi ve kanalı birlikte sabitleyin.");
  const q = (search.get("q") ?? "").trim().normalize("NFC");
  if ([...q].length > 100 || /[\p{Cc}\p{Cf}\p{Cs}]/u.test(q)) invalid("Arama 100 karakteri aşamaz ve kontrol karakteri içeremez.");
  const sku = search.get("sku"), channel = search.get("skuChannel") as Channel | null;
  let focus: SkuAnchor | null = null;
  if (sku !== null || channel !== null) {
    if (!sku || !identifierPattern.test(sku) || !channel || !channels.includes(channel) || !common.version || (common.channel !== "all" && common.channel !== channel))
      return invalid("SKU ve ürün kanalını geçerli ve sabit bir defter kesiminden seçin.");
    focus = { sku, channel };
  }
  return { common, focus, q, pinned, page: common.page };
}
export type DecisionOptions = ReturnType<typeof decisionOptions>;
export function decisionScope(opts: DecisionOptions, head: number, lastDate: string) {
  const seven = addDays(lastDate, -6);
  return orderScope(opts.common, head, { from: seven < firstLedgerDay ? firstLedgerDay : seven, to: lastDate });
}

type PathOptions = { scope?: LedgerScope; focus?: SkuAnchor | null; q?: string; page?: number };
export function decisionHref(options: PathOptions & { workspace?: string; demo?: boolean } = {}) {
  const { scope, focus, q, page, workspace, demo } = options;
  const params = new URLSearchParams({ ...(workspace ? { workspace } : demo ? { demo: "1" } : {}),
    ...(scope ? { version: String(scope.version), from: scope.from, to: scope.to, channel: scope.channel } : {}), ...(focus ? { sku: focus.sku, skuChannel: focus.channel } : {}),
    ...(q ? { q } : {}), ...(page && page > 1 ? { page: String(page) } : {}) });
  return `/urun-kararlari${params.size ? `?${params}` : ""}`;
}
export function decisionMode(query: Pick<URLSearchParams, "get" | "getAll" | "has">, workspace: string | undefined, ready: boolean) {
  const bound = query.get("workspace"), demo = query.get("demo");
  if (query.getAll("workspace").length > 1 || query.getAll("demo").length > 1 || bound === "" || (demo !== null && (bound !== null || demo !== "1"))
    || (!bound && !demo && options.some((key) => query.has(key)))) return "invalid";
  if (!ready) return "loading";
  if (bound && bound !== workspace) return "mismatch";
  return demo === "1" || !workspace ? "demo" : "private";
}
export const skuEvidenceHref = ({ version, from, to }: LedgerScope, boundary: DecisionBoundary, focus: SkuAnchor) =>
  `${ledgerHref({ version, from, to, channel: focus.channel }, boundary)}&${new URLSearchParams({ sku: focus.sku })}`;
export const exampleDecisionScope: LedgerScope = { version: 1, channel: "all", from: "2026-11-12", to: "2026-11-18" };
export const exampleDecisionSku: SkuAnchor = { sku: "SKU-T01", channel: "Trendyol" };
export const exampleDecisionHref = decisionHref({ demo: true, scope: exampleDecisionScope, focus: exampleDecisionSku });
