import assert from "node:assert/strict";
import { test } from "node:test";
import { searchKey, searchRank } from "./search";

test("command search folds Turkish dotted/dotless i, diacritics and excess spaces", () => {
  assert.equal(searchKey("  SATIŞ\tKÂRLILIĞI "), "satis karliligi");
  assert.equal(searchKey("TEDARİKÇİ"), searchKey("tedarikci"));
  assert.equal(searchKey(" Şube  SKU-019 "), "sube sku-019");
});

test("command search ranks exact page names and SKUs ahead of partial words", () => {
  const rank = (needle: string, label: string, context?: string) => searchRank(searchKey(needle), label, context);
  assert.equal(rank("nakit takvimi", "Nakit takvimi"), 0);
  assert.equal(rank("nakit", "Nakit takvimi"), 1);
  assert.equal(rank("takvimi", "Nakit takvimi"), 2);
  assert.equal(rank("sku-101", "Kamp Termosu", "SKU-101"), 0);
  assert.equal(rank("stok sepeti", "Stok planlayıcı", "alım sepeti"), 3);
  assert.equal(rank("irsaliye", "Nakit takvimi", "kasa ödeme"), Infinity);
  assert.equal(rank("\t", "Nakit takvimi"), Infinity);
});
