// Pure helpers for adding clothes by hand (issue #16). No DOM or Supabase, so they're unit tested.
import { SIZES } from "./sizes.ts";
import type { Category } from "./types";

export const CATEGORIES: Category[] = ["top", "bottom", "jacket", "shoes", "dress", "other"];

/** Swatches for the colour picker (also used to guess a colour from the name). */
export const COLORS: Record<string, string> = {
  black: "#1d1d1f", white: "#f2f2f0", grey: "#7a7a7c", navy: "#22324f", blue: "#2c4a74", green: "#3f5a3a", olive: "#5c5f36",
  khaki: "#6f7146", brown: "#6b4a32", beige: "#d8c8a8", cream: "#efe4cf", red: "#9b2d30", pink: "#e8a0b0", yellow: "#e8c547",
};
const ALIASES: Record<string, string> = { gray: "grey", tan: "beige", camel: "beige", denim: "blue", burgundy: "red", maroon: "red" };
export const DEFAULT_COLOR = "#8a8a8a";

/** "Black rain jacket" → jacket. Null when the name doesn't say. */
export function guessCat(name: string): Category | null {
  const l = name.toLowerCase();
  if (/jacket|coat|parka|puffer|blazer|raincoat|gilet|fleece|anorak|\bmac\b/.test(l)) return "jacket";
  if (/shoe|boot|trainer|sneaker|heel|loafer|sandal|slipper/.test(l)) return "shoes";
  if (/dress/.test(l)) return "dress";
  if (/jean|trouser|pant|skirt|short|chino|legging|jogger/.test(l)) return "bottom";
  if (/tee\b|t-shirt|shirt|top\b|jumper|hoodie|sweat|knit|blouse|cardigan|polo|vest/.test(l)) return "top";
  return null;
}

/** "Navy rain jacket" → { name: "Navy", hex }. Null when there's no colour word. */
export function guessColor(name: string): { name: string; hex: string } | null {
  const words = Object.keys(COLORS).concat(Object.keys(ALIASES));
  const m = name.toLowerCase().match(new RegExp(`\\b(${words.join("|")})\\b`));
  if (!m) return null;
  const key = ALIASES[m[1]] ?? m[1];
  return { name: key[0].toUpperCase() + key.slice(1), hex: COLORS[key] };
}

export const guessWaterproof = (name: string) => /\brain\b|raincoat|waterproof|\bmac\b|anorak|gore-?tex/i.test(name);

/** Which size chips fit a type: tops, jackets and dresses use letter sizes, bottoms waist sizes, shoes EU sizes. */
export function sizeOptions(cat: Category): string[] {
  if (cat === "bottom") return SIZES.bottom;
  if (cat === "shoes") return SIZES.shoe;
  if (cat === "other") return [];
  return SIZES.top;
}

export type ManualRow = {
  name: string; category: Category; color: string; color_name?: string; size?: string; brand?: string; waterproof?: boolean;
  /** Base64 JPEG chosen for this row. */
  photo?: string | null;
  keep: boolean;
  /** Set once the person picks type/colour themselves, so typing the name stops overwriting them. */
  touched?: { category?: boolean; color?: boolean; waterproof?: boolean };
};

export const emptyRow = (photo: string | null = null): ManualRow => ({ name: "", category: "top", color: DEFAULT_COLOR, keep: true, photo });

/** Apply a new name, guessing type, colour and waterproof unless the person already chose them. */
export function withName(row: ManualRow, name: string): ManualRow {
  const t = row.touched ?? {};
  const next: ManualRow = { ...row, name };
  const cat = guessCat(name);
  if (cat && !t.category) next.category = cat;
  const col = guessColor(name);
  if (col && !t.color) { next.color = col.hex; next.color_name = col.name; }
  if (!t.waterproof) next.waterproof = guessWaterproof(name);
  // A size picked for one type doesn't carry over to a type with different sizes.
  if (next.size && !sizeOptions(next.category).includes(next.size)) next.size = undefined;
  return next;
}

/** Why the rows can't be saved yet, or null when they can. */
export function rowsProblem(rows: ManualRow[]): string | null {
  const kept = rows.filter((r) => r.keep);
  if (!kept.length) return "Keep at least one item to add.";
  const unnamed = kept.filter((r) => !r.name.trim()).length;
  if (unnamed) return unnamed === 1 && kept.length === 1 ? "Give it a name, e.g. Navy rain jacket." : `Name every item first (${unnamed} still need a name).`;
  return null;
}
