import { fileURLToPath } from "node:url";
import { checkTrendyolInventoryReread, rejectedTrendyolInventoryReread } from "../lib/source-intake/trendyol-inventory-reread";
import { InventoryComparisonFileError, readInventoryComparisonPacket } from "./trendyol-inventory-comparison-io";

const usage = "npm run -s trendyol:inventory-reread-check -- [LOCAL_SYNTHETIC_DIR]\nDefault: bundled synthetic observations of one variant. Reads files only; no API, import, or stock update.";
const fixture = fileURLToPath(new URL("../fixtures/finance/trendyol-inventory-reread/", import.meta.url));
const earlierFixture = fileURLToPath(new URL("../fixtures/finance/trendyol-inventory/", import.meta.url));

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
    const result = checkTrendyolInventoryReread(documents);
    console.log(JSON.stringify(result));
    if (result.status !== "synthetic_pass") process.exitCode = result.status === "blocked" ? 1 : 2;
  } catch (error) {
    const issue = error instanceof InventoryComparisonFileError ? error.issue : { code: "verification_failed", document: "comparison" as const };
    console.log(JSON.stringify(rejectedTrendyolInventoryReread("invalid_package", issue)));
    process.exitCode = 2;
  }
}

void main();
