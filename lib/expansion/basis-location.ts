import { channels, type Channel } from "../commerce";
import { decisionHref, periodDays, type DecisionBoundary } from "../decision/location";
import { growthHref } from "../growth/query";
import type { LedgerScope } from "../ledger/contracts";
import { identifierPattern, isLedgerDate, maxLedgerEvents } from "../ledger/model";
import { OrderReadError } from "../ledger/orders";

export const marketBasisDays = 90;
export const workspaceIdPattern = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
export const basisOrigins = ["portfolio", "decision"] as const;
export type BasisOrigin = (typeof basisOrigins)[number];
export type BasisPin = { origin: BasisOrigin; sku: string; scope: LedgerScope & { channel: Channel } };
export type BasisLocation = { boundary: DecisionBoundary; pin: BasisPin };
export type BasisContext = { mode: "manual" | "invalid" | "loading" | "mismatch" } | { mode: "linked"; location: BasisLocation };
const keys = ["basis", "version", "from", "to", "channel", "sku"] as const;
const invalid = () => new OrderReadError(400, "Maliyet köprüsü için tek SKU, kanal, sürüm ve en çok 90 günlük sabit kesim gerekli.");
export const expansionPath = "/pazar-acilimi";

export function marketPin(origin: BasisOrigin, scope: LedgerScope, sku: string): BasisPin | null {
  if (!basisOrigins.includes(origin) || !identifierPattern.test(sku) || !channels.includes(scope.channel as Channel)
    || !Number.isSafeInteger(scope.version) || scope.version < 1 || scope.version > maxLedgerEvents
    || !isLedgerDate(scope.from) || !isLedgerDate(scope.to) || scope.to < scope.from || periodDays(scope) > marketBasisDays) return null;
  return { origin, sku, scope: { ...scope, channel: scope.channel as Channel } };
}
export function basisParams({ origin, sku, scope }: BasisPin) {
  return new URLSearchParams({ basis: origin, version: String(scope.version), from: scope.from, to: scope.to, channel: scope.channel, sku });
}
export function readBasisPin(query: URLSearchParams) {
  if ([...query.keys()].length !== keys.length || keys.some((key) => query.getAll(key).length !== 1)) throw invalid();
  const raw = query.get("version")!;
  if (!/^[1-9]\d{0,4}$/.test(raw)) throw invalid();
  const pin = marketPin(query.get("basis")! as BasisOrigin, { version: Number(raw), from: query.get("from")!, to: query.get("to")!, channel: query.get("channel")! as Channel }, query.get("sku")!);
  if (!pin) throw invalid();
  return pin;
}
export function expansionHref(pin: BasisPin, boundary: DecisionBoundary) {
  const q = basisParams(pin);
  if (boundary.workspace) q.set("workspace", boundary.workspace);
  else q.set("demo", "1");
  return `${expansionPath}?${q}`;
}
export function basisContext(query: URLSearchParams, active: string | undefined, checked: boolean): BasisContext {
  if (!query.size) return { mode: "manual" };
  const workspace = query.get("workspace"), demo = query.get("demo");
  if (query.getAll("workspace").length > 1 || query.getAll("demo").length > 1
    || (workspace !== null && (demo !== null || !workspaceIdPattern.test(workspace)))
    || (workspace === null && demo !== "1")) return { mode: "invalid" };
  const rest = new URLSearchParams(query); rest.delete("workspace"); rest.delete("demo");
  try {
    const pin = readBasisPin(rest);
    if (workspace !== null && !checked) return { mode: "loading" };
    if (workspace !== null && workspace !== active) return { mode: "mismatch" };
    return { mode: "linked", location: { pin, boundary: workspace ? { workspace } : { demo: true } } };
  } catch { return { mode: "invalid" }; }
}
export function basisSourceHref(pin: BasisPin, boundary: DecisionBoundary) {
  const { scope, sku, origin } = pin, focus = { sku, channel: scope.channel };
  return origin === "decision" ? decisionHref({ ...boundary, scope, focus }) : `${growthHref("portfolio", boundary, { scope, sku: focus })}#portfoy-dayanak`;
}
export function basisRepairHref(pin: BasisPin, boundary: DecisionBoundary) {
  // The demo product decisions and the demo growth desks are separate ledgers.
  return pin.origin === "portfolio" || boundary.workspace ? growthHref("costs", boundary, { scope: pin.scope, q: pin.sku, status: "all" }) : basisSourceHref(pin, boundary);
}
export const linkedExamplePin = marketPin("portfolio", { version: 2, from: "2026-11-05", to: "2026-11-18", channel: "Trendyol" }, "SKU-G01")!;
export const linkedExampleHref = expansionHref(linkedExamplePin, { demo: true });
