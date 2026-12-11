import { periodDays, type DecisionBoundary } from "../decision/location";
import type { LedgerScope } from "../ledger/contracts";
import { istanbulDay } from "../purchases/model";
import { controlDays, controlPaths, type ControlContext, type ControlPath, type ControlTool } from "./query";
import type { ControlBoard } from "./report";

export function controlPath(b: ControlBoard): ControlPath {
  const base = { scope: b.scope, q: b.q, page: b.items.page };
  if (b.kind === "expenses") return { ...base, category: b.category, link: b.link, sort: b.sort };
  if (b.kind === "close") return { ...base, batch: b.selected, closeFilter: b.filter, proofPage: b.proof.page, openPage: b.openItems.page };
  if (b.kind === "bridge") return { ...base, sku: b.selected?.focus, bridgeFilter: b.filter, proofPage: b.proof.page };
  return { ...base, through: b.through, age: b.age, sku: b.selected?.focus, pulseFilter: b.filter, proofPage: b.proof.page };
}
export function controlFile(tool: ControlTool, { scope }: ControlContext, boundary: DecisionBoundary, extension: "csv" | "md" = "csv") {
  return `meridian-${controlPaths[tool].slice(1)}-${boundary.demo ? "ornek-" : ""}v${scope.version}-${scope.to}.${extension}`;
}

/** Other desks may span more days or include future-dated imports; do not hand those cuts off as valid pins. */
export const controlHandoffScope = (scope: LedgerScope) => scope.version > 0 && periodDays(scope) <= controlDays && scope.to <= istanbulDay() ? scope : undefined;
