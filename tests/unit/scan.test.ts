// Unit tests for wardrobe-scan helpers (issue #10). Run with: npm run test:unit
import { test } from "node:test";
import assert from "node:assert/strict";
import { dedupe, itemKey, namesText, normName, readScan, sampleTimes, type Existing, type Found } from "../../src/scan.ts";

const tee: Found = { name: "Black tee", category: "top", color: "#1d1d1f" };
const jeans: Found = { name: "Blue jeans", category: "bottom", color: "#2c4a74" };
const H = 60 * 60 * 1000;
const NOW = Date.parse("2026-11-28T18:00:00Z");
const at = (ms: number) => new Date(ms).toISOString();

test("readScan: items come through", () => {
  assert.deepEqual(readScan({ items: [tee, jeans], demo: false }), { kind: "items", items: [tee, jeans] });
});

test("readScan: demo results are never saved", () => {
  const r = readScan({ items: [tee, jeans], demo: true, error: "AI unavailable, showing a guess." });
  assert.equal(r.kind, "error");
});

test("readScan: an error with no items is an error, not 'no clothes'", () => {
  assert.deepEqual(readScan({ items: [], error: "Couldn't read that right now." }), { kind: "error", message: "Couldn't read that right now." });
});

test("readScan: a failed request is an error", () => {
  assert.equal(readScan(null, new Error("FunctionsHttpError")).kind, "error");
  assert.equal(readScan(undefined, "timeout").kind, "error");
});

test("readScan: nothing found is 'empty'", () => {
  assert.deepEqual(readScan({ items: [] }), { kind: "empty" });
  assert.deepEqual(readScan({}), { kind: "empty" });
});

test("readScan: drops items with no name", () => {
  assert.deepEqual(readScan({ items: [{ ...tee, name: "  " }, jeans] }), { kind: "items", items: [jeans] });
});

test("normName and itemKey ignore case, spacing and punctuation", () => {
  assert.equal(normName("  Navy  Rain-Jacket! "), "navy rain jacket");
  assert.equal(normName("Crème knit"), "creme knit");
  assert.equal(itemKey({ name: "Black Tee", category: "top" }), itemKey({ name: "black  tee.", category: "top" }));
  assert.notEqual(itemKey({ name: "Black tee", category: "top" }), itemKey({ name: "Black tee", category: "dress" }));
});

test("dedupe: repeats within one scan are merged, keeping the first", () => {
  const { fresh, skipped } = dedupe([{ ...tee, photo: 2 }, { ...tee, name: "black TEE", photo: 5 }, jeans], [], NOW);
  assert.deepEqual(fresh.map((f) => f.photo ?? null), [2, null]);
  assert.equal(skipped, 1);
});

test("dedupe: a retried or resumed scan doesn't add items twice", () => {
  const savedByFirstTry: Existing[] = [{ name: "Black tee", category: "top", created_at: at(NOW + 30_000) }, { name: "Blue jeans", category: "bottom", created_at: at(NOW + 30_000) }];
  const { fresh, skipped } = dedupe([tee, jeans], savedByFirstTry, NOW);
  assert.equal(fresh.length, 0);
  assert.equal(skipped, 2);
});

test("dedupe: items added earlier the same day are skipped, older ones aren't", () => {
  const existing: Existing[] = [{ name: "Black tee", category: "top", created_at: at(NOW - 2 * H) }, { name: "Blue jeans", category: "bottom", created_at: at(NOW - 48 * H) }];
  const { fresh, skipped } = dedupe([tee, jeans], existing, NOW);
  assert.deepEqual(fresh, [jeans]);
  assert.equal(skipped, 1);
});

test("namesText lists up to 6 names", () => {
  assert.equal(namesText([tee, jeans]), "black tee, blue jeans.");
  const many = Array.from({ length: 8 }, (_, i) => ({ name: `Item ${i}` }));
  assert.equal(namesText(many), "item 0, item 1, item 2, item 3, item 4, item 5…");
});

test("sampleTimes: about one frame per second, capped, inside the clip", () => {
  const t = sampleTimes(12);
  assert.equal(t.length, 12);
  assert.ok(t.every((x) => x > 0 && x < 12));
  assert.equal(sampleTimes(120).length, 30);
  assert.equal(sampleTimes(0.4).length, 1);
  assert.equal(sampleTimes(NaN).length, 5);
});
