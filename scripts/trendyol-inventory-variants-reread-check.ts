import { fileURLToPath } from "node:url";
import { checkTrendyolInventoryVariantsReread, rejectedTrendyolInventoryVariantsReread } from "../lib/source-intake/trendyol-inventory-variants-reread";
import { InventoryComparisonFileError, readInventoryComparisonPacket } from "./trendyol-inventory-comparison-io";

const usage = "npm run -s trendyol:inventory-variants-reread-check -- [LOCAL_SYNTHETIC_DIR]\nDefault: bundled readings of the same two synthetic variants. Reads files only; no API, import, or stock update.";
const fixture = fileURLToPath(new URL("../fixtures/finance/trendyol-inventory-variants-reread/", import.meta.url));
const earlierFixture = fileURLToPath(new URL("../fixtures/finance/trendyol-inventory-variants/", import.meta.url));

async function main() {
  const [requested, ...extra] = process.argv.slice(2);
  if (requested === "--help" && !extra.length) { console.log(usage); return; }
  if (extra.length || (requested !== undefined && (!requested || requested.startsWith("-") || requested.includes("://")))) {
    console.error(usage);
    process.exitCode = 2;
    return;
  }
  try {
    const documents = await readInventoryComparisonPacket(requested ?? fixture, requested === undefined ? earlierFixture : undefined);
    const result = checkTrendyolInventoryVariantsReread(documents);
    console.log(JSON.stringify(result));
    if (result.status !== "synthetic_pass") process.exitCode = result.status === "blocked" ? 1 : 2;
  } catch (error) {
    const issue = error instanceof InventoryComparisonFileError ? error.issue : { code: "verification_failed", document: "comparison" as const };
    console.log(JSON.stringify(rejectedTrendyolInventoryVariantsReread("invalid_package", issue)));
    process.exitCode = 2;
  }
}

void main();
