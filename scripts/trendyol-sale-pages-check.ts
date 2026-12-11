import { lstat } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { checkTrendyolSalePages, rejectedTrendyolSalePages } from "../lib/source-intake/trendyol-sale-pages";
import { readSalePagesPacket, SalePagesFileError } from "./trendyol-sale-pages-io";

const usage = "npm run -s trendyol:sale-pages-check -- [LOCAL_SYNTHETIC_DIR]\nDefault: bundled two-page synthetic sale cut. Reads files only; no API, database, or import.";
const fixture = fileURLToPath(new URL("../fixtures/finance/trendyol-sale-pages/", import.meta.url));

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
    if (!(await lstat(dir)).isDirectory()) throw new SalePagesFileError("capture");
    const result = checkTrendyolSalePages(await readSalePagesPacket(dir));
    if (result.status !== "synthetic_pass") {
      console.log(JSON.stringify(result));
      process.exitCode = result.status === "blocked" ? 1 : 2;
      return;
    }
    const { lines: _lines, scope: _scope, ...receipt } = result;
    console.log(JSON.stringify(receipt));
  } catch (error) {
    const issue = error instanceof SalePagesFileError ? { code: error.message, document: error.document } : { code: "verification_failed", document: "capture" as const };
    console.log(JSON.stringify(rejectedTrendyolSalePages("invalid_package", issue)));
    process.exitCode = 2;
  }
}

void main();
