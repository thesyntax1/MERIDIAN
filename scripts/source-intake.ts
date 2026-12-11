import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { maxPaidOrderPageBytes } from "../lib/ledger/trendyol";
import { checkHepsiburadaTrPackage, hepsiburadaTrRules } from "../lib/source-intake/hepsiburada-tr";
import { readSourcePackage, sourcePaymentPages, type SourceSheets } from "../lib/source-intake/input";
import { sourceIntakeLimits, sourceIntakeRules, SourceInputError, type SourceSheet } from "../lib/source-intake/model";
import { checkSourcePackage } from "../lib/source-intake/proof";
import { readBounded, sha256, writeSamples } from "./pilot-io";

const usage = "npm run sources:sample -- EMPTY_DIR\nnpm run -s sources:verify -- LOCAL_DIR\nnpm run hepsiburada:sample -- EMPTY_DIR\nnpm run -s hepsiburada:verify -- LOCAL_DIR\nOffline, no connector calls, no database, no authorization to import.";
const sheetNames = ["sources", "records", "controls", "payment-orders"] as const;
type Profile = "sources" | "hepsiburada";

async function sample(dir: string, profile: Profile) {
  const files = profile === "hepsiburada" ? ["sources", "records", "controls", "record-controls"] as const : sheetNames;
  const base = profile === "hepsiburada" ? "../fixtures/finance/hepsiburada-tr/" : "../fixtures/finance/source-intake/";
  const clips = await Promise.all(files.map(async (sheet) => ({ name: `${sheet}.csv`,
    csv: await readFile(new URL(`${base}${sheet}.csv`, import.meta.url), "utf8") })));
  if (profile === "sources") {
    const paymentPage = new URL("../fixtures/finance/trendyol-pilot/payment-order.sample.json", import.meta.url);
    clips.push({ name: "payment-order.json", csv: await readFile(paymentPage, "utf8") });
  }
  await writeSamples(dir, clips);
  console.log(profile === "hepsiburada" ? "Sentetik Hepsiburada TR normalleştirilmiş paket hazır; hepsiburada:verify ile kontrol edin." :
    "Sentetik kaynak paketi hazır. sources:verify ile kontrol edin.");
}

async function readPackageFile(dir: string, name: string, limit: number, sheet: SourceSheet, optional = false) {
  try { return await readBounded(join(dir, name), limit, { regularOnly: true }); }
  catch (error) {
    if (optional && (error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
    throw new SourceInputError("unavailable_or_invalid_file", { sheet });
  }
}

async function verify(dir: string, profile: Profile) {
  const sheet = (key: SourceSheet, optional = false) => readPackageFile(dir, `${key}.csv`, sourceIntakeLimits.fileBytes, key, optional);
  const [sources, records, controls, paymentOrders] = await Promise.all([
    sheet("sources"), sheet("records"), sheet("controls"), sheet("payment-orders", true),
  ]);
  const recordControls = await sheet("record-controls", profile === "sources");
  if (profile === "sources" && recordControls !== undefined) throw new SourceInputError("unexpected_record_controls_file", { sheet: "record-controls" });
  const documents: SourceSheets = {
    sources: sources!, records: records!, controls: controls!,
    ...(paymentOrders === undefined ? {} : { paymentOrders }),
  };
  let pages = new Map<string, string>();
  let result;
  if (profile === "hepsiburada") result = checkHepsiburadaTrPackage({ ...documents, recordControls: recordControls! });
  else {
    const names = sourcePaymentPages(documents);
    pages = new Map(await Promise.all(names.map(async (name) => [name, (await readPackageFile(dir, name, maxPaidOrderPageBytes, "payment-orders"))!] as const)));
    result = checkSourcePackage(readSourcePackage(documents, pages));
  }
  const evidence = profile === "hepsiburada" ?
    [hepsiburadaTrRules, sources, records, controls, paymentOrders ?? null, recordControls ?? null, [...pages]] :
    [sourceIntakeRules, sources, records, controls, paymentOrders ?? null, [...pages]];
  const evidenceSha256 = sha256(JSON.stringify(evidence));
  console.log(JSON.stringify({ ...result, evidenceSha256 }));
  if (result.status === "blocked") process.exitCode = 1;
}

async function main() {
  const [action, dir, ...extra] = process.argv.slice(2);
  const isSample = action === "sample" || action === "hepsiburada-sample";
  const isVerify = action === "verify" || action === "hepsiburada-verify";
  const profile: Profile = action?.startsWith("hepsiburada-") ? "hepsiburada" : "sources";
  if ((isSample || isVerify) && dir === "--help" && !extra.length) { console.log(usage); return; }
  if (!dir || dir.startsWith("--") || extra.length || (!isSample && !isVerify)) { console.error(usage); process.exitCode = 2; return; }
  try { await (isSample ? sample(dir, profile) : verify(dir, profile)); }
  catch (error) {
    if (isVerify) {
      const issue = error instanceof SourceInputError ? { code: error.code, location: error.location } : { code: "verification_failed" };
      console.log(JSON.stringify({ rules: sourceIntakeRules, ...(profile === "hepsiburada" ? { profile: hepsiburadaTrRules } : {}),
        status: "invalid_package", authorizesIntake: false, issue }));
    } else console.error("Sentetik paket yazılamadı. Boş ve yazılabilir bir dizin seçin.");
    process.exitCode = 2;
  }
}

void main();
