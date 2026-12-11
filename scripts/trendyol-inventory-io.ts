import { join } from "node:path";
import { trendyolInventoryFiles, trendyolInventoryLimits, type InventoryDocument, type InventoryDocuments, type InventoryLocation } from "../lib/source-intake/trendyol-inventory-packet";
import { readBounded } from "./pilot-io";

export class InventoryFileError extends Error {
  constructor(readonly document: InventoryLocation["document"]) { super("unavailable_or_invalid_file"); }
}

async function load(dir: string, document: InventoryDocument) {
  try { return await readBounded(join(dir, trendyolInventoryFiles[document]), trendyolInventoryLimits[document], { regularOnly: true }); }
  catch { throw new InventoryFileError(document); }
}

export async function readInventoryPacket(dir: string): Promise<InventoryDocuments> {
  const [capture, page, control] = await Promise.all([load(dir, "capture"), load(dir, "page"), load(dir, "control")]);
  return { capture, page, control };
}
