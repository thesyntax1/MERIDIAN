import type { DecisionBoundary } from "../decision/location";
import type { TrialFilter } from "./model";

type Params = { trial?: string; filter?: TrialFilter; page?: number };
export function trialHref({ workspace, demo, trial, filter, page }: Params & { workspace?: string; demo?: boolean } = {}) {
  const q = new URLSearchParams({ ...(workspace ? { workspace } : demo ? { demo: "1" } : {}), ...(trial ? { trial } : {}),
    ...(filter && filter !== "all" ? { filter } : {}), ...(page && page > 1 ? { page: String(page) } : {}) });
  return `/karar-defteri${q.size ? `?${q}` : ""}`;
}
export function trialMode(params: Pick<URLSearchParams,"has" | "get" | "getAll">, workspace: string | undefined, ready: boolean) {
  const bound = params.get("workspace"), demo = params.get("demo");
  if (params.getAll("workspace").length > 1 || params.getAll("demo").length > 1 || params.getAll("trial").length > 1 || bound === "" || (demo !== null && (demo !== "1" || bound !== null))
    || (!bound && !demo && ["trial", "filter", "page"].some((key) => params.has(key)))) return "invalid";
  if (!ready) return "loading";
  if (bound && bound !== workspace) return "mismatch";
  return demo === "1" || !workspace ? "demo" : "private";
}
export const trialBoundary = (workspace?: string): DecisionBoundary => workspace ? { workspace } : { demo: true };
