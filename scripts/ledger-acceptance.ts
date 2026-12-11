import { readdir } from "node:fs/promises";
import { join } from "node:path";
import { csvLimit } from "../lib/csv";
import { acceptanceEvidence, acceptanceName, assessAcceptance, readAcceptance } from "../lib/ledger/acceptance";
import { openBook } from "../lib/ledger/book";
import { readControls } from "../lib/ledger/controls";
import { ledgerNames, readLedgerPackage } from "../lib/ledger/input";
import { compareText, LedgerError, ledgerKinds, maxLedgerEvents } from "../lib/ledger/model";
import { compareSellerDelivery, sellerDeliveryCsvLimit, sellerDeliveryRule } from "../lib/ledger/seller-delivery";
import { maxPaidOrderPageBytes, readTrendyolPaidOrder } from "../lib/ledger/trendyol";
import { requireUniqueJsonKeys, TrendyolJsonError } from "../lib/ledger/trendyol-json";
import { acceptanceFixture } from "./acceptance-fixture";
import { readBounded, sha256, writeSamples } from "./pilot-io";

const controlsName = "controls.json";
const integerToken = /^-?(?:0|[1-9]\d*)$/;

function json(text: string, file: string): unknown {
  const raw = text.replace(/^\uFEFF/, "");
  try {
    const value: unknown = JSON.parse(raw, (_key, entry, context?: { source?: string }) => {
      // A rounded Number can look like a whole kuruş even when the raw control has a fraction.
      if (typeof entry === "number" && (!integerToken.test(context?.source ?? "") || !Number.isSafeInteger(entry))) {
        throw new LedgerError("acceptance", `${file}: JSON sayıları ondalıksız, üssüz ve güvenli tam sayı olmalı.`);
      }
      return entry;
    });
    requireUniqueJsonKeys(raw);
    return value;
  } catch (error) {
    if (error instanceof LedgerError) throw error;
    if (error instanceof TrendyolJsonError && error.code === "duplicate_json_key") throw new Error(`${file}: Yinelenen JSON alanı var.`);
    throw new Error(`${file}: Geçerli bir JSON dosyası gerekli.`);
  }
}

async function verifyDirectory(dir: string) {
  const read = async (name: string, limit: number) => ({ name, csv: await readBounded(join(dir, name), limit, { regularOnly: true }) });
  const definition = await read(acceptanceName, 1_400_000);
  const plan = readAcceptance(json(definition.csv, definition.name));
  const names = new Set(await readdir(dir));
  const [controlFile, files, pages] = await Promise.all([
    read(controlsName, 1_400_000),
    Promise.all(ledgerKinds.filter((kind) => names.has(ledgerNames[kind])).map(async (kind) => ({ kind, ...await read(ledgerNames[kind], csvLimit) }))),
    Promise.all([...new Set(plan.cases.map(({ pageFile }) => pageFile))].map((name) => read(name, maxPaidOrderPageBytes))),
  ]);
  const controls = readControls(json(controlFile.csv, controlFile.name));
  const book = openBook(readLedgerPackage(files).rows);
  const byPage = new Map(pages.map(({ name, csv }) => [name, csv]));
  const orders = new Map(plan.cases.map(({ batch, paymentId, pageFile }) => [batch, readTrendyolPaidOrder(byPage.get(pageFile)!, plan.sellerId, paymentId)]));
  const inputs = [...files, controlFile, ...pages].map(({ name, csv }) => ({ name, sha256: sha256(csv) })).sort((a, b) => compareText(a.name, b.name));
  const result = assessAcceptance(book, controls, plan, orders, sha256(acceptanceEvidence(plan, inputs)));
  return { result, controls, inputs, acceptanceSha256: sha256(definition.csv) };
}

const deliveryUsage = "Kullanım: ledger:delivery-check -- DİZİN HAKEDİŞ-ÖZETİ.csv --version SÜRÜM";
async function verifyDelivery(args: string[]) {
  if (args.length === 1 && args[0] === "--help") { console.log(deliveryUsage); return; }
  const [dir, path, flag, pin, ...extra] = args;
  const version = Number(pin);
  if (!dir || !path || flag !== "--version" || !/^[1-9]\d{0,4}$/.test(pin ?? "") || version > maxLedgerEvents || extra.length) throw new Error(deliveryUsage);
  const { result, controls, acceptanceSha256 } = await verifyDirectory(dir).catch(() => {
    throw new Error("Satıcı kabul paketi okunamadı. Nedenini yetkili yerel ortamda ledger:acceptance ile inceleyin.");
  });
  const base = { rule: sellerDeliveryRule, channel: "Trendyol", currency: "TRY", authorizesIntake: false, authorizesDelivery: false, acceptanceStatus: result.status };
  if (!result.ok) {
    console.log(JSON.stringify({ ...base, status: "acceptance_blocked" }, null, 2));
    process.exitCode = 1;
    return;
  }
  const text = await readBounded(path, sellerDeliveryCsvLimit, { regularOnly: true }).catch(() => {
    throw new Error("Hakediş özeti okunamadı; sınırı aşmayan, normal bir UTF-8 CSV dosyası kullanın.");
  });
  const { ok, ...comparison } = compareSellerDelivery(text, version, controls, result.cases.flatMap(({ ledger }) => ledger ? [ledger] : []));
  const status = !ok ? "summary_mismatch" : result.dataset === "synthetic" ? "synthetic_match" : "ready_for_manual_delivery_review";
  console.log(JSON.stringify({ ...base, status, ...comparison, ...(ok ? { sourceEvidenceSha256: result.evidenceSha256, acceptanceSha256, summarySha256: sha256(text) } : {}) }, null, 2));
  if (!ok) process.exitCode = 1;
}

async function main() {
  const [action, ...args] = process.argv.slice(2);
  if (action === "delivery") return verifyDelivery(args);
  const [dir, ...extra] = args;
  if (!dir || extra.length || (action !== "sample" && action !== "verify")) throw new Error("Kullanım: ledger:acceptance-sample -- DİZİN | ledger:acceptance -- DİZİN");
  if (action === "sample") {
    await writeSamples(dir, await acceptanceFixture());
    console.log(`Sentetik satıcı kabul paketi: ${dir}`);
    return;
  }
  const { result, inputs, acceptanceSha256 } = await verifyDirectory(dir);
  console.log(JSON.stringify({ ...result, files: inputs, acceptanceSha256 }, null, 2));
  if (!result.ok) process.exitCode = 1;
}

main().catch((e) => { console.error(e instanceof Error ? e.message : "Kabul kontrolü çalıştırılamadı."); process.exitCode = 2; });
