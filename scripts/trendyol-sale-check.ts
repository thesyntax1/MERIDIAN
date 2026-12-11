import { lstat } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { checkTrendyolSale, rejectedTrendyolSale, trendyolSaleFileBytes, trendyolSaleFiles, trendyolSaleRules, type SaleDocument } from "../lib/source-intake/trendyol-sale";
import { readBounded, sha256 } from "./pilot-io";

const usage = "npm run -s trendyol:sale-check -- [LOCAL_SYNTHETIC_DIR]\nDefault: bundled synthetic sample. Reads files only; no API, database, or import.";
const fixtureDir = fileURLToPath(new URL("../fixtures/finance/trendyol-sale/", import.meta.url));

class FileError extends Error {
  constructor(readonly document: SaleDocument) { super("unavailable_or_invalid_file"); }
}

function load(dir: string, document: Exclude<SaleDocument, "replay">): Promise<string>;
function load(dir: string, document: "replay"): Promise<string | undefined>;
async function load(dir: string, document: SaleDocument) {
  try { return await readBounded(join(dir, trendyolSaleFiles[document]), trendyolSaleFileBytes(document), { regularOnly: true }); }
  catch (error) {
    if (document === "replay" && (error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
    throw new FileError(document);
  }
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
    const dir = requested ?? fixtureDir;
    if (!(await lstat(dir)).isDirectory()) throw new Error("Expected a local directory");
    const [capture, page, control, replay] = await Promise.all([
      load(dir, "capture"), load(dir, "page"), load(dir, "control"), load(dir, "replay"),
    ]);
    const result = checkTrendyolSale({ capture, page, control, replay });
    if (result.status !== "synthetic_pass") {
      console.log(JSON.stringify(result));
      process.exitCode = result.status === "blocked" ? 1 : 2;
      return;
    }
    const { lines, ...receipt } = result;
    console.log(JSON.stringify({ ...receipt, sourceRows: lines.map((line) => line.origin),
      evidenceSha256: sha256(JSON.stringify([trendyolSaleRules, capture, page, control, replay ?? null])) }));
  } catch (error) {
    const issue = error instanceof FileError ? { code: error.message, document: error.document } : { code: "verification_failed", document: "capture" as const };
    console.log(JSON.stringify(rejectedTrendyolSale("invalid_package", issue)));
    process.exitCode = 2;
  }
}

void main();
