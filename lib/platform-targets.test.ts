import assert from "node:assert/strict";
import { test } from "node:test";
import { channels } from "./commerce";
import { ledgerHeaders, readLedgerFile } from "./ledger/input";
import { LedgerError } from "./ledger/model";
import { platformGroups, platformTargets } from "./platform-targets";

test("the product catalog retains local launch targets and adds the extended global roadmap without implying connectors", () => {
  const byGroup = (group: typeof platformGroups[number]["id"]) => platformTargets.filter((target) => target.group === group).map(({ id }) => id);
  assert.deepEqual(byGroup("marketplace"), ["trendyol-tr", "trendyol-global", "hepsiburada", "amazon", "n11", "pazarama", "ebay", "etsy", "walmart-marketplace", "tiktok-shop"]);
  assert.deepEqual(byGroup("storefront"), ["ikas", "shopify", "woocommerce"]);
  const extended = new Set(["ebay", "etsy", "walmart-marketplace", "tiktok-shop"]);
  assert.ok(platformTargets.filter(({ id }) => extended.has(id)).every(({ stage }) => stage === "planned"));
  assert.equal(new Set(platformTargets.map(({ id }) => id)).size, platformTargets.length);
  assert.deepEqual(platformTargets.filter(({ provider }) => provider === "trendyol").map(({ id }) => id), ["trendyol-tr", "trendyol-global"]);
  assert.notEqual(platformTargets.find(({ id }) => id === "n11")?.provider, platformTargets.find(({ id }) => id === "pazarama")?.provider);
  assert.deepEqual(platformTargets.filter(({ stage }) => stage === "synthetic-pilot").map(({ id }) => id), ["trendyol-tr"]);
});

test("platform goals do not expand or alias the pilot's TRY ledger import contract", () => {
  assert.deepEqual(channels, ["Trendyol", "Hepsiburada", "Web mağazası"]);
  const sale = (channel: string) => readLedgerFile({
    kind: "sale", name: "synthetic.csv",
    csv: `${ledgerHeaders.sale.join(",")}\nS1,2026-10-01,${channel},O1,L1,SKU1,Test,1,10.00,0.00\n`,
  });
  for (const channel of channels) assert.equal(sale(channel)[0].event.channel, channel);
  for (const { id, label } of platformTargets) {
    for (const value of [id, label].filter((name) => !channels.some((channel) => channel === name))) {
      assert.throws(() => sale(value), (error) => error instanceof LedgerError && /Tanınmayan satış kanalı/.test(error.message));
    }
  }
});
