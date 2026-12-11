import { number, preciseMoney } from "../commerce";
import type { Domain, Finding, QueueFilter, QueueState, Source } from "./model";

export const caseLabels: Record<QueueState, [string, string]> = {
  open: ["Açık", "amber"], investigating: ["İnceleniyor", "blue"], waiting: ["Beklemede", "neutral"], resolved: ["Çözüldü", "green"], retired: ["Güncel kontrolde yok", "neutral"],
};
export const severityLabels: Record<Finding["severity"], [string, string]> = { critical: ["Kritik", "red"], high: ["Yüksek", "amber"], review: ["Kontrol", "neutral"] };
export const filterLabels: Record<QueueFilter, string> = { active: "Etkin bulgular", all: "Tüm durumlar", resolved: "Çözülenler", retired: "Güncel kontrolde yok" };
export const domainLabels: Record<Domain, string> = { stock: "Stok", finance: "Finans", cash: "Nakit", purchase: "Tedarik" };
export const decisionTime = new Intl.DateTimeFormat("tr-TR", { dateStyle: "medium", timeStyle: "short", timeZone: "Europe/Istanbul" });

export function sourceHref(source: Source, workspace?: string) {
  const boundary: Record<string, string> = workspace ? { workspace } : { demo: "1" };
  if (source.type === "purchaseOrder") return `/tedarik-defteri?${new URLSearchParams({ ...boundary, order: source.id, revision: String(source.revision), sku: source.sku })}`;
  if (source.type === "cashCalendar") return `/nakit-takvimi?${new URLSearchParams({ ...boundary, scenario: source.id, ...(source.date ? { date: source.date } : { tab: "evidence" }) })}`;
  if (source.type === "stockPlan") return `/stok-planlayici?${new URLSearchParams({ ...boundary, ...(source.id ? { plan: source.id } : {}), sku: source.sku })}`;
  return `/finans-defteri?${new URLSearchParams({ ...boundary, version: String(source.version), from: source.from, to: source.to, channel: source.channel,
    ...(source.type === "ledgerBatch" ? { batch: source.batch } : { tab: "profit", sku: source.sku }), })}`;
}
export function metricText(metric: Finding["metric"]) {
  if (!metric) return "Veri kontrolü";
  if (metric.unit === "money") return `${metric.value > 0 ? "+" : ""}${preciseMoney(metric.value)}`;
  return `${number(metric.value)} ${metric.unit === "units" ? "adet" : metric.unit === "days" ? "gün" : "kayıt"}`;
}
