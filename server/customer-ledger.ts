import { payoutAfterImport } from "../lib/close-intake";
import { channels, type ChannelFilter } from "../lib/commerce";
import { customerBoard, customerWindows, type CustomerSelection, type CustomerWindow } from "../lib/customer";
import { maxLedgerEvents } from "../lib/ledger/model";
import type { SessionIdentity } from "./auth";
import { CustomerError } from "./customer-policy";
import { readSnapshot, type Database } from "./database";
import { commitLedger, ledgerHead, ledgerHistory, previewLedger, validatedBook } from "./ledger/store";

const utcDay = () => new Date().toISOString().slice(0, 10);
export function readCustomerSelection(query: URLSearchParams): CustomerSelection {
  for (const key of query.keys()) if (!["days", "channel", "version"].includes(key) || query.getAll(key).length !== 1) throw new CustomerError(400, "Invalid or repeated report filter.");
  const rawDays = query.get("days") ?? "14", days = Number(rawDays) as CustomerWindow;
  const channel = (query.get("channel") ?? "all") as ChannelFilter;
  const rawVersion = query.get("version");
  const version = rawVersion === null ? undefined : Number(rawVersion);
  if (!customerWindows.includes(days) || String(days) !== rawDays || channel !== "all" && !channels.includes(channel)
    || version !== undefined && (!/^[1-9]\d{0,4}$/.test(rawVersion!) || version > maxLedgerEvents)) throw new CustomerError(400, "Choose a valid report window, channel and ledger version.");
  return { days, channel, version };
}

export async function readCustomerLedger(db: Database, identity: SessionIdentity, query: URLSearchParams, today = utcDay()) {
  const pick = readCustomerSelection(query);
  return readSnapshot(db, async (tx) => {
    const head = await ledgerHead(tx, identity), version = pick.version ?? head;
    if (version > head) throw new CustomerError(404, "This version does not exist in your workspace.");
    const book = await validatedBook(tx, identity, version), { history } = await ledgerHistory(tx, identity, head, version);
    return customerBoard(book, { ...pick, version, head, today, history });
  });
}

export async function customerIntake(db: Database, identity: SessionIdentity, body: Record<string, unknown>, today = utcDay()) {
  const { action, consent, currency } = body;
  if (action !== "preview" && action !== "commit") throw new CustomerError(400, "Choose to validate or apply the import.");
  if (consent !== true || currency !== "TRY") throw new CustomerError(400, "Confirm authorization and that every amount is in TRY before sending files.");
  if (action === "commit" && body.approve !== true) throw new CustomerError(400, "Explicitly approve this reviewed import before applying it.");
  const expectedKeys = action === "commit" ? ["action", "consent", "currency", "files", "approve", "baseVersion", "digest"] : ["action", "consent", "currency", "files"];
  if (Object.keys(body).length !== expectedKeys.length || expectedKeys.some((key) => !Object.prototype.hasOwnProperty.call(body, key))) throw new CustomerError(400, "Invalid import request.");
  if (action === "preview") {
    const { baseVersion, digest, added, duplicates, afterEvents, byKind, affected, affectedCount, through } = await previewLedger(db, identity, { files: body.files }, today);
    const payout = payoutAfterImport(affected, added, baseVersion + 1, through);
    return { action, preview: { baseVersion, digest, added, duplicates, afterEvents, byKind, affectedCount, payout } } as const;
  }
  return { action, saved: await commitLedger(db, identity, { files: body.files, baseVersion: body.baseVersion, digest: body.digest }, today) } as const;
}
