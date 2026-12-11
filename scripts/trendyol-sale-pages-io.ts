import { join } from "node:path";
import { trendyolSalePagesFiles, trendyolSalePagesLimits, type SalePagesDocument, type SalePagesDocuments } from "../lib/source-intake/trendyol-sale-pages";
import { readBounded } from "./pilot-io";

export class SalePagesFileError extends Error {
  constructor(readonly document: SalePagesDocument) { super("unavailable_or_invalid_file"); }
}

function load(dir: string, document: "capture" | "control"): Promise<string>;
function load(dir: string, document: "page0" | "page1"): Promise<string | undefined>;
async function load(dir: string, document: SalePagesDocument) {
  try { return await readBounded(join(dir, trendyolSalePagesFiles[document]), trendyolSalePagesLimits[document], { regularOnly: true }); }
  catch (error) {
    if ((document === "page0" || document === "page1") && (error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
    throw new SalePagesFileError(document);
  }
}

export async function readSalePagesPacket(dir: string): Promise<SalePagesDocuments> {
  const [capture, page0, page1, control] = await Promise.all([load(dir, "capture"), load(dir, "page0"), load(dir, "page1"), load(dir, "control")]);
  return { capture, page0, page1, control };
}
