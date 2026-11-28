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


const PROMPT: Record<string, string> = {
  item: "The photo shows one piece of clothing or footwear. Identify it.",
  pile: "These photos (one or more) show pieces of clothing laid out. List every distinct item you can see. If an item appears in more than one photo, list it once.",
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

const LLM_URL = "https://rail-wardrobe.lovable.app/api/public/rail-llm";
const VISION_MODEL = "google/gemini-3.8-flash";
const IMAGE_MODEL = "google/gemini-3.1-flash-image"; // as good as Pro for this in testing, far cheaper and faster
const CATALOGUE = "You catalogue clothing for a wardrobe app. Reply with JSON only: {\"items\":[{\"name\":string (short plain name with colour, e.g. 'Navy rain jacket'),\"category\":one of top|bottom|jacket|shoes|dress|other,\"color\":hex like #22324f,\"color_name\":string,\"size\":string or null,\"brand\":string or null,\"waterproof\":boolean,\"photo\":index (0-based) of the photo where the item is seen best,\"photo_ok\":boolean}]}. photo_ok is true only if, in that photo, this one item is the clear subject: in focus, fully visible, well lit and not tangled with or covered by other clothes, so the photo works as its product picture. If in doubt, false. Jumpers, shirts, tees and hoodies are tops; coats and jackets are jackets; jeans, trousers, shorts and skirts are bottoms. Only list real clothing, shoes or bags you can actually see. If nothing is visible, return {\"items\":[]}.";

/** Call Lovable AI through the authenticated bridge (forwards the signed-in user's token). */
async function lovable(auth: string, body: Record<string, unknown>) {
  const r = await fetch(LLM_URL, { method: "POST", headers: { Authorization: auth, "Content-Type": "application/json" }, body: JSON.stringify(body) });
  if (!r.ok) throw new Error(`lovable ${r.status}: ${(await r.text()).slice(0, 200)}`);
  return await r.json();
}

/** Studio product shot of one item: cut out of the person's own photo when we have it, otherwise generated from the description. */
async function productShot(auth: string, it: { name: string; brand?: string | null; color_name?: string | null; category: string }, photo?: string) {
  // Don't repeat the colour ("Off-white Off-white polo" reads like the Off-White brand).
  const colour = it.color_name && !it.name.toLowerCase().includes(it.color_name.toLowerCase()) ? it.color_name : null;
  const what = [colour, it.brand, it.name].filter(Boolean).join(" ");
  const noFakes = " Colour words such as off-white describe the colour, not a brand. Only show a logo or text if it is clearly visible on the garment in the photo; otherwise keep it plain.";
  const content: any[] = photo
    ? [{ type: "text", text: `From this photo, make a clean e-commerce product photo of ONLY the ${what} (${it.category}). Keep its exact colour, fabric, print and details. Show it laid flat or on an invisible mannequin, front view, centred, the whole garment visible, on a pure white background, soft studio lighting. No person, no hands, no hanger, no other items, no added text.${noFakes}` },
       { type: "image_url", image_url: { url: photo.startsWith("data:") || photo.startsWith("http") ? photo : `data:image/jpeg;base64,${photo}` } }]
    : [{ type: "text", text: `A clean e-commerce product photo of a ${what} (${it.category}), front view, laid flat or on an invisible mannequin, centred on a pure white background, soft studio lighting, realistic fabric. No person, no text, no logos.` }];
  const data = await lovable(auth, { model: IMAGE_MODEL, modalities: ["image", "text"], messages: [{ role: "user", content }] });
  return data?.choices?.[0]?.message?.images?.[0]?.image_url?.url as string | undefined;
}

async function saveImage(db: any, uid: string, img: string, name: string) {
  let bytes: Uint8Array, type = "image/png";
  if (img.startsWith("data:")) {
    const m = img.match(/^data:([^;]+);base64,(.*)$/); if (!m) return null;
    type = m[1]; bytes = Uint8Array.from(atob(m[2]), (c) => c.charCodeAt(0));
  } else { const f = await fetch(img); type = f.headers.get("content-type") ?? type; bytes = new Uint8Array(await f.arrayBuffer()); }
  const path = `${uid}/${name}-${Date.now()}-${Math.round(Math.random() * 1e6)}.${type.includes("jpeg") ? "jpg" : "png"}`;
  const up = await db.storage.from("items").upload(path, bytes, { contentType: type });
  return up.error ? null : db.storage.from("items").getPublicUrl(path).data.publicUrl as string;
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
    model: "claude-sonnet-5-5",
    max_tokens: 16000,
    output_config: { effort: "medium" },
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

  const auth = req.headers.get("Authorization") ?? "";
  if (body.mode === "tidy") {
    // Items still without a proper photo (own first, then friends'), at most one attempt each:
    // 1) a matching library photo (free), 2) a clean shot cut from their scan photo, 3) one from the description.
    const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, { global: { headers: { Authorization: auth } }, auth: { persistSession: false } });
    const { data: u } = await db.auth.getUser();
    if (!u?.user) return json({ error: "Not signed in" }, 401);
    const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
    const { data: fr } = await admin.from("friendships").select("friend_id").eq("user_id", u.user.id);
    const owners = [u.user.id, ...(fr ?? []).map((f: any) => f.friend_id)];
    const { data: rows } = await admin.from("items").select("id,owner,name,brand,color_name,category,photo_source")
      .in("owner", owners).is("image_url", null).eq("photo_tried", false).in("status", ["owned", "arriving", "lent", "listed"]).limit(20);
    const items = (rows ?? []).sort((a: any, b: any) => Number(b.owner === u.user!.id) - Number(a.owner === u.user!.id)).slice(0, 8);
    let updated = 0, reused = 0;
    await Promise.all(items.map(async (i: any) => {
      let url: string | null = null;
      try {
        const { data: lib } = await admin.rpc("rail_library_photo", { p_name: i.name, p_category: i.category, p_color: i.color_name, p_exclude: i.id });
        if (typeof lib === "string" && lib) { url = lib; reused++; }
        else {
          let photo: string | undefined;
          if (i.photo_source) {
            const f = await fetch(i.photo_source, { signal: AbortSignal.timeout(10000) });
            const b = new Uint8Array(await f.arrayBuffer());
            let bin = ""; for (let k = 0; k < b.length; k += 0x8000) bin += String.fromCharCode(...b.subarray(k, k + 0x8000));
            photo = `data:${f.headers.get("content-type") ?? "image/jpeg"};base64,${btoa(bin)}`;
          }
          const img = await productShot(auth, i, photo);
          url = img ? await saveImage(admin, i.owner, img, "item") : null;
          if (url) updated++;
        }
      } catch (e) { console.error("tidy", i.name, e); }
      // One attempt only: a failure keeps the clothing icon and never retries (no runaway cost).
      await admin.from("items").update({ image_url: url, photo_source: null, photo_tried: true }).eq("id", i.id);
    }));
    return json({ updated, reused, tried: items.length });
  }
  if (body.mode === "image" && !key) {
    // Real product photos via Lovable AI: cut out of the person's photo (photos[item_id]) or generated from the description.
    const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, { global: { headers: { Authorization: auth } }, auth: { persistSession: false } });
    const { data: u } = await db.auth.getUser();
    if (!u?.user) return json({ error: "Not signed in" }, 401);
    const photos = (body as any).photos ?? {};
    const { data: items } = await db.from("items").select("id,name,brand,color_name,category,image_url").eq("owner", u.user.id).in("id", (body.item_ids ?? []).slice(0, 12));
    let updated = 0;
    const todo = (items ?? []).filter((i: any) => !i.image_url || (body as any).force);
    for (let k = 0; k < todo.length; k += 4) {
      await Promise.all(todo.slice(k, k + 4).map(async (i: any) => {
        try {
          if (!photos[i.id]) {
            // No photo of their own: a matching library photo costs nothing.
            const { data: lib } = await db.rpc("rail_item_library_photo", { p_item: i.id });
            if (typeof lib === "string" && lib) { await db.from("items").update({ image_url: lib }).eq("id", i.id); updated++; return; }
          }
          const img = await productShot(auth, i, photos[i.id]);
          const url = img ? await saveImage(db, u.user!.id, img, "item") : null;
          if (url) { await db.from("items").update({ image_url: url }).eq("id", i.id); updated++; }
        } catch (e) { console.error("product shot", i.name, e); }
      }));
    }
    return json({ updated });
  }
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
        const { data: lib } = await db.rpc("rail_item_library_photo", { p_item: i.id });
        const url = typeof lib === "string" && lib ? lib : await findListingImage(client, i);
        if (url) { await db.from("items").update({ image_url: url }).eq("id", i.id); updated++; }
      } catch (e) { console.error("image lookup", e); }
    }));
    return json({ updated });
  }

  const mode = ["item", "pile", "receipt", "video"].includes(body.mode ?? "") ? body.mode! : "item";
  const images = (body.images ?? []).slice(0, mode === "video" ? 12 : 8).filter((i) => i?.data && /^image\/(jpeg|png|webp)$/.test(i.media_type));
  if (images.length === 0) return json({ items: [], error: "No photo received." });

  // Claude first when its key is set, then Lovable AI. Never return made-up items: the app saves whatever comes back.
  if (key) {
    try { return json({ items: await claudeVision(key, images, mode), demo: false, engine: "claude" }); }
    catch (e) { console.error("claude vision", e); }
  }
  try { return json({ items: await lovableVision(auth, images, mode), demo: false, engine: "lovable" }); }
  catch (e) {
    console.error("lovable vision", e);
    return json({ items: [], error: "Couldn't read that right now. Try again in a moment." });
  }
});

