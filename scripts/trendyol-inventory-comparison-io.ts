import { lstat } from "node:fs/promises";
import { join, resolve } from "node:path";
import { trendyolInventoryComparisonFile, trendyolInventoryComparisonMaxBytes,
  type InventoryComparisonDocuments, type InventoryComparisonIssue, type InventoryCut } from "../lib/source-intake/trendyol-inventory-comparison";
import { readBounded } from "./pilot-io";
import { InventoryFileError, readInventoryPacket } from "./trendyol-inventory-io";

export class InventoryComparisonFileError extends Error {
  constructor(readonly issue: InventoryComparisonIssue) { super(issue.code); }
}

async function directory(path: string, cut?: InventoryCut) {
  try { if ((await lstat(path)).isDirectory()) return; }
  catch { /* Report only the logical location. */ }
  throw new InventoryComparisonFileError({ document: "comparison", code: "unavailable_or_invalid_directory", cut });
}

async function loadComparison(dir: string) {
  try { return await readBounded(join(dir, trendyolInventoryComparisonFile), trendyolInventoryComparisonMaxBytes, { regularOnly: true }); }
  catch { throw new InventoryComparisonFileError({ document: "comparison", code: "unavailable_or_invalid_file" }); }
}

type CutReader<Documents> = (dir: string) => Promise<Documents>;

async function loadCut<Documents>(dir: string, cut: InventoryCut, readPacket: CutReader<Documents>) {
  await directory(dir, cut);
  try { return await readPacket(dir); }
  catch (error) {
    if (!(error instanceof InventoryFileError)) throw error;
    throw new InventoryComparisonFileError({ document: error.document, code: error.message, cut });
  }
}

export async function readInventoryComparisonPacketWith<Documents>(path: string, bundledBefore: string | undefined,
  readPacket: CutReader<Documents>): Promise<InventoryComparisonDocuments<Documents>> {
  const dir = resolve(path);
  await directory(dir);
  const comparison = await loadComparison(dir);
  const before = await loadCut(bundledBefore === undefined ? join(dir, "before") : resolve(bundledBefore), "before", readPacket);
  const after = await loadCut(join(dir, "after"), "after", readPacket);
  return { comparison, before, after };
}

export function readInventoryComparisonPacket(path: string, bundledBefore?: string) {
  return readInventoryComparisonPacketWith(path, bundledBefore, readInventoryPacket);
}
