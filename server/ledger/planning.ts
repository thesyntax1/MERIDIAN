import { orderVersion, OrderReadError } from "../../lib/ledger/orders";
import { planContext, planningOptions, planTools, type PlanTool } from "../../lib/planning/query";
import { planningReport } from "../../lib/planning/report";
import { planningSourceDay } from "../../lib/planning/source";
import { istanbulDay } from "../../lib/purchases/model";
import type { SessionIdentity } from "../auth";
import { readSnapshot, type Database } from "../database";
import { ledgerHead, validatedBook } from "./store";

export async function readPlanning(db: Database, identity: SessionIdentity, search: URLSearchParams, today = istanbulDay()) {
  const tool = search.get("view") as PlanTool;
  if (search.getAll("view").length !== 1 || !planTools.includes(tool)) throw new OrderReadError(400, "Geçerli bir planlama masası seçin.");
  const params = new URLSearchParams(search); params.delete("view");
  const opts = planningOptions(tool, params);
  return readSnapshot(db, async (tx) => {
    const head = await ledgerHead(tx, identity), version = orderVersion(opts.scope?.version ?? null, head), book = await validatedBook(tx, identity, version);
    const last = planningSourceDay(book, tool, today, opts.scope?.channel);
    return planningReport(book, planContext(opts, head, last, today), opts, { workspace: identity.workspace.id });
  });
}
