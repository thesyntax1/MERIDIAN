import type { LedgerScope } from "./contracts";
import { auditLanes, type AuditLane, type AuditBaseline, type AuditItem } from "./audit";
import { isLedgerDate, maxLedgerEvents, type LedgerRange } from "./model";
import { OrderReadError, orderReadOptions, orderScope } from "./orders";
import { ledgerHref } from "./order-links";

export type AuditBoundary = { workspace?: string; demo?: boolean };
const keys = ["version", "from", "to", "channel", "lane", "page", "before", "beforeVersion", "followPage", "format"];
const fail = (message: string): never => { throw new OrderReadError(400, message); };
export function auditOptions(q: URLSearchParams) {
  for (const key of q.keys()) if (!keys.includes(key) || q.getAll(key).length !== 1) fail("Geçersiz veya tekrarlı denetim filtresi.");
  const common = orderReadOptions(q);
  const lane = (q.get("lane") ?? "all") as AuditLane | "all";
  if (lane !== "all" && !auditLanes.includes(lane)) fail("Geçerli bir inceleme türü seçin.");
  const format = q.get("format") ?? "json";
  if (format !== "json" && format !== "csv") fail("Geçerli bir rapor biçimi seçin.");
  const before = q.get("before"), beforeVersion = q.get("beforeVersion");
  const pinned = common.version !== null && common.from && common.to && q.has("channel");
  const scoped = ["version", "from", "to", "channel"].some((key) => q.has(key));
  if ((scoped || before !== null || beforeVersion !== null || format === "csv") && !pinned) fail("Defter sürümü, dönem ve kanalı birlikte sabitleyin.");
  let baseline: AuditBaseline | null = null;
  if (before !== null || beforeVersion !== null) {
    if (!before || !isLedgerDate(before) || !beforeVersion || !/^[1-9]\d{0,4}$/.test(beforeVersion) || Number(beforeVersion) > maxLedgerEvents) return fail("İlk kesim için geçerli tarih ve defter sürümü seçin.");
    baseline = { to: before, version: Number(beforeVersion) };
  }
  const followPage = q.get("followPage") ?? "1";
  if (q.has("followPage") && !baseline) fail("Tahsilat takibi için önce ilk kesimi seçin.");
  if (!/^[1-9]\d{0,4}$/.test(followPage) || Number(followPage) > maxLedgerEvents) fail("Geçerli bir tahsilat takip sayfası seçin.");
  return { common, lane, baseline, format, page: common.page, followPage: Number(followPage) };
}

export function auditScope(opts: ReturnType<typeof auditOptions>, head: number, bounds: LedgerRange) {
  const scope = orderScope(opts.common, head, bounds);
  if (opts.baseline && (opts.baseline.version > scope.version || opts.baseline.to < scope.from || opts.baseline.to >= scope.to)) fail("İlk kesim, seçili dönem içinde ve son kesimden önce olmalı; sürümü daha yeni olamaz.");
  return scope;
}

type Location = AuditBoundary & { scope?: LedgerScope; lane?: AuditLane | "all"; baseline?: AuditBaseline | null; page?: number; followPage?: number };
export function auditParams({ scope, lane, baseline, page, followPage }: Location) {
  return new URLSearchParams({ ...(scope ? { ...scope, version: String(scope.version) } : {}), ...(lane && lane !== "all" ? { lane } : {}),
    ...(baseline ? { before: baseline.to, beforeVersion: String(baseline.version) } : {}),
    ...(page && page > 1 ? { page: String(page) } : {}), ...(followPage && followPage > 1 ? { followPage: String(followPage) } : {}) });
}
export function auditHref(options: Location = {}) {
  const params = auditParams(options);
  if (options.workspace) params.set("workspace", options.workspace);
  else if (options.demo) params.set("demo", "1");
  return `/kar-denetimi${params.size ? `?${params}` : ""}`;
}

export function auditMode(q: Pick<URLSearchParams, "get" | "getAll" | "has">, active: string | undefined, checked: boolean) {
  const workspace = q.get("workspace"), demo = q.get("demo");
  if (q.has("format") || ["workspace", "demo"].some((k) => q.getAll(k).length > 1) || workspace === ""
    || (demo !== null && (demo !== "1" || workspace !== null)) || (workspace === null && demo === null && keys.some((key) => q.has(key)))) return "invalid";
  if (!checked) return "loading";
  if (workspace !== null && workspace !== active) return "mismatch";
  return demo === "1" || !active ? "demo" : "private";
}

export function auditEvidenceHref(scope: LedgerScope, boundary: AuditBoundary, item: Pick<AuditItem, "id" | "channel" | "target">) {
  if (item.target === "batch") return ledgerHref(scope, boundary, { id: item.id, channel: item.channel });
  return `${ledgerHref({ ...scope, channel: item.channel }, boundary)}&${new URLSearchParams({ sku: item.id })}`;
}

export const auditFilename = (scope: LedgerScope, { demo }: AuditBoundary) => `meridian-kar-denetimi-${demo ? "ornek-" : ""}v${scope.version}-${scope.to}.csv`;
