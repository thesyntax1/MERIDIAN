import assert from "node:assert/strict";
import controls from "../fixtures/stock/controls.json";
import { buildStockPlan } from "../lib/replenishment/plan";
import { sampleSettings } from "../lib/replenishment/sample";
import { sha256, writeSamples } from "./pilot-io";
import { readStockFixture, stockFixture } from "./stock-fixture";

async function main() {
  const [action, dir, ...extra] = process.argv.slice(2);
  if (!dir || !["sample", "verify"].includes(action) || extra.length) throw new Error("Kullanım: stock:sample -- DİZİN | stock:verify -- DİZİN");
  if (action === "sample") {
    await writeSamples(dir, stockFixture);
    console.log(`Sentetik stok kesimi ve plan CSV’leri: ${dir}`);
    return;
  }
  const { stock, date, inputs, files, inventory } = await readStockFixture(dir);
  const { asOf, totals: { spend, remaining, unforecastable, needsOrder, earlyRisk }, rows } = buildStockPlan(stock, date, inputs, sampleSettings);
  const actual = { asOf, spend, remaining, unforecastable, needsOrder, earlyRisk,
    plans: rows.map((p) => ({ sku: p.sku, state: p.state, early: p.earlyShort, need: p.afterArrivalNeed, suggested: p.suggested, funded: p.funded, overdue: p.overdue })).sort((a, b) => a.sku.localeCompare(b.sku, "en")),
  };
  try { assert.deepEqual(actual, controls); }
  catch (error) { console.error((error as Error).message); process.exitCode = 1; return; }
  console.log(JSON.stringify({ ok: true, ...actual, files: [inventory, ...files].map(({ name, csv }) => ({ name, sha256: sha256(csv) })) }, null, 2));
}

main().catch((error) => { console.error(error instanceof Error ? error.message : "Stok kontrolü çalıştırılamadı."); process.exitCode = 2; });