type Img = { data: string; media_type: string };

/** Parse the model's JSON and keep each item's best photo index (used as the item's picture). */
function parseItems(text: string, count: number) {
  const m = text.match(/\{[\s\S]*\}/);
  const parsed = m ? JSON.parse(m[0]) : { items: [] };
  const raw = Array.isArray(parsed.items) ? parsed.items : [];
  return clean(raw).map((it, k) => ({ ...it, photo: Number.isInteger(raw[k]?.photo) ? Math.max(0, Math.min(count - 1, raw[k].photo)) : 0, photo_ok: raw[k]?.photo_ok === true }));
}

async function lovableVision(auth: string, images: Img[], mode: string) {
  const data = await lovable(auth, { model: VISION_MODEL, messages: [
    { role: "system", content: CATALOGUE },
    { role: "user", content: [...images.map((i) => ({ type: "image_url", image_url: { url: `data:${i.media_type};base64,${i.data}` } })), { type: "text", text: PROMPT[mode] }] },
  ] });
  return parseItems(String(data?.choices?.[0]?.message?.content ?? ""), images.length);
}

async function claudeVision(key: string, images: Img[], mode: string) {
  const client = new Anthropic({ apiKey: key });
  const response = await client.beta.messages.create({
    model: "claude-sonnet-5-5",
    max_tokens: 16000,
    output_config: { effort: "medium" },
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    system: CATALOGUE,
    messages: [{
      role: "user",
      content: [
        ...images.map((i) => ({ type: "image" as const, source: { type: "base64" as const, media_type: i.media_type as "image/jpeg", data: i.data } })),
        { type: "text" as const, text: PROMPT[mode] },
      ],
    }],
  } as any);
  if ((response as any).stop_reason === "refusal") throw new Error("refusal");
  return parseItems((response.content as any[]).filter((b) => b.type === "text").map((b) => b.text).join(""), images.length);
}
