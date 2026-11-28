// Unit tests for the multi-size helpers (issue #5). Run with: npm run test:unit
import { test } from "node:test";
import assert from "node:assert/strict";
import { sizeList, sizeText, toggleSize } from "../../src/sizes.ts";

test("old single-size profiles read as one-item lists", () => {
  assert.deepEqual(sizeList({ top: "M" }, "top"), ["M"]);
  assert.deepEqual(sizeList({}, "shoe"), []);
  assert.deepEqual(sizeList(null, "bottom"), []);
});

test("adding a size keeps the other types and the single values", () => {
  const s = toggleSize({ top: "M", bottom: "W32", shoe: "43" }, "top", "L");
  assert.deepEqual(s.all, { top: ["M", "L"], bottom: ["W32"], shoe: ["43"] });
  assert.equal(s.top, "M");
  assert.equal(s.bottom, "W32");
  assert.equal(s.shoe, "43");
});

test("sizes stay in size order and the single value is the smallest", () => {
  let s = toggleSize({ top: "L" }, "top", "M");
  s = toggleSize(s, "top", "XS");
  assert.deepEqual(s.all?.top, ["XS", "M", "L"]);
  assert.equal(s.top, "XS");
});

test("removing a size updates the single value", () => {
  const s = toggleSize({ all: { top: ["S", "M"] }, top: "S" }, "top", "S");
  assert.deepEqual(s.all?.top, ["M"]);
  assert.equal(s.top, "M");
});

test("removing the last size leaves an empty list and no single value", () => {
  const s = toggleSize({ shoe: "43" }, "shoe", "43");
  assert.deepEqual(s.all?.shoe, []);
  assert.equal(s.shoe, undefined);
});

test("sizeText joins sizes and drops the W from waists", () => {
  assert.equal(sizeText({ all: { bottom: ["W30", "W32"] } }, "bottom"), "30/32");
  assert.equal(sizeText({ all: { top: ["M", "L"] } }, "top"), "M/L");
  assert.equal(sizeText({ shoe: "42" }, "shoe"), "42");
});
