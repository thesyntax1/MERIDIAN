import assert from "node:assert/strict";
import { join } from "node:path";
import controls from "../fixtures/cash/controls.json";
import { buildCashCalendar } from "../lib/cash/calendar";
import { readSchedule, scheduleName } from "../lib/cash/input";
import { maxScheduleBytes } from "../lib/cash/model";
import { cashSampleDue, cashSampleFile, cashSampleSettings } from "../lib/cash/sample";
import { csvLimit } from "../lib/csv";
import { openBook } from "../lib/ledger/book";
import { ledgerNames, readLedgerPackage } from "../lib/ledger/input";
import { ledgerKinds } from "../lib/ledger/model";
import { sampleFiles } from "../lib/ledger/sample";
import { buildStockPlan } from "../lib/replenishment/plan";
import { sampleSettings } from "../lib/replenishment/sample";
import { readBounded, sha256, writeSamples } from "./pilot-io";
import { readStockFixture, stockFixture } from "./stock-fixture";

async function main() {
  const [action, dir, ...extra] = process.argv.slice(2);
  if (!dir || !["sample", "verify"].includes(action) || extra.length) throw new Error("Kullanım: cash:sample -- DİZİN | cash:verify -- DİZİN");
  if (action === "sample") {
    await writeSamples(dir, [...sampleFiles, ...stockFixture, cashSampleFile]);
    console.log(`Sentetik defter, stok kesimi, plan ve vade çizelgesi: ${dir}`);
    return;
  }
  const finance = await Promise.all(ledgerKinds.map(async (kind) => ({ kind, name: ledgerNames[kind], csv: await readBounded(join(dir, ledgerNames[kind]), csvLimit) })));
  const cash = { name: scheduleName, csv: await readBounded(join(dir, scheduleName), maxScheduleBytes) };
  const { inputs, stock, date, inventory, files } = await readStockFixture(dir);
  const p = buildStockPlan(stock, date, inputs, sampleSettings);
  const book = openBook(readLedgerPackage(finance).rows);
  const r = buildCashCalendar({ book, version: 1, settings: cashSampleSettings, schedule: readSchedule(cash).lines,
    purchase: { id: "fixture", revision: "fixture", stockDate: date, due: cashSampleDue, cost: p.totals.spend, skuCount: p.totals.fundedCount } });
  const actual = { asOf: r.settings.asOf, basket: p.totals.spend, eligiblePayout: r.exposure.eligible,
    missingStatement: r.rows.filter(({ state }) => state === "missing_statement").map(({ line }) => line.id),
    baseClosing: r.tracks.base.closing, stressClosing: r.tracks.stress.closing, stressMin: r.tracks.stress.minimum,
    stressFirstBreach: r.tracks.stress.firstBelow, stressDaysBelow: r.tracks.stress.daysBelow, stressGap: r.tracks.stress.gap,
    stressPaymentLimit: r.paymentRoom?.stress.limit, stressFirstFit: r.paymentRoom?.stress.firstFit };
  try { assert.deepEqual(actual, controls); }
  catch (e) { console.error((e as Error).message); process.exitCode = 1; return; }
  console.log(JSON.stringify({ ok: true, ...actual, files: [...finance, inventory, ...files, cash].map(({ name, csv }) => ({ name, sha256: sha256(csv) })) }, null, 2));
}

main().catch((e) => { console.error(e instanceof Error ? e.message : "Nakit planı kontrolü çalıştırılamadı."); process.exitCode = 2; });
