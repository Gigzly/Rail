import { createClient } from "@supabase/supabase-js";

// Rail's own backend. Pinned on purpose: hosts like Lovable inject their own VITE_SUPABASE_* values
// for a different database, which would send logins to the wrong place. These are public (publishable) values.
export const SUPABASE_URL = "https://vjvacusyadeuctivcirn.supabase.co";
export const SUPABASE_KEY = "sb_publishable_x_lIBuU8yRg0dtpjgTkrKQ_kC90xYrt";
// "Remember me": the session lives in localStorage (survives closing the app) or sessionStorage (this tab only).
const REMEMBER_KEY = "rail-remember";
const store = (pick: () => Storage): Storage | null => { try { const s = pick(); s.length; return s; } catch { return null; } };
const local = store(() => window.localStorage);
const tab = store(() => window.sessionStorage);
const memory = new Map<string, string>(); // last resort when the browser blocks storage (private mode, embedded previews)
export const getRemember = () => local?.getItem(REMEMBER_KEY) !== "0";
export const setRemember = (on: boolean) => {
  try { local?.setItem(REMEMBER_KEY, on ? "1" : "0"); } catch { /* storage blocked */ }
  // Ask the browser not to evict our storage, so a remembered login sticks.
  if (on) void navigator.storage?.persist?.().catch(() => false);
};
const authStorage = {
  getItem: (k: string) => {
    try { return (getRemember() ? local : tab)?.getItem(k) ?? memory.get(k) ?? null; } catch { return memory.get(k) ?? null; }
  },
  setItem: (k: string, v: string) => {
    memory.set(k, v);
    const [keep, drop] = getRemember() ? [local, tab] : [tab, local];
    try { keep?.setItem(k, v); drop?.removeItem(k); } catch { /* quota or blocked: memory copy still works */ }
  },
  removeItem: (k: string) => {
    memory.delete(k);
    try { local?.removeItem(k); tab?.removeItem(k); } catch { /* storage blocked */ }
  },
};
export const sb = createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, storage: authStorage } });

export const eur = (n: number | null | undefined) => "€" + (Math.round(Number(n ?? 0) * 100) / 100).toString().replace(/\.0+$/, "");
export const dayName = (d: string | Date) => new Date(d).toLocaleDateString("en-IE", { weekday: "short" });
export const timeStr = (d: string | Date) =>
  new Date(d).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", hour12: true }).replace(":00", "").replace(" ", "").toLowerCase();
export const sameDay = (a: Date, b: Date) => a.toDateString() === b.toDateString();
export const monthsSince = (d: string | null) => {
  if (!d) return 6;
  return Math.max(1, Math.round((Date.now() - new Date(d).getTime()) / (30.4 * 86400000)));
};
export const ago = (d: string) => {
  const s = (Date.now() - new Date(d).getTime()) / 1000;
  if (s < 60) return "now";
  if (s < 3600) return Math.floor(s / 60) + "m";
  if (s < 86400) return Math.floor(s / 3600) + "h";
  return dayName(d);
};
