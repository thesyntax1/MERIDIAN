import { maxCalendarBodyBytes, type CashReport } from "../lib/cash/model";
import { CommandError } from "../lib/command/model";
import { runwayInput, runwayStatus, runwayStatusText, type RunwayView } from "../lib/command/runway";
import { ServiceError, type SessionIdentity } from "./auth";
import { cashView, previewCash, saveCash, setCashFocus } from "./cash";
import type { Database } from "./database";
import { uuidFormat } from "./stock-plans";

const utc = () => new Date().toISOString().slice(0, 10);
const checksum = /^[a-f0-9]{64}$/;
const hasOnly = (input: Record<string, unknown>, keys: string[]) => keys.length === Object.keys(input).length && keys.every((key) => Object.hasOwn(input, key));
export const runwayBodyLimit = maxCalendarBodyBytes;
function idOf(id: unknown) {
  if (typeof id !== "string" || !uuidFormat.test(id)) throw new CommandError("Choose a valid saved cash plan.");
  return id.toLowerCase();
}
async function cashCall<T>(work: () => Promise<T>): Promise<T> {
  try { return await work(); } catch (error) {
    if (error instanceof ServiceError && error.status === 422) {
      const row = error.message.match(/ · kayıt (\d+)/)?.[1];
      throw new CommandError(row ? `Schedule record ${row} is invalid. Check the date, amount, kind and required references.` : "The schedule could not be read. Use the UTF-8 template, exact columns and supported file size.", 422);
    }
    if (error instanceof ServiceError && error.status === 409) throw new CommandError("The plan or its sources changed, or the save limit was reached. Refresh and review the current basis before retrying.", 409);
    if (error instanceof ServiceError && error.status === 404) throw new CommandError("That cash plan or ledger version isn't in this workspace.", 404);
    throw error;
  }
}
export async function readCustomerRunway(db: Database, identity: SessionIdentity, q: URLSearchParams, today = utc()): Promise<RunwayView> {
  for (const key of q.keys()) if (key !== "scenario" || q.getAll(key).length !== 1) throw new CommandError("Use a single saved cash plan reference.");
  const raw = q.get("scenario"), id = raw === null ? null : idOf(raw);
  const { focus, history, inventory, ledgerVersion, selected } = await cashCall(() => cashView(db, identity, id, null));
  if (selected && !history.some((r) => r.id === selected.receipt.id)) history.push(selected.receipt);
  return { today, focus, history, inventory, ledgerVersion, selected };
}
export async function changeCustomerRunway(db: Database, identity: SessionIdentity, raw: Record<string, unknown>, today = utc()) {
  if (raw.action === "track" && hasOnly(raw, ["action", "scenario", "revision"])) {
    const id = raw.scenario === null ? null : idOf(raw.scenario);
    if (typeof raw.revision !== "number" || !Number.isSafeInteger(raw.revision) || raw.revision < 0 || raw.revision >= 2_147_483_647) throw new CommandError("Use a current tracking revision.");
    const guard = (report: CashReport) => {
      const status = runwayStatus(report, report.ledger.version, report.purchase?.revision ?? null, today);
      if (status !== "current") throw new CommandError(runwayStatusText[status], 409);
    };
    return { focus: await cashCall(() => setCashFocus(db, identity, { scenario: id, revision: raw.revision }, guard)) };
  }
  const isPreview = raw.action === "preview", isSave = raw.action === "save";
  if (!isPreview && !isSave || !hasOnly(raw, ["action", "consent", "version", "settings", "file", ...(isSave ? ["digest", "approve"] : [])])) throw new CommandError("Choose a valid cash plan operation.");
  if (raw.consent !== true) throw new CommandError("Confirm that the dated items are still open and not in the opening balance.");
  const input = runwayInput(raw, today);
  if (isPreview) return { preview: await cashCall(() => previewCash(db, identity, input)) };
  if (raw.approve !== true || typeof raw.digest !== "string" || !checksum.test(raw.digest)) throw new CommandError("Preview the plan and explicitly approve the reviewed version before saving.");
  return cashCall(() => saveCash(db, identity, { ...input, digest: raw.digest }));
}
