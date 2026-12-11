import { caseKeyPattern, opsDomains, queueFilters, type Domain, type QueueFilter } from "./model";

type Search = Pick<URLSearchParams, "get" | "getAll">;
export function queueLocation(search: Search) {
  const filter = search.get("filter") as QueueFilter | null;
  const domain = search.get("domain") as Domain | null;
  const rawPage = search.get("page") ?? "";
  const rawCase = search.get("case");
  const workspace = search.get("workspace"), demo = search.get("demo");
  const ambiguous = ["workspace", "demo", "case"].some((key) => search.getAll(key).length > 1)
    || workspace === "" || (demo !== null && (demo !== "1" || workspace !== null));
  return {
    filter: filter && queueFilters.includes(filter) ? filter : "active" as const,
    domain: domain && opsDomains.includes(domain) ? domain : "all" as const,
    page: /^[1-9]\d{0,4}$/.test(rawPage) ? Number(rawPage) : 1,
    workspace,
    demo: demo === "1",
    caseKey: rawCase && caseKeyPattern.test(rawCase) ? rawCase : null,
    invalid: ambiguous || (rawCase !== null && (!caseKeyPattern.test(rawCase) || (workspace === null && demo !== "1"))),
  };
}

export function opsHref({ workspace, demo, caseKey, domain }: { workspace?: string; demo?: boolean; caseKey?: string; domain?: Domain } = {}) {
  const params = new URLSearchParams();
  if (workspace) params.set("workspace", workspace);
  else if (demo) params.set("demo", "1");
  if (caseKey) params.set("case", caseKey);
  if (domain) params.set("domain", domain);
  return `/operasyon-merkezi${params.size ? `?${params}` : ""}`;
}

export function queueMode(scope: ReturnType<typeof queueLocation>, workspace: string | undefined, checked: boolean) {
  if (scope.invalid) return "invalid";
  if (!checked) return "loading";
  if (scope.workspace !== null && scope.workspace !== workspace) return "mismatch";
  return scope.demo || !workspace ? "demo" : "private";
}
