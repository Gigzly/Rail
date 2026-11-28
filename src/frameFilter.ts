/** Frame quality for the wardrobe recorder: sharpness (blur) and a tiny signature (near-duplicates). Pure functions, no DOM. */

export type Frame = { jpeg: string; sharp: number; contrast: number; sig: Float32Array; t: number };

export const SIG = 16; // signature is SIG x SIG grayscale

/** RGBA pixels → grayscale (0–255). */
export function gray(rgba: Uint8ClampedArray, w: number, h: number): Float32Array {
  const g = new Float32Array(w * h);
  for (let i = 0, p = 0; i < g.length; i++, p += 4) g[i] = 0.299 * rgba[p] + 0.587 * rgba[p + 1] + 0.114 * rgba[p + 2];
  return g;
}

/** Variance of the Laplacian: high for crisp edges, low for motion blur or out-of-focus frames. */
export function sharpness(g: Float32Array, w: number, h: number): number {
  let n = 0, sum = 0, sq = 0;
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      const l = 4 * g[i] - g[i - 1] - g[i + 1] - g[i - w] - g[i + w];
      sum += l; sq += l * l; n++;
    }
  }
  if (!n) return 0;
  const m = sum / n;
  return sq / n - m * m;
}

/** Standard deviation of brightness: near zero for a covered lens, a blank wall or a black frame. */
export function contrast(g: Float32Array): number {
  let sum = 0, sq = 0;
  for (const v of g) { sum += v; sq += v * v; }
  const m = sum / g.length;
  return Math.sqrt(Math.max(0, sq / g.length - m * m));
}

/**
 * Colour thumbnail (SIG x SIG x RGB), smoothed, with each channel's mean removed so exposure and white-balance drift
 * don't count as "different". Colour matters: a rail of same-shaped shirts looks identical in grayscale.
 */
export function signature(rgba: Uint8ClampedArray, w: number, h: number): Float32Array {
  const N = SIG * SIG, out = new Float32Array(3 * N), s = new Float32Array(N);
  for (let c = 0; c < 3; c++) {
    for (let by = 0; by < SIG; by++) {
      const y0 = Math.floor((by * h) / SIG), y1 = Math.max(y0 + 1, Math.floor(((by + 1) * h) / SIG));
      for (let bx = 0; bx < SIG; bx++) {
        const x0 = Math.floor((bx * w) / SIG), x1 = Math.max(x0 + 1, Math.floor(((bx + 1) * w) / SIG));
        let t = 0;
        for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) t += rgba[(y * w + x) * 4 + c];
        s[by * SIG + bx] = t / ((y1 - y0) * (x1 - x0));
      }
    }
    // 3x3 smoothing: stripes and knits alias badly at this size, so a few pixels of shake would otherwise look like a new view.
    let m = 0;
    for (let y = 0; y < SIG; y++) for (let x = 0; x < SIG; x++) {
      let t = 0, n = 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const yy = y + dy, xx = x + dx;
        if (yy >= 0 && yy < SIG && xx >= 0 && xx < SIG) { t += s[yy * SIG + xx]; n++; }
      }
      out[c * N + y * SIG + x] = t / n; m += t / n;
    }
    m /= N;
    for (let i = 0; i < N; i++) out[c * N + i] -= m;
  }
  return out;
}

/**
 * Mean absolute difference between two signatures (0 = identical, roughly 0–60 in practice).
 * Takes the best of small offsets (up to one cell, about 6% of the frame) so hand shake doesn't make a view look new.
 */
export function sigDiff(a: Float32Array, b: Float32Array): number {
  const N = SIG * SIG;
  let best = Infinity;
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      let d = 0, n = 0;
      for (let c = 0; c < 3; c++) {
        for (let y = Math.max(0, dy); y < SIG + Math.min(0, dy); y++) {
          for (let x = Math.max(0, dx); x < SIG + Math.min(0, dx); x++) { d += Math.abs(a[c * N + y * SIG + x] - b[c * N + (y - dy) * SIG + (x - dx)]); n++; }
        }
      }
      best = Math.min(best, d / n);
    }
  }
  return best;
}

const median = (xs: number[]) => { const s = [...xs].sort((a, b) => a - b); const k = s.length >> 1; return s.length % 2 ? s[k] : (s[k - 1] + s[k]) / 2; };

export const TUNING = {
  blurRatio: 0.4,  // drop frames under 40% of the clip's median sharpness
  minContrast: 6,  // drop near-blank frames
  dupDiff: 12,     // signatures closer than this show the same view (shake ≈ 7–8, a new view ≈ 23+)
  max: 12,         // most frames sent to the model
  min: 3,          // never return fewer than this if the clip had them
};

/**
 * Pick the frames worth sending: drop blank and blurry ones, merge near-duplicates (keeping the sharper),
 * then thin evenly to `max`. Order follows the recording.
 */
export function pickFrames(frames: Frame[], tune = TUNING): Frame[] {
  if (frames.length <= 1) return frames;
  const lit = frames.filter((f) => f.contrast >= tune.minContrast);
  const pool = lit.length ? lit : frames;
  const m = median(pool.map((f) => f.sharp));
  let sharp = pool.filter((f) => f.sharp >= m * tune.blurRatio);
  if (sharp.length < Math.min(tune.min, pool.length)) sharp = [...pool].sort((a, b) => b.sharp - a.sharp).slice(0, Math.min(tune.min, pool.length)).sort((a, b) => a.t - b.t);

  // Compare with every kept frame, not just the last one, so sweeping back over the same shelf doesn't add it twice.
  const kept: Frame[] = [];
  for (const f of sharp) {
    let best = -1, bestD = Infinity;
    for (let i = 0; i < kept.length; i++) { const d = sigDiff(f.sig, kept[i].sig); if (d < bestD) { bestD = d; best = i; } }
    if (best >= 0 && bestD < tune.dupDiff) { if (f.sharp > kept[best].sharp) kept[best] = f; }
    else kept.push(f);
  }
  kept.sort((a, b) => a.t - b.t);
  if (kept.length <= tune.max) return kept;
  return Array.from({ length: tune.max }, (_, i) => kept[Math.round((i * (kept.length - 1)) / (tune.max - 1))]);
}
