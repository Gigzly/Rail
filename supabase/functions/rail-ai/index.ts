import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import Anthropic from "npm:@anthropic-ai/sdk";
import { createClient } from "npm:@supabase/supabase-js@2.45.4";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

type Item = { name: string; category: string; color: string; color_name?: string; size?: string; brand?: string; waterproof?: boolean };
const CATS = ["top", "bottom", "jacket", "shoes", "dress", "other"];

const DEMO: Record<string, Item[]> = {
  item: [{ name: "Cream knit jumper", category: "top", color: "#EFE4CF", color_name: "Cream", size: "M" }],
  receipt: [
    { name: "Straight jeans", category: "bottom", color: "#1d1d1f", color_name: "Black", size: "W32", brand: "Zara" },
    { name: "Khaki overshirt", category: "top", color: "#7d7a4f", color_name: "Khaki", size: "M", brand: "Zara" },
    { name: "Basic tee", category: "top", color: "#f2f2f2", color_name: "White", size: "M", brand: "Zara" },
  ],
  pile: [
    { name: "Grey hoodie", category: "top", color: "#6b6b6b", color_name: "Grey" },
    { name: "Blue jeans", category: "bottom", color: "#2c4a74", color_name: "Blue" },
    { name: "Black tee", category: "top", color: "#1d1d1f", color_name: "Black" },
    { name: "Red jumper", category: "top", color: "#9b2d30", color_name: "Red" },
  ],
};
DEMO.video = [...DEMO.pile, { name: "Black boots", category: "shoes", color: "#1d1d1f", color_name: "Black" }, { name: "Navy puffer", category: "jacket", color: "#22324f", color_name: "Navy" }];

const PROMPT: Record<string, string> = {
  item: "The photo shows one piece of clothing or footwear. Identify it.",
  pile: "The photo shows several pieces of clothing laid out together. List every distinct item you can see.",
  receipt: "The photo is a shop receipt. List every clothing or footwear item bought. Use the line text to infer type, colour and size; expand abbreviations into plain names. Put the shop name in brand.",
  video: "These photos are frames, in order, from a short video sweeping across someone's wardrobe; neighbouring frames overlap. List every distinct clothing or footwear item you can see. Count each item once even if it appears in several frames.",
};

function clean(items: unknown): Item[] {
  if (!Array.isArray(items)) return [];
  return items.slice(0, 40).map((x: any) => ({
    name: String(x?.name ?? "Item").slice(0, 60),
    category: CATS.includes(x?.category) ? x.category : "other",
    color: /^#[0-9a-fA-F]{6}$/.test(x?.color) ? x.color : "#888888",
    color_name: x?.color_name ? String(x.color_name).slice(0, 30) : undefined,
    size: x?.size ? String(x.size).slice(0, 12) : undefined,
    brand: x?.brand ? String(x.brand).slice(0, 30) : undefined,
    waterproof: Boolean(x?.waterproof),
  }));
}

