import { growthSampleBook, growthSampleCut, growthSampleHead } from "../growth/sample";
import { planContext, planningOptions, type PlanTool } from "./query";
import { planningReport } from "./report";
import { planningSourceDay } from "./source";

export function readPlanningSample(tool: PlanTool, query: URLSearchParams) {
  const base = planningOptions(tool, query);
  const suggested = tool === "bundle" && !base.scope;
  const opts = suggested ? { ...base, pair: { a: "SKU-G01", b: "SKU-G02" } } : base;
  // Validate the pin before opening one of the two shared, synthetic growth books.
  const initial = planContext(opts, growthSampleHead, growthSampleCut, growthSampleCut, suggested ? "Trendyol" : "all");
  const book = growthSampleBook(initial.scope.version);
  const lastSource = planningSourceDay(book, tool, growthSampleCut, initial.scope.channel);
  const ctx = planContext(opts, growthSampleHead, lastSource, growthSampleCut, suggested ? "Trendyol" : "all");
  return planningReport(book, ctx, opts, { demo: true });
}
