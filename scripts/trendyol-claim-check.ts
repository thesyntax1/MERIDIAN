import { lstat } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { checkTrendyolClaim, rejectedTrendyolClaim, trendyolClaimFiles, trendyolClaimLimits, trendyolClaimRules, type ClaimDocument } from "../lib/source-intake/trendyol-claim";
import { readBounded, sha256 } from "./pilot-io";

const usage = "npm run -s trendyol:claim-check -- [LOCAL_SYNTHETIC_DIR]\nDefault: bundled synthetic claim. Reads files only; no API, database, import, or refund.";
const fixture = fileURLToPath(new URL("../fixtures/finance/trendyol-claim/", import.meta.url));
class FileError extends Error {
  constructor(readonly document: ClaimDocument) { super("unavailable_or_invalid_file"); }
}

async function load(dir: string, document: ClaimDocument) {
  try { return await readBounded(join(dir, trendyolClaimFiles[document]), trendyolClaimLimits[document], { regularOnly: true }); }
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
    const result = checkTrendyolClaim({ capture, page, control });
    if (result.status !== "synthetic_pass") {
      console.log(JSON.stringify(result));
      process.exitCode = result.status === "blocked" ? 1 : 2;
      return;
    }
    console.log(JSON.stringify({ rules: result.rules, status: result.status, authorizesIntake: result.authorizesIntake,
      refundPaymentProven: result.refundPaymentProven, counts: result.counts, claimDay: result.claim.claimDate.istanbulDay,
      sourceRows: result.items.map((item) => item.origin), evidenceSha256: sha256(JSON.stringify([trendyolClaimRules, capture, page, control])) }));
  } catch (error) {
    const issue = error instanceof FileError ? { code: error.message, document: error.document } : { code: "verification_failed", document: "capture" as const };
    console.log(JSON.stringify(rejectedTrendyolClaim("invalid_package", issue)));
    process.exitCode = 2;
  }
}

void main();
