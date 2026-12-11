import { lstat } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { checkTrendyolInventoryVariants, rejectedTrendyolInventoryVariants } from "../lib/source-intake/trendyol-inventory-variants";
import { InventoryFileError, readInventoryPacket } from "./trendyol-inventory-io";

const usage = "npm run -s trendyol:inventory-variants-check -- [LOCAL_SYNTHETIC_DIR]\nDefault: bundled synthetic stock observations of two variants. Reads files only; no API, import, or stock update.";
const fixture = fileURLToPath(new URL("../fixtures/finance/trendyol-inventory-variants/", import.meta.url));

async function main() {
  const [requested, ...extra] = process.argv.slice(2);
  if (requested === "--help" && !extra.length) { console.log(usage); return; }
  if (extra.length || (requested !== undefined && (!requested || requested.startsWith("-") || requested.includes("://")))) {
    console.error(usage);
    process.exitCode = 2;
    return;
  }
  try {
    const dir = resolve(requested ?? fixture);
    if (!(await lstat(dir).catch(() => null))?.isDirectory()) {
      console.log(JSON.stringify(rejectedTrendyolInventoryVariants("invalid_package", { document: "capture", code: "unavailable_or_invalid_directory" })));
      process.exitCode = 2;
      return;
    }
    const result = checkTrendyolInventoryVariants(await readInventoryPacket(dir));
    console.log(JSON.stringify(result));
    if (result.status !== "synthetic_pass") process.exitCode = result.status === "blocked" ? 1 : 2;
  } catch (error) {
    const issue = error instanceof InventoryFileError ? { document: error.document, code: error.message } : { document: "capture" as const, code: "verification_failed" };
    console.log(JSON.stringify(rejectedTrendyolInventoryVariants("invalid_package", issue)));
    process.exitCode = 2;
  }
}

void main();
