import { orderBoard, orderReadOptions, orderScope, orderVersion } from "../../lib/ledger/orders";
import type { SessionIdentity } from "../auth";
import { readSnapshot, type Database } from "../database";
import { ledgerHead, validatedBook } from "./store";

export async function readLedgerOrders(db: Database, identity: SessionIdentity, search: URLSearchParams) {
  const options = orderReadOptions(search);
  return readSnapshot(db, async (tx) => {
    const head = await ledgerHead(tx, identity);
    const today = new Date().toISOString().slice(0, 10);
    const book = await validatedBook(tx, identity, orderVersion(options.version, head));
    const bounds = { from: book.rows[0]?.event.date ?? today, to: book.rows.at(-1)?.event.date ?? today };
    return orderBoard(book, orderScope(options, head, bounds), head, bounds, options);
  });
}
