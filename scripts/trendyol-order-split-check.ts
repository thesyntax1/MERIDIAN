import { lstat } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { checkTrendyolOrderSplit, rejectedTrendyolOrderSplit, trendyolOrderSplitFiles, trendyolOrderSplitLimits, type OrderSplitDocument } from "../lib/source-intake/trendyol-order-split";
import { readBounded } from "./pilot-io";

const usage = "npm run -s trendyol:order-split-check -- [LOCAL_SYNTHETIC_DIR]\nDefault: bundled synthetic two-way split. Reads files only; no API, database, or import.";
const fixture = fileURLToPath(new URL("../fixtures/finance/trendyol-order-split/", import.meta.url));

class FileError extends Error {
  constructor(readonly document: OrderSplitDocument) { super("unavailable_or_invalid_file"); }
}

async function load(dir: string, document: OrderSplitDocument) {
  try { return await readBounded(join(dir, trendyolOrderSplitFiles[document]), trendyolOrderSplitLimits[document], { regularOnly: true }); }
  catch { throw new FileError(document); }
}

async function main() {
  const [requested, ...extra] = process.argv.slice(2);
  if (requested === "--help" && !extra.length) { console.log(usage); return; }
  if (extra.length || (requested !== undefined && (!requested || requested.startsWith("-") || requested.includes("://")))) {
    console.error(usage);
    process.exitCode = 2;
    return;
  }
  try {
    const dir = requested ?? fixture;
    if (!(await lstat(dir)).isDirectory()) throw new FileError("capture");
    const [capture, before, after, control] = await Promise.all([load(dir, "capture"), load(dir, "before"), load(dir, "after"), load(dir, "control")]);
    const result = checkTrendyolOrderSplit({ capture, before, after, control });
    console.log(JSON.stringify(result));
    if (result.status !== "synthetic_pass") process.exitCode = result.status === "blocked" ? 1 : 2;
  } catch (error) {
    const issue = error instanceof FileError ? { code: error.message, document: error.document } : { code: "verification_failed", document: "capture" as const };
    console.log(JSON.stringify(rejectedTrendyolOrderSplit("invalid_package", issue)));
    process.exitCode = 2;
  }
}

void main();
