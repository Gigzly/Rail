// Unit tests for adding clothes by hand (issue #16). Run with: npm run test:unit
import { test } from "node:test";
import assert from "node:assert/strict";
import { COLORS, emptyRow, guessCat, guessColor, guessWaterproof, rowsProblem, sizeOptions, withName } from "../../src/manual.ts";

test("guessCat reads the type from the name", () => {
  assert.equal(guessCat("Navy rain jacket"), "jacket");
  assert.equal(guessCat("white trainers"), "shoes");
  assert.equal(guessCat("Black skinny jeans"), "bottom");
  assert.equal(guessCat("Grey hoodie"), "top");
  assert.equal(guessCat("Floral summer dress"), "dress");
  assert.equal(guessCat("Leather belt"), null);
});

test("guessColor finds colour words and aliases", () => {
  assert.deepEqual(guessColor("Navy rain jacket"), { name: "Navy", hex: COLORS.navy });
  assert.deepEqual(guessColor("light gray tee"), { name: "Grey", hex: COLORS.grey });
  assert.deepEqual(guessColor("Burgundy jumper"), { name: "Red", hex: COLORS.red });
  assert.equal(guessColor("Striped shirt"), null);
  assert.equal(guessColor("Redwood boots"), null, "only whole words");
});

test("guessWaterproof", () => {
  assert.equal(guessWaterproof("Navy rain jacket"), true);
  assert.equal(guessWaterproof("Gore-Tex boots"), true);
  assert.equal(guessWaterproof("Brainy tee"), false);
});

test("typing a name fills in type, colour and waterproof", () => {
  const r = withName(emptyRow(), "Navy rain jacket");
  assert.equal(r.category, "jacket");
  assert.equal(r.color, COLORS.navy);
  assert.equal(r.color_name, "Navy");
  assert.equal(r.waterproof, true);
});

test("typing never overrides a type or colour the person picked", () => {
  const picked = { ...emptyRow(), category: "dress" as const, color: COLORS.pink, touched: { category: true, color: true } };
  const r = withName(picked, "Black tee");
  assert.equal(r.category, "dress");
  assert.equal(r.color, COLORS.pink);
});

test("a size that doesn't fit the new type is cleared", () => {
  const r = withName({ ...emptyRow(), size: "M" }, "Black jeans");
  assert.equal(r.category, "bottom");
  assert.equal(r.size, undefined);
  const keep = withName({ ...emptyRow(), size: "M" }, "Black tee");
  assert.equal(keep.size, "M");
});

test("sizeOptions match the type", () => {
  assert.ok(sizeOptions("top").includes("M"));
  assert.ok(sizeOptions("jacket").includes("L"));
  assert.ok(sizeOptions("bottom").includes("W32"));
  assert.ok(sizeOptions("shoes").includes("42"));
  assert.deepEqual(sizeOptions("other"), []);
});

test("rowsProblem explains what's missing", () => {
  assert.match(rowsProblem([emptyRow()])!, /name/i);
  assert.match(rowsProblem([withName(emptyRow(), "Black tee"), emptyRow(), emptyRow()])!, /2 still need a name/);
  assert.equal(rowsProblem([withName(emptyRow(), "Black tee")]), null);
  assert.match(rowsProblem([{ ...withName(emptyRow(), "Black tee"), keep: false }])!, /at least one/);
  assert.equal(rowsProblem([withName(emptyRow(), "Black tee"), { ...emptyRow(), keep: false }]), null, "removed rows don't need a name");
});
