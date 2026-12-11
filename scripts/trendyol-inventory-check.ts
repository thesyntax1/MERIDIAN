import { lstat } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { checkTrendyolInventory, rejectedTrendyolInventory } from "../lib/source-intake/trendyol-inventory";
import { InventoryFileError, readInventoryPacket } from "./trendyol-inventory-io";

const usage = "npm run -s trendyol:inventory-check -- [LOCAL_SYNTHETIC_DIR]\nDefault: bundled synthetic stock observation. Reads files only; no API, database, import, or stock update.";
const fixture = fileURLToPath(new URL("../fixtures/finance/trendyol-inventory/", import.meta.url));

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
    if (!(await lstat(dir)).isDirectory()) throw new InventoryFileError("capture");
    const result = checkTrendyolInventory(await readInventoryPacket(dir));
    if (result.status !== "synthetic_pass") {
      console.log(JSON.stringify(result));
      process.exitCode = result.status === "blocked" ? 1 : 2;
      return;
    }
    const { quantity, capturedAt, stockLastModifiedDate, origin } = result.observation;
    console.log(JSON.stringify({ rules: result.rules, status: result.status, authorizesIntake: result.authorizesIntake,
      catalogCompletenessProven: result.catalogCompletenessProven,
      observation: { quantity, capturedAt, stockLastModifiedDate, sourceRow: origin },
      evidenceSha256: result.evidenceSha256 }));
  } catch (error) {
    const issue = error instanceof InventoryFileError ? { code: error.message, document: error.document } : { code: "verification_failed", document: "capture" as const };
    console.log(JSON.stringify(rejectedTrendyolInventory("invalid_package", issue)));
    process.exitCode = 2;
  }
}

void main();
