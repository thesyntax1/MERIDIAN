import { readBasisPin } from "../../lib/expansion/basis-location";
import { marketBasis } from "../../lib/expansion/basis";
import { OrderReadError, orderVersion } from "../../lib/ledger/orders";
import { istanbulDay } from "../../lib/purchases/model";
import type { SessionIdentity } from "../auth";
import { readSnapshot, type Database } from "../database";
import { ledgerHead, validatedBook } from "./store";

export async function readMarketBasis(db: Database, identity: SessionIdentity, query: URLSearchParams, today = istanbulDay()) {
  const pin = readBasisPin(query);
  if (pin.scope.to > today) throw new OrderReadError(400, "Maliyet dayanağının son günü gelecekte olamaz. Kaynak masada daha erken bir kesim seçin.");
  return readSnapshot(db, async (tx) => {
    const head = await ledgerHead(tx, identity);
    const version = orderVersion(pin.scope.version, head);
    return marketBasis(await validatedBook(tx, identity, version), pin, head);
  });
}
