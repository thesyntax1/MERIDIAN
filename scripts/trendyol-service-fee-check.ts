import { lstat } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { checkTrendyolServiceFee, rejectedTrendyolServiceFee, trendyolServiceFeeFiles, trendyolServiceFeeLimits, trendyolServiceFeeRules, type ServiceFeeDocument } from "../lib/source-intake/trendyol-service-fee";
import { readBounded, sha256 } from "./pilot-io";

const usage = "npm run -s trendyol:service-fee-check -- [LOCAL_SYNTHETIC_DIR]\nDefault: bundled synthetic fee check. Reads files only; no API, database, or import.";
const fixture = fileURLToPath(new URL("../fixtures/finance/trendyol-service-fee/", import.meta.url));
class FileError extends Error {
  constructor(readonly document: ServiceFeeDocument) { super("unavailable_or_invalid_file"); }
}

async function load(dir: string, document: ServiceFeeDocument) {
  try { return await readBounded(join(dir, trendyolServiceFeeFiles[document]), trendyolServiceFeeLimits[document], { regularOnly: true }); }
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
    const [capture, page, control] = await Promise.all([load(dir, "capture"), load(dir, "page"), load(dir, "control")]);
    const result = checkTrendyolServiceFee({ capture, page, control });
    if (result.status !== "synthetic_pass") {
      console.log(JSON.stringify(result));
      process.exitCode = result.status === "blocked" ? 1 : 2;
      return;
    }
    const { movement, ...receipt } = result;
    const { currency, direction, debtMinor, creditMinor, statementEffectMinor, transactionDate, origin } = movement;
    console.log(JSON.stringify({ ...receipt, movement: { currency, direction, debtMinor, creditMinor, statementEffectMinor,
      transactionDate, sourceRow: origin }, evidenceSha256: sha256(JSON.stringify([trendyolServiceFeeRules, capture, page, control])) }));
  } catch (error) {
    const issue = error instanceof FileError ? { code: error.message, document: error.document } : { code: "verification_failed", document: "capture" as const };
    console.log(JSON.stringify(rejectedTrendyolServiceFee("invalid_package", issue)));
    process.exitCode = 2;
  }
}

void main();
