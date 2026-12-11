import type { Channel } from "../commerce";
import type { LedgerScope } from "./contracts";
import type { OrderKey } from "./profit";

type Boundary = { workspace?: string; demo?: boolean };
type Options = Boundary & { scope?: LedgerScope; order?: OrderKey; q?: string; page?: number; recordPage?: number; batchPage?: number };
const boundaryParams = ({ workspace, demo }: Boundary): Record<string, string> => workspace ? { workspace } : demo ? { demo: "1" } : {};
const scopeParams = (scope: LedgerScope) => ({ ...scope, version: String(scope.version) });
export function orderHref({ scope, order, q, page, recordPage, batchPage, ...boundary }: Options = {}) {
  const params = new URLSearchParams({ ...boundaryParams(boundary), ...(scope ? scopeParams(scope) : {}),
    ...(order ? { order: order.id, orderChannel: order.channel } : {}), ...(q ? { q } : {}),
    ...(page && page > 1 ? { page: String(page) } : {}), ...(recordPage && recordPage > 1 ? { recordPage: String(recordPage) } : {}),
    ...(batchPage && batchPage > 1 ? { batchPage: String(batchPage) } : {}), });
  return `/siparis-zekasi${params.size ? `?${params}` : ""}`;
}

export function ledgerHref(scope: LedgerScope, boundary: Boundary, batch?: { id: string; channel: Channel }) {
  const params = new URLSearchParams({ ...boundaryParams(boundary), ...scopeParams(scope), ...(batch ? { batch: batch.id, batchChannel: batch.channel } : { tab: "profit" }) });
  return `/finans-defteri?${params}`;
}

export function orderMode(query: Pick<URLSearchParams, "get" | "getAll" | "has">, active: string | undefined, checked: boolean) {
  const workspace = query.get("workspace"), demo = query.get("demo");
  const pinned = ["version", "from", "to", "channel", "order", "orderChannel"].some((key) => query.has(key));
  const invalid = ["workspace", "demo", "order", "orderChannel"].some((key) => query.getAll(key).length > 1)
    || workspace === "" || (demo !== null && (demo !== "1" || workspace !== null))
    || (pinned && workspace === null && demo === null);
  if (invalid) return "invalid";
  if (!checked) return "loading";
  if (workspace !== null && workspace !== active) return "mismatch";
  return demo === "1" || !active ? "demo" : "private";
}
