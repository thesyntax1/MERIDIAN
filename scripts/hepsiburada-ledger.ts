import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { csvLimit } from "../lib/csv";
import { ledgerNames, readLedgerPackage } from "../lib/ledger/input";
import { LedgerError, ledgerKinds } from "../lib/ledger/model";
import { checkHepsiburadaLedgerPackage, hepsiburadaLedgerRecordControlFile, hepsiburadaLedgerRules } from "../lib/source-intake/hepsiburada-tr-ledger";
import { requireUniqueJsonKeys, TrendyolJsonError } from "../lib/ledger/trendyol-json";
import { readBounded, sha256, writeSamples } from "./pilot-io";

const controlsName = "controls.json";
const names = [...ledgerKinds.map((kind) => ledgerNames[kind]), controlsName, hepsiburadaLedgerRecordControlFile].sort();
const usage = "Kullanım: hepsiburada:ledger-sample -- BOŞ_DİZİN | hepsiburada:ledger-verify -- YEREL_DİZİN\nÇevrimdışı sentetik kontrol; gerçek Hepsiburada eşlemesi veya banka kabulü değildir.";

function parseJson(raw: string) {
  const text = raw.replace(/^\uFEFF/, "");
  try {
    const parsed: unknown = JSON.parse(text);
    requireUniqueJsonKeys(text);
    return parsed;
  } catch (error) {
    if (error instanceof LedgerError) throw error;
    if (error instanceof TrendyolJsonError && error.code === "duplicate_json_key") {
      throw new LedgerError("duplicate_control_key", "controls.json: Yinelenen JSON alanı var.");
    }
    throw new LedgerError("invalid_controls_json", "controls.json: Geçerli bir JSON kontrol dosyası gerekli.");
  }
}

async function sample(dir: string) {
  const base = new URL("../fixtures/finance/hepsiburada-tr/ledger/", import.meta.url);
  const files = await Promise.all(names.map(async (name) => ({ name, csv: await readFile(new URL(name, base), "utf8") })));
  await writeSamples(dir, files);
  console.log(`Sentetik Hepsiburada defter paketi yazıldı: ${dir}`);
}

async function verify(dir: string) {
  const found = (await readdir(dir)).sort();
  if (JSON.stringify(found) !== JSON.stringify(names)) throw new LedgerError("package_files", "Paket dosyaları beklenen Hepsiburada şablonuyla aynı olmalı.");
  const [files, rawControls, recordControls] = await Promise.all([
    Promise.all(ledgerKinds.map(async (kind) => ({ kind, name: ledgerNames[kind],
      csv: await readBounded(join(dir, ledgerNames[kind]), csvLimit, { regularOnly: true }) }))),
    readBounded(join(dir, controlsName), 1_400_000, { regularOnly: true }),
    readBounded(join(dir, hepsiburadaLedgerRecordControlFile), csvLimit, { regularOnly: true }),
  ]);
  const controls = parseJson(rawControls);
  const result = checkHepsiburadaLedgerPackage({ files, controls, recordControls });
  const manifest = [...files, { name: controlsName, csv: rawControls }, { name: hepsiburadaLedgerRecordControlFile, csv: recordControls }]
    .map(({ name, csv }) => ({ name, sha256: sha256(csv) })).sort((a, b) => a.name.localeCompare(b.name, "en"));
  console.log(JSON.stringify({ ...result, profile: hepsiburadaLedgerRules, evidenceSha256: sha256(JSON.stringify([hepsiburadaLedgerRules, manifest])), files: manifest }, null, 2));
  if (result.status === "blocked") process.exitCode = 1;
}

async function main() {
  const [action, dir, ...extra] = process.argv.slice(2);
  if (!dir || dir === "--help" && extra.length || dir.startsWith("--") || extra.length || (action !== "sample" && action !== "verify")) {
    if (dir === "--help" && !extra.length && (action === "sample" || action === "verify")) { console.log(usage); return; }
    console.error(usage); process.exitCode = 2; return;
  }
  try {
    if (action === "sample") await sample(dir);
    else await verify(dir);
  } catch (error) {
    if (action === "verify") {
      const issue = error instanceof LedgerError ? { code: error.code, ...(error.location ? { location: error.location } : {}) } : { code: "unavailable_or_invalid_file" };
      console.log(JSON.stringify({ profile: hepsiburadaLedgerRules, status: "invalid_package", authorizesIntake: false,
        authorizesDelivery: false, authorizesBankAcceptance: false, totals: null, batches: null, issue }));
    } else console.error(error instanceof Error ? error.message : "Sentetik paket yazılamadı.");
    process.exitCode = 2;
  }
}

void main();
