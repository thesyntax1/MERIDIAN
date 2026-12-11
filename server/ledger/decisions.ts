import { decisionReport } from "../../lib/decision/bridge";
import { decisionOptions, decisionScope } from "../../lib/decision/location";
import { orderVersion } from "../../lib/ledger/orders";
import type { SessionIdentity } from "../auth";
import { readSnapshot, type Database } from "../database";
import { ledgerHead, validatedBook } from "./store";

export async function readSkuDecisions(db: Database, identity: SessionIdentity, query: URLSearchParams) {
  const opts = decisionOptions(query);
  return readSnapshot(db, async (tx) => {
    const head = await ledgerHead(tx, identity);
    const book = await validatedBook(tx, identity, orderVersion(opts.common.version, head));
    const scope = decisionScope(opts, head, book.rows.at(-1)?.event.date ?? new Date().toISOString().slice(0, 10));
    return decisionReport(book, scope, head, opts);
  });
}
