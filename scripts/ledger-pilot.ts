import { readdir } from "node:fs/promises";
import { join } from "node:path";
import { openBook } from "../lib/ledger/book";
import { compareControls, readControls } from "../lib/ledger/controls";
import { csvLimit } from "../lib/csv";
import { ledgerNames, readLedgerPackage } from "../lib/ledger/input";
import { ledgerKinds } from "../lib/ledger/model";
import { sampleFiles } from "../lib/ledger/sample";
import { comparePaidOrder, maxPaidOrderPageBytes, readTrendyolPaidOrder } from "../lib/ledger/trendyol";
import sampleControls from "../fixtures/finance/trendyol-pilot/controls.json";

import { readBounded, sha256, writeSamples } from "./pilot-io";

async function main() {
  const [action, dir, path, ...extra] = process.argv.slice(2);
  const valid = (action === "sample" && !path && !extra.length) || (action === "verify" && !extra.length) || (action === "trendyol" && path && extra.length === 3);
  if (!dir || !valid) throw new Error("Kullanım: ledger:sample -- DİZİN | ledger:verify -- DİZİN [KONTROL_JSON] | ledger:trendyol-check -- DİZİN PAYMENT_ORDER_JSON SATICI_ID ÖDEME_ID HAKEDİŞ_ID");
  if (action === "sample") {
    await writeSamples(dir, [...sampleFiles, { name: "controls.json", csv: `${JSON.stringify(sampleControls, null, 2)}\n` }]);
    console.log(`Sentetik paket ve bağımsız kontrol toplamları: ${dir}`);
    return;
  }
  const names = new Set(await readdir(dir));
  if (names.has("record-controls.csv")) throw new Error("Satır kontrollü Hepsiburada paketi için hepsiburada:ledger-verify komutunu kullanın.");
  const files = await Promise.all(ledgerKinds.filter((kind) => names.has(ledgerNames[kind])).map(async (kind) => {
    const name = ledgerNames[kind];
    return { kind, name, csv: await readBounded(join(dir, name), csvLimit) };
  }));
  const manifest = files.map(({ name, csv }) => ({ name, sha256: sha256(csv) }));
  const book = openBook(readLedgerPackage(files).rows);
  if (action === "trendyol") {
    const raw = await readBounded(path, maxPaidOrderPageBytes);
    const [sellerId, payoutId, batchId] = extra;
    const result = comparePaidOrder(book, readTrendyolPaidOrder(raw, sellerId, payoutId), batchId);
    console.log(JSON.stringify({ ...result, paymentOrderSha256: sha256(raw), files: manifest }, null, 2));
    if (!result.ok) process.exitCode = 1;
    return;
  }
  const rawControls = await readBounded(path ?? join(dir, "controls.json"), 1_400_000);
  const controls = readControls(JSON.parse(rawControls.replace(/^\uFEFF/, "")));
  const results = compareControls(book, controls);
  console.log(JSON.stringify({ ...results, controlsSha256: sha256(rawControls), files: manifest }, null, 2));
  if (!results.ok) process.exitCode = 1;
}

main().catch((error) => { console.error(error instanceof Error ? error.message : "Kontrol çalıştırılamadı."); process.exitCode = 2; });
