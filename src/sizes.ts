// Sizes: people can wear more than one size per type (M or L, W30/W32, shoes 42 and 43).
//
// Stored in profiles.sizes as
//   { top: "M", bottom: "W30", shoe: "42", all: { top: ["M", "L"], bottom: ["W30", "W32"], shoe: ["42", "43"] } }
// `all` holds every size. The database matches borrows and buys against all of them (rail_sizes / rail_size_fits,
// see supabase/migrations/20261129000000_multi_size_matching.sql). The single `top`/`bottom`/`shoe` values are kept
// (first size in the list) for old profiles and anything else that reads them. Older profiles have no `all`; they
// read as one-item lists, so no data migration is needed.

export type SizeKey = "top" | "bottom" | "shoe";
export const SIZE_KEYS: SizeKey[] = ["top", "bottom", "shoe"];
export type Sizes = Partial<Record<SizeKey, string>> & { all?: Partial<Record<SizeKey, string[]>> };

export const SIZES: Record<SizeKey, string[]> = {
  top: ["XS", "S", "M", "L", "XL", "XXL"],
  bottom: ["W26", "W28", "W30", "W32", "W34", "W36"],
  shoe: ["36", "37", "38", "39", "40", "41", "42", "43", "44", "45", "46"],
};
export const SIZE_LABEL: Record<SizeKey, string> = { top: "Tops", bottom: "Bottoms (waist)", shoe: "Shoes (EU)" };

/** Every size this person wears for one type, smallest first. */
export function sizeList(s: Sizes | null | undefined, k: SizeKey): string[] {
  const all = s?.all?.[k];
  if (all?.length) return all;
  const one = s?.[k];
  return one ? [one] : [];
}

/** Turn one size on or off, keeping the list in size order and the single value in step. */
export function toggleSize(s: Sizes | null | undefined, k: SizeKey, v: string): Sizes {
  const cur = sizeList(s, k);
  const next = (cur.includes(v) ? cur.filter((x) => x !== v) : [...cur, v])
    .sort((a, b) => SIZES[k].indexOf(a) - SIZES[k].indexOf(b));
  const all = Object.fromEntries(SIZE_KEYS.map((key) => [key, key === k ? next : sizeList(s, key)])) as Record<SizeKey, string[]>;
  const out: Sizes = { all };
  for (const key of SIZE_KEYS) if (all[key][0]) out[key] = all[key][0];
  return out;
}

/** "M/L", "30/32" (waist without the W), "42/43". */
export const sizeText = (s: Sizes | null | undefined, k: SizeKey) =>
  sizeList(s, k).map((v) => (k === "bottom" ? v.replace(/^W/, "") : v)).join("/");
