import { join } from "node:path";
import { trendyolInventoryPagesFiles, trendyolInventoryPagesLimits,
  type InventoryPagesDocument, type InventoryPagesDocuments } from "../lib/source-intake/trendyol-inventory-pages";
import { readBounded } from "./pilot-io";
import { InventoryFileError } from "./trendyol-inventory-io";

function load(dir: string, document: "capture" | "control"): Promise<string>;
function load(dir: string, document: "page0" | "page1"): Promise<string | undefined>;
async function load(dir: string, document: InventoryPagesDocument) {
  try { return await readBounded(join(dir, trendyolInventoryPagesFiles[document]), trendyolInventoryPagesLimits[document], { regularOnly: true }); }
  catch (error) {
    if ((document === "page0" || document === "page1") && (error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
    throw new InventoryFileError(document);
  }
}

export async function readInventoryPagesPacket(dir: string): Promise<InventoryPagesDocuments> {
  const [capture, page0, page1, control] = await Promise.all([load(dir, "capture"), load(dir, "page0"), load(dir, "page1"), load(dir, "control")]);
  return { capture, page0, page1, control };
}
