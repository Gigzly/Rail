// Pure helpers for wardrobe scans (photo, pile, receipt, video). No DOM or Supabase, so they're unit tested.

export type Found = {
  name: string; category: string; color: string; color_name?: string; size?: string; brand?: string; waterproof?: boolean;
  /** Index of the photo/frame where the item is seen best. */
  photo?: number;
  /** The AI thinks that photo works as the item's picture (one clear item). Otherwise a clean shot is made. */
  photo_ok?: boolean;
};
export type Existing = { name: string; category: string; created_at: string };

export type ScanResult =
  | { kind: "items"; items: Found[] }
  | { kind: "empty" }
  | { kind: "error"; message: string };

/** Items saved this recently count as "the same scan" when a scan is retried or resumed after a restart. */
export const DUP_WINDOW_MS = 24 * 60 * 60 * 1000;

const FAILED = "Couldn't read that right now. Try again in a moment.";

/**
 * Turn a `rail-ai` reply into what to do next. Demo results and errors are never saved as clothes: that's how fake
 * "Grey hoodie, Blue jeans…" items used to end up in people's wardrobes.
 */
export function readScan(data: unknown, invokeError?: unknown): ScanResult {
  if (invokeError) return { kind: "error", message: FAILED };
  const d = (data ?? {}) as { items?: unknown; error?: unknown; demo?: unknown };
  const items = Array.isArray(d.items) ? (d.items as Found[]).filter((i) => i && typeof i.name === "string" && i.name.trim()) : [];
  if (d.demo) return { kind: "error", message: "Rail's AI isn't available right now, so nothing was added. Try again later." };
  if (d.error && !items.length) return { kind: "error", message: typeof d.error === "string" ? d.error : FAILED };
  if (!items.length) return { kind: "empty" };
  return { kind: "items", items };
}

/** "Navy  Rain-Jacket!" → "navy rain jacket". */
export const normName = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
export const itemKey = (i: { name: string; category: string }) => `${normName(i.name)}|${i.category}`;

/**
 * Drop duplicates before saving:
 * - within one scan (the AI sometimes lists the same item twice across frames), keeping the first;
 * - against items the person already got in the last `DUP_WINDOW_MS` before this scan started, or since. That makes a
 *   retried or resumed scan safe: anything it already saved is skipped instead of added twice.
 */
export function dedupe(found: Found[], existing: Existing[], scanStartedAt: number, windowMs = DUP_WINDOW_MS) {
  const recent = new Set(existing.filter((e) => Date.parse(e.created_at) >= scanStartedAt - windowMs).map(itemKey));
  const seen = new Set<string>();
  const fresh: Found[] = [];
  let skipped = 0;
  for (const f of found) {
    const k = itemKey(f);
    if (seen.has(k) || recent.has(k)) { skipped++; continue; }
    seen.add(k); fresh.push(f);
  }
  return { fresh, skipped };
}

/** "black tee, blue jeans, grey hoodie…" for Rail's message. */
export function namesText(items: { name: string }[], max = 6) {
  const names = items.slice(0, max).map((i) => i.name.toLowerCase()).join(", ");
  return names + (items.length > max ? "…" : ".");
}

/** Spread up to `max` sample times (seconds) over a clip, about one per second. */
export function sampleTimes(duration: number, max = 30): number[] {
  const d = Number.isFinite(duration) && duration > 0 ? duration : 5;
  const n = Math.max(1, Math.min(max, Math.round(d)));
  return Array.from({ length: n }, (_, i) => Math.min(d - 0.05, ((i + 0.5) * d) / n));
}
