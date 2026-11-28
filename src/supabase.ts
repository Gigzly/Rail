import { createClient } from "@supabase/supabase-js";

// Publishable (public) values, so the app also builds on hosts without env vars (Lovable, Netlify).
export const SUPABASE_URL = (import.meta.env.VITE_SUPABASE_URL as string) || "https://vjvacusyadeuctivcirn.supabase.co";
export const SUPABASE_KEY = (import.meta.env.VITE_SUPABASE_KEY as string) || "sb_publishable_x_lIBuU8yRg0dtpjgTkrKQ_kC90xYrt";
export const sb = createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { persistSession: true, autoRefreshToken: true } });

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
