import { fileURLToPath } from "node:url";
import { checkTrendyolInventoryPagesReread, rejectedTrendyolInventoryPagesReread } from "../lib/source-intake/trendyol-inventory-pages-reread";
import { InventoryComparisonFileError, readInventoryComparisonPacketWith } from "./trendyol-inventory-comparison-io";
import { readInventoryPagesPacket } from "./trendyol-inventory-pages-io";

const usage = "npm run -s trendyol:inventory-pages-reread-check -- [LOCAL_SYNTHETIC_DIR]\nDefault: two bundled synthetic cuts with two stock pages each. Reads files only; no API, import, or stock update.";
const fixture = fileURLToPath(new URL("../fixtures/finance/trendyol-inventory-pages-reread/", import.meta.url));
const earlierFixture = fileURLToPath(new URL("../fixtures/finance/trendyol-inventory-pages/", import.meta.url));

async function main() {
  const [requested, ...extra] = process.argv.slice(2);
  if (requested === "--help" && !extra.length) { console.log(usage); return; }
  if (extra.length || (requested !== undefined && (!requested || requested.startsWith("-") || requested.includes("://")))) {
    console.error(usage);
    process.exitCode = 2;
    return;
  }
  try {
    const documents = await readInventoryComparisonPacketWith(requested ?? fixture,
      requested === undefined ? earlierFixture : undefined, readInventoryPagesPacket);
    const result = checkTrendyolInventoryPagesReread(documents);
    console.log(JSON.stringify(result));
    if (result.status !== "synthetic_pass") process.exitCode = result.status === "blocked" ? 1 : 2;
  } catch (error) {
    const issue = error instanceof InventoryComparisonFileError ? error.issue : { code: "verification_failed", document: "comparison" as const };
    console.log(JSON.stringify(rejectedTrendyolInventoryPagesReread("invalid_package", issue)));
    process.exitCode = 2;
  }
}

void main();