const UA = { "User-Agent": "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1", Accept: "text/html,image/*,*/*" };
async function isImage(url: string) {
  try { const r = await fetch(url, { headers: UA, signal: AbortSignal.timeout(6000) }); return r.ok && (r.headers.get("content-type") ?? "").startsWith("image/"); } catch { return false; }
}
async function ogImage(page: string) {
  try {
    const r = await fetch(page, { headers: UA, redirect: "follow", signal: AbortSignal.timeout(8000) });
    if (!r.ok) return null;
    const html = (await r.text()).slice(0, 400000);
    const m = html.match(/<meta[^>]+(?:property|name)=["'](?:og:image|twitter:image)(?::secure_url)?["'][^>]*content=["']([^"']+)["']/i)
      ?? html.match(/<meta[^>]+content=["']([^"']+)["'][^>]*(?:property|name)=["'](?:og:image|twitter:image)["']/i);
    return m ? new URL(m[1].replace(/&amp;/g, "&"), page).toString() : null;
  } catch { return null; }
}

/** Find the shop's own product photo for an item (receipt items), using Claude web search. */
async function findListingImage(client: Anthropic, it: { name: string; brand: string | null; color_name: string | null }) {
  const q = [it.brand, it.color_name, it.name].filter(Boolean).join(" ");
  const res: any = await client.beta.messages.create({
    model: "claude-opus-5-5",
    max_tokens: 4000,
    output_config: { effort: "low" },
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    tools: [{ type: "web_search_20260209", name: "web_search", max_uses: 3 }],
    system: "You find product listings for a wardrobe app. Reply with JSON only: {\"page_urls\":[up to 3 product page URLs, best first],\"image_urls\":[direct product image URLs if you saw any]}. Prefer the brand's own store, then big retailers. No commentary.",
    messages: [{ role: "user", content: `Find the online product listing for: ${q}` }],
  } as any);
  const text = (res.content ?? []).filter((b: any) => b.type === "text").map((b: any) => b.text).join("");
  const m = text.match(/\{[\s\S]*\}/);
  let parsed: { page_urls?: string[]; image_urls?: string[] } = {};
  try { parsed = m ? JSON.parse(m[0]) : {}; } catch { /* ignore */ }
  for (const u of (parsed.image_urls ?? []).slice(0, 3)) if (/^https:\/\//.test(u) && await isImage(u)) return u;
  for (const p of (parsed.page_urls ?? []).slice(0, 3)) {
    if (!/^https:\/\//.test(p)) continue;
    const img = await ogImage(p);
    if (img && await isImage(img)) return img;
  }
  return null;
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  let body: { mode?: string; images?: { data: string; media_type: string }[]; item_ids?: string[] };
  try { body = await req.json(); } catch { return json({ error: "Invalid request" }, 400); }
  const key = Deno.env.get("ANTHROPIC_API_KEY");

  if (body.mode === "image") {
    if (!key) return json({ updated: 0, demo: true });
    const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, {
      global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } }, auth: { persistSession: false },
    });
    const { data: u } = await db.auth.getUser();
    if (!u?.user) return json({ error: "Not signed in" }, 401);
    const { data: items } = await db.from("items").select("id,name,brand,color_name,image_url").eq("owner", u.user.id).in("id", (body.item_ids ?? []).slice(0, 10));
    const client = new Anthropic({ apiKey: key });
    let updated = 0;
    await Promise.all((items ?? []).filter((i: any) => !i.image_url).map(async (i: any) => {
      try {
        const url = await findListingImage(client, i);
        if (url) { await db.from("items").update({ image_url: url }).eq("id", i.id); updated++; }
      } catch (e) { console.error("image lookup", e); }
    }));
    return json({ updated });
  }

  const mode = ["item", "pile", "receipt", "video"].includes(body.mode ?? "") ? body.mode! : "item";
  const images = (body.images ?? []).slice(0, mode === "video" ? 12 : 8).filter((i) => i?.data && /^image\/(jpeg|png|webp)$/.test(i.media_type));
  if (!key || images.length === 0) return json({ items: DEMO[mode], demo: true });

  const client = new Anthropic({ apiKey: key });
  try {
    const response = await client.beta.messages.create({
      model: "claude-opus-5-5",
      max_tokens: 4000,
      output_config: { effort: "low" },
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      system: "You catalogue clothing for a wardrobe app. Reply with JSON only: {\"items\":[{\"name\":string (short plain name, e.g. 'Navy rain jacket'),\"category\":one of top|bottom|jacket|shoes|dress|other,\"color\":hex like #22324f,\"color_name\":string,\"size\":string or null,\"brand\":string or null,\"waterproof\":boolean}]}. Jumpers, shirts, tees and hoodies are tops; coats and jackets are jackets; jeans, trousers, shorts and skirts are bottoms. If nothing is visible, return {\"items\":[]}.",
      messages: [{
        role: "user",
        content: [
          ...images.map((i) => ({ type: "image" as const, source: { type: "base64" as const, media_type: i.media_type as "image/jpeg", data: i.data } })),
          { type: "text" as const, text: PROMPT[mode] },
        ],
      }],
    } as any);
    if ((response as any).stop_reason === "refusal") return json({ items: [], error: "Couldn't read that photo. Try another." });
    const text = (response.content as any[]).filter((b) => b.type === "text").map((b) => b.text).join("");
    const match = text.match(/\{[\s\S]*\}/);
    const parsed = match ? JSON.parse(match[0]) : { items: [] };
    return json({ items: clean(parsed.items), demo: false });
  } catch (e) {
    console.error("rail-ai error", e);
    return json({ items: DEMO[mode], demo: true, error: "AI unavailable, showing a guess." });
  }
});
