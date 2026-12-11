import { checkControlScope, controlContext, controlOptions, controlTools, type ControlTool } from "../../lib/control/query";
import { controlReport } from "../../lib/control/report";
import { controlSourceDay } from "../../lib/control/source";
import { orderVersion, OrderReadError } from "../../lib/ledger/orders";
import { istanbulDay } from "../../lib/purchases/model";
import type { SessionIdentity } from "../auth";
import { readSnapshot, type Database } from "../database";
import { ledgerHead, validatedBook } from "./store";

export async function readControl(db: Database, identity: SessionIdentity, query: URLSearchParams, today = istanbulDay()) {
  const tool = query.get("view") as ControlTool;
  if (query.getAll("view").length !== 1 || !controlTools.includes(tool)) throw new OrderReadError(400, "Geçerli bir kontrol masası seçin.");
  const rest = new URLSearchParams(query); rest.delete("view");
  const opts = controlOptions(tool, rest);
  if (opts.scope) checkControlScope(tool, opts.scope, opts.through, today);
  return readSnapshot(db, async (tx) => {
    const head = await ledgerHead(tx, identity), book = await validatedBook(tx, identity, orderVersion(opts.scope?.version ?? null, head));
    const latest = controlSourceDay(book, tool, today, opts.scope?.channel);
    return controlReport(book, controlContext(opts, head, latest, today), opts, { workspace: identity.workspace.id });
  });
}
