import { lstat } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { checkTrendyolOrderCancel, rejectedTrendyolOrderCancel, trendyolOrderCancelFiles, trendyolOrderCancelLimits, type OrderCancelDocument } from "../lib/source-intake/trendyol-order-cancel";
import { readBounded } from "./pilot-io";

const usage = "npm run -s trendyol:order-cancel-check -- [LOCAL_SYNTHETIC_DIR]\nDefault: bundled synthetic partial cancellation. Reads files only; no API, database, or import.";
const fixture = fileURLToPath(new URL("../fixtures/finance/trendyol-order-cancel/", import.meta.url));

class FileError extends Error {
  constructor(readonly document: OrderCancelDocument) { super("unavailable_or_invalid_file"); }
}

async function load(dir: string, document: OrderCancelDocument) {
  try { return await readBounded(join(dir, trendyolOrderCancelFiles[document]), trendyolOrderCancelLimits[document], { regularOnly: true }); }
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
    const result = checkTrendyolOrderCancel({ capture, before, after, control });
    console.log(JSON.stringify(result));
    if (result.status !== "synthetic_pass") process.exitCode = result.status === "blocked" ? 1 : 2;
  } catch (error) {
    const issue = error instanceof FileError ? { code: error.message, document: error.document } : { code: "verification_failed", document: "capture" as const };
    console.log(JSON.stringify(rejectedTrendyolOrderCancel("invalid_package", issue)));
    process.exitCode = 2;
  }
}

void main();
