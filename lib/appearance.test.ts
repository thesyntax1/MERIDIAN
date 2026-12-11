import assert from "node:assert/strict";
import { test } from "node:test";
import { runInNewContext } from "node:vm";
import { appearanceBootstrap, appearanceKey, defaultAppearance, readAppearance, resolveTheme } from "./appearance";

test("appearance is versioned local preference with per-field defaults and no truthy coercion", () => {
  for (const input of [null, "bad", "5", "true", "[]", "{}", '{"theme":[],"density":"unknown","collapsed":"true"}'])
    assert.deepEqual(readAppearance(input), defaultAppearance);
  assert.deepEqual(readAppearance('{"theme":"system","density":"compact","collapsed":true,"other":"ignored"}'), { theme: "system", density: "compact", collapsed: true });
  assert.deepEqual(readAppearance('{"theme":"dark","density":1}'), { ...defaultAppearance, theme: "dark" });
  assert.equal(resolveTheme("light", true), "light");
  assert.equal(resolveTheme("dark", false), "dark");
  assert.equal(resolveTheme("system", false), "light");
  assert.equal(resolveTheme("system", true), "dark");
});

test("first paint stays in agreement with hydrated appearance and blocked storage is harmless", () => {
  for (const raw of [null, "broken", '{}', '{"theme":"light","density":"compact"}', '{"theme":"dark"}', '{"theme":"system","density":"compact","collapsed":true}']) {
    for (const dark of [true, false]) {
      const dataset: Record<string, string> = {};
      runInNewContext(appearanceBootstrap, { document: { documentElement: { dataset } },
        localStorage: { getItem(key: string) { assert.equal(key, appearanceKey); return raw; } }, matchMedia: () => ({ matches: dark }) });
      const expected = readAppearance(raw);
      assert.equal(dataset.theme ?? "light", resolveTheme(expected.theme, dark));
      assert.equal(dataset.density ?? "comfortable", expected.density);
      assert.equal(dataset.rail === "collapsed", expected.collapsed);
    }
  }
  assert.doesNotThrow(() => runInNewContext(appearanceBootstrap, { localStorage: { getItem() { throw new Error("storage disabled"); } } }));
});
