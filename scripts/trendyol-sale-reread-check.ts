import { lstat } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { checkTrendyolSaleReread, rejectedTrendyolSaleReread, trendyolSaleRereadFile, trendyolSaleRereadMaxBytes, type RereadCut } from "../lib/source-intake/trendyol-sale-reread";
import { readBounded } from "./pilot-io";
import { readSalePagesPacket, SalePagesFileError } from "./trendyol-sale-pages-io";

const usage = "npm run -s trendyol:sale-reread-check -- [LOCAL_SYNTHETIC_DIR]\nDefault: bundled two-cut recheck. Reads the comparison and both cuts; no API, database, or import.";
const fixture = fileURLToPath(new URL("../fixtures/finance/trendyol-sale-reread/", import.meta.url));
const earlierFixture = fileURLToPath(new URL("../fixtures/finance/trendyol-sale-pages/", import.meta.url));

class ReadError extends Error {
  constructor(readonly issue: Parameters<typeof rejectedTrendyolSaleReread>[1]) { super(issue.code); }
}

async function directory(path: string, cut?: RereadCut) {
  try { if ((await lstat(path)).isDirectory()) return; }
  catch { /* Report only the logical location. */ }
  throw new ReadError({ document: "comparison", code: "unavailable_or_invalid_directory", cut });
}

async function loadComparison(dir: string) {
  try { return await readBounded(join(dir, trendyolSaleRereadFile), trendyolSaleRereadMaxBytes, { regularOnly: true }); }
  catch { throw new ReadError({ document: "comparison", code: "unavailable_or_invalid_file" }); }
}

async function loadCut(dir: string, cut: RereadCut) {
  await directory(dir, cut);
  try { return await readSalePagesPacket(dir); }
  catch (error) {
    if (!(error instanceof SalePagesFileError)) throw error;
    throw new ReadError({ document: error.document, code: error.message, cut });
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
    const dir = requested ?? fixture;
    await directory(dir);
    const comparison = await loadComparison(dir);
    const before = await loadCut(requested === undefined ? earlierFixture : join(dir, "before"), "before");
    const after = await loadCut(join(dir, "after"), "after");
    const result = checkTrendyolSaleReread({ comparison, before, after });
    console.log(JSON.stringify(result));
    if (result.status !== "synthetic_pass") process.exitCode = result.status === "blocked" ? 1 : 2;
  } catch (error) {
    const issue = error instanceof ReadError ? error.issue : { code: "verification_failed", document: "comparison" as const };
    console.log(JSON.stringify(rejectedTrendyolSaleReread("invalid_package", issue)));
    process.exitCode = 2;
  }
}

void main();
