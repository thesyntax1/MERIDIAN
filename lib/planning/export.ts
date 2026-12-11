import { spreadsheetText } from "../csv";
import type { DecisionBoundary } from "../decision/location";
import type { LedgerScope } from "../ledger/contracts";
import { ledgerRules } from "../ledger/model";
import type { BundleModel, GoalModel } from "./model";
import { planHref, planningPaths, planningRules, type PlanPath, type PlanTool } from "./query";

type Cell = string | number | null | undefined;
export function csvCell(value: Cell) { return typeof value === "string" ? spreadsheetText(value) : value ?? ""; }
// Monetary cells are calculated exclusively from validated integers; negative recorded amounts stay numeric.
export const moneyCell = (n: number | null | undefined) => n == null ? "" : (n / 100).toFixed(2);
export const decimalCell = (n: number | null | undefined) => n == null ? "" : n.toFixed(4);
export function planFilename(tool: PlanTool, scope: LedgerScope, boundary: DecisionBoundary, draft = false) {
  return `meridian-${planningPaths[tool].slice(1)}-${boundary.demo ? "ornek-" : ""}${draft ? "taslak-" : ""}v${scope.version}-${scope.to}.csv`;
}
const row = (fields: readonly Cell[]) => fields.map(csvCell).join(",");
export function modelCsv(tool: "bundle" | "goals", boundary: DecisionBoundary, path: PlanPath & { scope: LedgerScope }, model: BundleModel | GoalModel) {
  const pin = planHref(tool, boundary, { ...path, proofPage: 1, day: null });
  const { scope } = path, prefix = row([model.rules, planningRules, ledgerRules, boundary.demo ? "synthetic" : "private", scope.version, scope.from, scope.to, scope.channel]);
  const rows = ["model_rule,source_rule,ledger_rule,source_mode,version,from,to,channel,section,key,value,unit,source_path"];
  const add = (section: string, key: string, value: string | number, unit: string) => rows.push(`${prefix},${row([section, key])},${value},${row([unit, pin])}`);
  if ("input" in model) {
    for (const [key, n] of Object.entries(model.input)) {
      if (key === "fee") add("assumption", key, moneyCell(n), "percent");
      else if (["qtyA", "qtyB", "volume", "replaced"].includes(key)) add("assumption", key, n, "count");
      else add("assumption", key, moneyCell(n), "TRY");
    }
    for (const [key, n] of Object.entries({ normalContribution: model.normalContribution, contribution: model.contribution, effect: model.effect,
      cutoff: model.cutoff, floorPrice: model.floorPrice, maxDiscount: model.maxDiscount, commission: model.commission, goods: model.goods })) add("modeled", key, moneyCell(n), "TRY");
    add("modeled", "planned_new", model.plannedNew, "count"); add("modeled", "new_needed", model.newNeeded ?? "", "count");
    for (const [key, n] of Object.entries(model.sensitivity)) add("sensitivity", key, moneyCell(n), "TRY");
  } else {
    add("cutoff", "through", csvCell(path.cut), "date"); add("cutoff", "elapsed", model.elapsed, "days"); add("cutoff", "left", model.left, "days");
    add("coverage", "missing_cost_lines", model.missingCost, "count");
    for (const [key, t] of Object.entries({ net: model.net, result: model.result })) if (t) {
      add("assumption", `${key}_target`, moneyCell(t.target), "TRY"); add("recorded", key, moneyCell(t.actual), "TRY");
      for (const field of ["scheduled", "gap", "delta", "required"] as const) add("computed", `${key}_${field}`, moneyCell(t[field]), "TRY");
      add("computed", `${key}_progress`, decimalCell(t.progress), "percent");
    }
  }
  return `\uFEFF${rows.join("\r\n")}\r\n`;
}
