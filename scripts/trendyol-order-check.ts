import { lstat } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  checkTrendyolOrderLines, rejectedTrendyolOrderLines, trendyolOrderLineFiles, trendyolOrderLineLimits, trendyolOrderLineRules, type OrderLineDocument,
} from "../lib/source-intake/trendyol-order-lines";
import { readBounded, sha256 } from "./pilot-io";

const usage = "npm run -s trendyol:order-check -- [LOCAL_SYNTHETIC_DIR]\nDefault: bundled synthetic package. Reads files only; no API, database, or import.";
const fixture = fileURLToPath(new URL("../fixtures/finance/trendyol-order-lines/", import.meta.url));
class FileError extends Error {
  constructor(readonly document: OrderLineDocument) { super("unavailable_or_invalid_file"); }
}

async function load(dir: string, document: OrderLineDocument) {
  try { return await readBounded(join(dir, trendyolOrderLineFiles[document]), trendyolOrderLineLimits[document], { regularOnly: true }); }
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
    const result = checkTrendyolOrderLines({ capture, page, control });
    if (result.status !== "synthetic_pass") {
      console.log(JSON.stringify(result));
      process.exitCode = result.status === "blocked" ? 1 : 2;
      return;
    }
    console.log(JSON.stringify({ rules: result.rules, status: result.status, authorizesIntake: result.authorizesIntake, counts: result.counts,
      sourceRows: result.lines.map((line) => line.origin), evidenceSha256: sha256(JSON.stringify([trendyolOrderLineRules, capture, page, control])) }));
  } catch (error) {
    const issue = error instanceof FileError ? { code: error.message, document: error.document } : { code: "verification_failed", document: "capture" as const };
    console.log(JSON.stringify(rejectedTrendyolOrderLines("invalid_package", issue)));
    process.exitCode = 2;
  }
}

void main();
