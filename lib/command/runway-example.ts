import { buildCashCalendar } from "../cash/calendar";
import { readSchedule } from "../cash/input";
import { cashSampleSettings } from "../cash/sample";
import type { CashFocus, CashPreview, SavedCalendar } from "../cash/model";
import { openBook } from "../ledger/book";
import { readLedgerPackage } from "../ledger/input";
import { sampleFiles } from "../ledger/sample";
import { CommandError } from "./model";
import { compareSavedRunways } from "./runway-comparison";
import { quickSchedule, runwayInput, runwaySettings, runwayStatus, runwayStatusText, type RunwayFields, type RunwayInput, type RunwayTransport, type ScheduleDraft } from "./runway";

const openingDay = cashSampleSettings.asOf;
const version = 1;
const book = openBook(readLedgerPackage(sampleFiles).rows.map((row) => ({ ...row, version })));
export const exampleRunwayFields: RunwayFields = { ...cashSampleSettings, opening: "11000.00", floor: "2000.00" };
export const exampleRunwaySchedule: ScheduleDraft[] = [
  { id: "AR-01", due: "2026-11-21", amount: "2000.00", label: "Confirmed wholesale receipt", kind: "committed", channel: "Trendyol", batch: "" },
  { id: "BILL-01", due: "2026-11-22", amount: "3500.00", label: "Open logistics bill", kind: "payment", channel: "Trendyol", batch: "" },
  { id: "AR-02", due: "2026-11-22", amount: "4000.00", label: "Expected wholesale receipt", kind: "expected", channel: "Trendyol", batch: "" },
  { id: "BANK-01", due: "2026-11-23", amount: "150.00", label: "Expected platform payout", kind: "payout", channel: "Trendyol", batch: "TY-1117-C" },
  { id: "BANK-02", due: "2026-11-23", amount: "4.00", label: "Planned partial payout", kind: "payout", channel: "Trendyol", batch: "TY-1114-A" },
  { id: "BANK-03", due: "2026-11-25", amount: "10.00", label: "Statement still missing", kind: "payout", channel: "Trendyol", batch: "TY-1118-D" },
  { id: "STOCK-01", due: "2026-11-23", amount: "8100.00", label: "Planned inventory payment", kind: "payment", channel: "Trendyol", batch: "" },
  { id: "BILL-02", due: "2026-12-02", amount: "1250.00", label: "Packaging bill", kind: "payment", channel: "Trendyol", batch: "" },
];
const sha = async (text: string) => [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)))].map((b) => b.toString(16).padStart(2, "0")).join("");

async function preview(raw: RunwayInput) {
  const input = runwayInput(raw, openingDay);
  if (input.version !== version) throw new CommandError("Recalculate on the synthetic ledger.", 409);
  const { file, lines } = readSchedule(input.file);
  const report = buildCashCalendar({ book, version, settings: input.settings, schedule: lines, file: file && { name: file.name, count: lines.length, sha256: await sha(file.csv) } });
  return { report, digest: await sha(JSON.stringify(input)) };
}

function snapshot(draft: CashPreview, id: string): SavedCalendar {
  const { report, digest } = draft;
  return { ...draft, receipt: { id, digest, createdAt: `${openingDay}T12:00:00.000Z`, version,
    asOf: report.settings.asOf, through: report.through, baseMin: report.tracks.base.minimum, stressMin: report.tracks.stress.minimum } };
}

/** A fixed pair for the example only, independent of the demo's saved list and focus. */
export async function exampleRunwayComparison(signal: AbortSignal) {
  signal.throwIfAborted();
  const settings = runwaySettings(exampleRunwayFields, openingDay);
  const plans = [exampleRunwaySchedule, exampleRunwaySchedule.map((row) => row.id === "STOCK-01" ? { ...row, due: "2026-11-29" } : row)];
  const [a, b] = await Promise.all(plans.map((items) => preview({ version, settings, file: quickSchedule(items) })));
  signal.throwIfAborted();
  return compareSavedRunways(snapshot(a, "sample-1"), snapshot(b, "sample-2"));
}

export function sampleRunwayTransport(): RunwayTransport & { focused: () => SavedCalendar | null } {
  let calendars: SavedCalendar[] = [], focus: CashFocus = { id: null, revision: 0 };
  const byId = (id: string) => {
    const saved = calendars.find((row) => row.receipt.id === id);
    if (!saved) throw new CommandError("That plan isn't part of this demo session.", 404);
    return saved;
  };
  return {
    focused: () => focus.id ? byId(focus.id) : null,
    read: async (id) => ({ today: openingDay, ledgerVersion: version, inventory: null, focus, history: calendars.map((s) => s.receipt), selected: id ? byId(id) : focus.id ? byId(focus.id) : null }),
    preview,
    save: async (input, digest) => {
      const draft = await preview(input);
      if (draft.digest !== digest) throw new CommandError("The reviewed example changed. Recalculate before saving.", 409);
      const prior = calendars.find((r) => r.digest === digest);
      if (prior) return { calendar: prior, duplicate: true };
      if (calendars.length >= 20) throw new CommandError("Reload the demo to reset the scenario history.", 409);
      const calendar = snapshot(draft, `demo-${calendars.length + 1}`);
      calendars = [calendar, ...calendars];
      return { calendar, duplicate: false };
    },
    track: async (id, revision) => {
      if (id !== focus.id && revision !== focus.revision) throw new CommandError("The tracked example changed. Refresh it before retrying.", 409);
      if (id) { const status = runwayStatus(byId(id).report, version, null, openingDay); if (status !== "current") throw new CommandError(runwayStatusText[status], 409); }
      if (id !== focus.id) focus = { id, revision: focus.revision + 1 };
      return focus;
    },
  };
}
