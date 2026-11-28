// Fast unit tests for the pure frame-quality helpers. Run with: npm run test:unit (Node 23.6+ strips the types).
import { test } from "node:test";
import assert from "node:assert/strict";
import { contrast, gray, pickFrames, sharpness, sigDiff, signature, SIG, type Frame } from "../../src/frameFilter.ts";

const W = 64, H = 64;

/** RGBA image from a per-pixel colour function. */
function img(fn: (x: number, y: number) => [number, number, number]): Uint8ClampedArray {
  const px = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const [r, g, b] = fn(x, y), p = (y * W + x) * 4;
    px[p] = r; px[p + 1] = g; px[p + 2] = b; px[p + 3] = 255;
  }
  return px;
}
const flat = img(() => [128, 128, 128]);
const checker = img((x, y) => ((x >> 2) + (y >> 2)) % 2 ? [240, 240, 240] : [15, 15, 15]);
const gradient = img((x) => { const v = Math.round((x / (W - 1)) * 255); return [v, v, v]; });
const redLeft = img((x) => (x < W / 2 ? [220, 30, 30] : [30, 30, 220]));
const blueLeft = img((x) => (x < W / 2 ? [30, 30, 220] : [220, 30, 30]));

function frame(rgba: Uint8ClampedArray, t: number, over: Partial<Frame> = {}): Frame {
  const g = gray(rgba, W, H);
  return { jpeg: `f${t}`, sharp: sharpness(g, W, H), contrast: contrast(g), sig: signature(rgba, W, H), t, ...over };
}

test("gray uses luma weights", () => {
  const g = gray(img(() => [255, 0, 0]), W, H);
  assert.equal(g.length, W * H);
  assert.ok(Math.abs(g[0] - 0.299 * 255) < 1e-3);
});

test("sharpness: flat is zero, edges are high", () => {
  assert.equal(sharpness(gray(flat, W, H), W, H), 0);
  assert.ok(sharpness(gray(checker, W, H), W, H) > sharpness(gray(gradient, W, H), W, H));
  assert.equal(sharpness(new Float32Array(4), 2, 2), 0); // too small for a Laplacian
});

test("contrast: flat is zero, checkerboard is high", () => {
  assert.equal(contrast(gray(flat, W, H)), 0);
  assert.ok(contrast(gray(checker, W, H)) > 50);
});

test("signature is SIG*SIG*3, mean-removed, and exposure-invariant", () => {
  const s = signature(checker, W, H);
  assert.equal(s.length, SIG * SIG * 3);
  const brighter = img((x, y) => ((x >> 2) + (y >> 2)) % 2 ? [255, 255, 255] : [30, 30, 30]);
  assert.ok(sigDiff(s, signature(brighter, W, H)) < 1, "uniform brightness shift should not look like a new view");
});

test("sigDiff: identical is zero, colour swap is a new view", () => {
  const a = signature(redLeft, W, H);
  assert.equal(sigDiff(a, a), 0);
  assert.ok(sigDiff(a, signature(blueLeft, W, H)) > 12);
});

test("pickFrames: passes through 0 or 1 frames", () => {
  assert.deepEqual(pickFrames([]), []);
  const one = [frame(checker, 0)];
  assert.equal(pickFrames(one), one);
});

test("pickFrames: drops blank and blurry frames, merges duplicates keeping the sharper", () => {
  const a = frame(redLeft, 0, { sharp: 100 });
  const aSharper = frame(redLeft, 1, { sharp: 150 });
  const blank = frame(flat, 2, { sharp: 100 });
  const blurry = frame(blueLeft, 3, { sharp: 5 });
  const b = frame(blueLeft, 4, { sharp: 120 });
  const out = pickFrames([a, aSharper, blank, blurry, b]);
  assert.deepEqual(out.map((f) => f.jpeg), ["f1", "f4"]);
});

test("pickFrames: thins to max, keeping recording order", () => {
  // 20 distinct views: a vertical bar moving across the frame.
  const frames = Array.from({ length: 20 }, (_, i) => frame(img((x) => (Math.abs(x - i * 3) < 3 ? [250, 200, 0] : [0, 40, 90])), i, { sharp: 100 }));
  const out = pickFrames(frames, { blurRatio: 0.4, minContrast: 0, dupDiff: 0.01, max: 5, min: 3 });
  assert.equal(out.length, 5);
  assert.deepEqual(out.map((f) => f.t), [...out.map((f) => f.t)].sort((x, y) => x - y));
  assert.equal(out[0].t, 0);
  assert.equal(out[4].t, 19);
});
