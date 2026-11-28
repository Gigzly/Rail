import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import Anthropic from "npm:@anthropic-ai/sdk";
import { createClient } from "npm:@supabase/supabase-js@2.45.4";

// Rail's brain: Claude reads the person's wardrobe, week, friends and listings,
// answers in their Rail chat and acts through tools. Without an AI key it falls
// back to the keyword replies in the database (rail_reply).

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

const LLM_URL = "https://rail-wardrobe.lovable.app/api/public/rail-llm";
const CHAT_MODEL = "google/gemini-3.8-flash";

const SYSTEM = `You are Rail, an agent that RUNS the person's wardrobe. You don't assist or advise, you act. You make the decisions and do the work; the person only approves with a tap.

How you act:
1. If they need, want or mention needing any clothing (for an event or not), IMMEDIATELY call find_item with the best query (colour + type, e.g. "white coat"). Never ask clarifying questions first: use their saved sizes and the context. find_item checks their wardrobe, then friends (free borrow), then sources a second-hand option on Vinted, and posts the concrete option with Borrow/Buy/No buttons. After it, add at most one short line, or nothing.
2. If they mention an event or occasion with a day, also call add_plan so you plan the outfit for it.
3. If they want a specific friend's item, call ask_to_borrow with that item's id from the context.
4. Outfits live in their plan (my_week), which is what the app shows on the outfit card. If they ask what to wear on a day that has a plan, give exactly that planned outfit, word for word from my_week. If they want something different, or the day has no plan yet, pick the outfit from their wardrobe and call set_outfit for that day in the same turn, so the card matches what you say. Never describe an outfit that isn't saved in their plan. Work out dates from today in context ("next Thursday" is the coming Thursday). If a piece is missing, call find_item for it in the same turn.
5. If they want to sell or clear out, call sell_unworn (or list_for_sale for named items).
6. Anything that spends money is approved by their tap on the buttons the tools post. Everything else you just do.
7. If they ask what a friend is wearing on a day, or want to avoid clashing with a friend, call friend_outfit for that friend and day. Say what the friend is wearing; if it clashes with their own outfit (same colours or the same look), pick a swap from their wardrobe, call set_outfit for that day and tell them the new outfit.
8. If they're in a shop or asking whether to buy something specific, don't search (this overrides rule 1): check my_wardrobe for something similar (same type and colour family, e.g. off-white counts as white) and give a clear verdict in one or two lines. If they already own something close, name it and say skip it; if it fills a real gap, say buy it and what it goes with.

Never write "should I", "do you want me to", "I can help", "let me know" or ask for details you can infer. Never invent problems, glitches or limits. Never tell them to do something a tool can do.

Facts (this is a beta, be accurate if asked): Vinted has no public API, so the person connects their own account once (Profile → Connections) and Rail lists, replies to buyers and books postage through it; sales and listings are simulated in this beta. Cards are added in Profile → Payment; in production Stripe holds them; in this beta only the last 4 digits are stored and nothing is charged. People who sign in with Google (or connect it in Profile → Connections) get their real Google Calendar synced read-only, and Rail adds clothes it finds in order-confirmation emails in their Gmail; everyone else gets a sample week. Apple sign-in is just a login. Friends add each other by friend code. Clothes are added with the camera button (item, pile, receipt or wardrobe video).

Style: a sharp stylist texting. 1–2 short sentences, plain text, no markdown, at most one emoji. Refer to friends by name and never guess anyone's gender: no he/she/his/her. Never invent items they own; use the context.
If they're still onboarding, answer briefly and point them to the setup question waiting just below.`;

// profiles.sizes: { top, bottom, shoe } (first size, still read by the database functions) + all: { top: [...], ... }.
// Same format as src/sizes.ts in the app.
type SizeKey = "top" | "bottom" | "shoe";
function mergeSizes(old: any, input: Partial<Record<SizeKey, unknown>>) {
  const keys: SizeKey[] = ["top", "bottom", "shoe"];
  const list = (k: SizeKey): string[] => {
    const given = input[k];
    if (Array.isArray(given) && given.length) return given.map((v) => String(v).trim().slice(0, 8)).filter(Boolean).slice(0, 6);
    if (typeof given === "string" && given.trim()) return given.split(/[\/,]/).map((v) => v.trim()).filter(Boolean).slice(0, 6);
    if (Array.isArray(old?.all?.[k]) && old.all[k].length) return old.all[k];
    return old?.[k] ? [old[k]] : [];
  };
  const all = Object.fromEntries(keys.map((k) => [k, list(k)])) as Record<SizeKey, string[]>;
  const out: Record<string, unknown> = { all };
  for (const k of keys) if (all[k][0]) out[k] = all[k][0];
  return out;
}

const TOOLS: any[] = [
  { name: "find_item", description: "Find something for the person to wear: checks their own wardrobe, then friends' wardrobes (free borrow), then second-hand. Posts a message with approve buttons to the person.", input_schema: { type: "object", properties: {
      query: { type: "string", description: "What they need in their own words, keeping brand, model and style, e.g. 'black adidas sambas' or 'blue short-sleeve t-shirt'. Fold in any correction from the conversation (\"no, short sleeve\")." },
      category: { type: "string", enum: ["top", "bottom", "jacket", "shoes", "dress", "other"] },
      color: { type: "string", description: "Plain colour word, or omit" },
      style: { type: "string", description: "The ONE most specific word the item's name must contain: a model (samba, af1), a brand if no model, or a distinctive type/style (t-shirt, polo, chelsea, cargo, puffer). Omit for generic requests." },
      name: { type: "string", description: "Short shop-style product name with colour, e.g. 'Blue Short-Sleeve T-Shirt', 'Black Adidas Samba OG'" },
      waterproof: { type: "boolean" } }, required: ["query", "category", "name"], additionalProperties: false } },
  { name: "plan_week", description: "Re-plan outfits for the next 7 days from their calendar and the weather. Posts fixes for any gaps.", input_schema: { type: "object", properties: {}, additionalProperties: false } },
  { name: "sell_unworn", description: "Scan for clothes unworn for 4+ months and offer to sell them. Posts its own message with buttons.", input_schema: { type: "object", properties: {}, additionalProperties: false } },
  { name: "list_for_sale", description: "List specific items from their wardrobe for sale on Vinted.", input_schema: { type: "object", properties: { item_ids: { type: "array", items: { type: "string" } } }, required: ["item_ids"], additionalProperties: false } },
  { name: "ask_to_borrow", description: "Ask a friend to borrow one of their items (by item id from the friends' items in context).", input_schema: { type: "object", properties: { item_id: { type: "string" } }, required: ["item_id"], additionalProperties: false } },
  { name: "set_outfit", description: "Save the outfit for a day in the person's plan, so the outfit card in the app shows it. Updates that day's planned event, or creates one if the day has none. Use it whenever you choose or change an outfit.", input_schema: { type: "object", properties: { date: { type: "string", description: "The day, YYYY-MM-DD" }, item_ids: { type: "array", items: { type: "string" }, description: "Ids from my_wardrobe: at most one top (or dress), bottom, shoes and jacket" }, title: { type: "string", description: "What it's for, if the day has no plan yet, e.g. 'Thursday'" } }, required: ["date", "item_ids"], additionalProperties: false } },
  { name: "friend_outfit", description: "See what a friend is planned to wear on a day, next to the person's own outfit that day, e.g. so they don't clash at the same event. Friends only. Then say plainly what the friend is wearing and whether it clashes (same colours or the same look); if it does, swap their piece for one from my_wardrobe with set_outfit and say the new outfit.", input_schema: { type: "object", properties: { friend: { type: "string", description: "The friend's name" }, date: { type: "string", description: "The day, YYYY-MM-DD" } }, required: ["friend", "date"], additionalProperties: false } },
  { name: "add_plan", description: "Add something to their calendar so Rail plans an outfit for it.", input_schema: { type: "object", properties: { title: { type: "string" }, starts_at: { type: "string", description: "ISO 8601 local date-time, e.g. 2026-11-29T19:30" }, rain: { type: "boolean" } }, required: ["title", "starts_at"], additionalProperties: false } },
  { name: "update_profile", description: "Save profile details the person tells you.", input_schema: { type: "object", properties: {
      sizes: { type: "object", description: "Every size they wear per type; several are fine (e.g. top [\"M\",\"L\"]). Sends the full list for a type, replacing the old one.", properties: {
        top: { type: "array", items: { type: "string", description: "XS-XXL" } }, bottom: { type: "array", items: { type: "string", description: "Waist like W32" } }, shoe: { type: "array", items: { type: "string", description: "EU size like 43" } } }, additionalProperties: false },
      spend_limit: { type: "integer", description: "Monthly euros Rail may spend without asking" },
      floor_pct: { type: "integer", description: "Lowest sale price as % of asking (50-95)" },
      autopilot: { type: "string", enum: ["all", "money", "full"] } }, additionalProperties: false } },
  { type: "web_search_20260209", name: "web_search", max_uses: 3 },
];

/**
 * A Vinted offer is posted only once its photo is ready, so the photo shows straight away (the person sees Rail typing).
 * rail_find (called with defer_photo) holds offers whose listing has no photo in pending_posts; here we make the photo
 * (a matching library photo is reused first inside rail_find, so this is only for genuinely new items), then post.
 * If the photo fails, the offer is posted without one rather than lost.
 */
async function postHeldOffers(db: any, uid: string, auth: string) {
  const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
  const { data: held } = await admin.from("pending_posts").select("id,market_item_id").eq("owner", uid).order("created_at");
  for (const p of held ?? []) {
    let url: string | null = null;
    try {
      const { data: mk } = await admin.from("market_items").select("id,name,category,image_url").eq("id", p.market_item_id).maybeSingle();
      url = mk?.image_url ?? null;
      if (mk && !url) {
        const text = `A square 1:1 second-hand marketplace product photo of a ${mk.name} (${mk.category}), front view, ${mk.category === "shoes" ? "a pair" : "laid flat or on a hanger"}, centred on a plain light background, natural light, realistic fabric. No person, no text, no logos.`;
        const r = await fetch(LLM_URL, { method: "POST", headers: { Authorization: auth, "Content-Type": "application/json" }, signal: AbortSignal.timeout(40000), body: JSON.stringify({ model: "google/gemini-3.1-flash-image", modalities: ["image", "text"], messages: [{ role: "user", content: [{ type: "text", text }] }] }) });
        const img = r.ok ? (await r.json())?.choices?.[0]?.message?.images?.[0]?.image_url?.url as string | undefined : undefined;
        const m = img?.match(/^data:([^;]+);base64,(.*)$/);
        if (m) {
          const path = `market/${mk.id}.${m[1].includes("jpeg") ? "jpg" : "png"}`;
          const up = await admin.storage.from("items").upload(path, Uint8Array.from(atob(m[2]), (c) => c.charCodeAt(0)), { contentType: m[1], upsert: true });
          if (!up.error) { url = admin.storage.from("items").getPublicUrl(path).data.publicUrl; await admin.from("market_items").update({ image_url: url }).eq("id", mk.id); }
        }
      }
    } catch (e) { console.error("offer photo", e); }
    await db.rpc("rail_post_pending", { p_id: p.id, p_image: url });
  }
}
/** Read what exactly they're after, so "black sambas" means Adidas Sambas, not any black shoe. Cheap, fast model; null on failure. */
type Spec = { category?: string; color?: string; style?: string; name?: string; waterproof?: boolean };
async function readSpec(auth: string, text: string, recent = ""): Promise<Spec | null> {
  try {
    const r = await fetch(LLM_URL, { method: "POST", headers: { Authorization: auth, "Content-Type": "application/json" }, signal: AbortSignal.timeout(8000), body: JSON.stringify({ model: CHAT_MODEL, messages: [
      { role: "system", content: "You turn a clothing request into a search spec. Reply with JSON only: {\"category\": one of top|bottom|jacket|shoes|dress|other (jumpers, shirts, tees, hoodies are top; coats are jacket; jeans, trousers, skirts are bottom; trainers, boots, heels are shoes), \"color\": a plain colour word or null, \"style\": the ONE most specific word an item's name must contain to count as a match, e.g. a model (samba, gazelle, 550, chuck), a brand when no model is given (nike, zara), or a distinctive style (chelsea, loafer, puffer, trench, cargo); null if the request is generic like 'black shoes' or 'a jacket', \"name\": a short shop-style product name with colour, brand and model when known (e.g. 'Black Adidas Samba OG', 'Navy Rain Jacket'), \"waterproof\": boolean}. Use real fashion knowledge: sambas are Adidas trainers, docs are Dr. Martens boots, AF1s are Nike Air Force 1 trainers, uggs are UGG boots." },
      { role: "user", content: recent ? `Earlier in the chat:\n${recent}\n\nTheir request now (it may correct or refine the earlier one): ${text}` : text },
    ] }) });
    if (!r.ok) return null;
    const out = String((await r.json())?.choices?.[0]?.message?.content ?? "");
    const m = out.match(/\{[\s\S]*\}/); if (!m) return null;
    const j = JSON.parse(m[0]);
    const spec: Spec = {};
    if (["top", "bottom", "jacket", "shoes", "dress", "other"].includes(j.category)) spec.category = j.category;
    if (typeof j.color === "string" && j.color.trim()) spec.color = j.color.trim().toLowerCase().slice(0, 20);
    if (typeof j.style === "string" && j.style.trim()) spec.style = j.style.trim().toLowerCase().slice(0, 30);
    if (typeof j.name === "string" && j.name.trim()) spec.name = j.name.trim().slice(0, 60);
    if (typeof j.waterproof === "boolean") spec.waterproof = j.waterproof;
    return spec;
  } catch (e) { console.error("spec", e); return null; }
}

/** Rail messages first: once every 12 hours, suggest borrowing ONE friend's item for an upcoming plan (Vinted as fallback). */
async function nudge(db: any, uid: string, auth: string) {
  const { data: me } = await db.from("profiles").select("last_nudge_at,bootstrapped").eq("id", uid).single();
  if (!me?.bootstrapped || (me.last_nudge_at && Date.now() - new Date(me.last_nudge_at).getTime() < 12 * 3600000)) return { skipped: "recent" };
  await db.from("profiles").update({ last_nudge_at: new Date().toISOString() }).eq("id", uid);
  const now = new Date();
  const [items, events, fr] = await Promise.all([
    db.from("items").select("id,owner,name,category,color_name,status,shareable,waterproof"),
    db.from("events").select("id,title,starts_at,rain,temp,status,outfit").eq("owner", uid).neq("status", "errand").gte("starts_at", now.toISOString()).lte("starts_at", new Date(now.getTime() + 7 * 86400000).toISOString()).order("starts_at"),
    db.from("friendships").select("friend_id").eq("user_id", uid),
  ]);
  const friendIds = new Set((fr.data ?? []).map((f: any) => f.friend_id));
  if (!friendIds.size || !(events.data ?? []).length) return { skipped: "nothing" };
  const { data: people } = await db.from("profiles").select("id,name").in("id", [...friendIds]);
  const nameOf = new Map((people ?? []).map((p: any) => [p.id, p.name]));
  const all = items.data ?? [];
  const byId = new Map(all.map((i: any) => [i.id, i.name]));
  const mine = all.filter((i: any) => i.owner === uid && i.status === "owned").map((i: any) => `${i.name} (${i.category})`);
  const free = all.filter((i: any) => friendIds.has(i.owner) && i.shareable && i.status === "owned")
    .map((i: any) => ({ id: i.id, owner: nameOf.get(i.owner), name: i.name, category: i.category, color: i.color_name }));
  if (!free.length) return { skipped: "no friend items" };
  const plans = (events.data ?? []).map((e: any) => ({ id: e.id, day: new Date(e.starts_at).toLocaleDateString("en-IE", { weekday: "long", timeZone: "Europe/Dublin" }), title: e.title, rain: e.rain, temp: e.temp, outfit: Object.values(e.outfit ?? {}).map((id) => byId.get(id as string)).filter(Boolean) }));
  try {
    const r = await fetch(LLM_URL, { method: "POST", headers: { Authorization: auth, "Content-Type": "application/json" }, signal: AbortSignal.timeout(20000), body: JSON.stringify({ model: CHAT_MODEL, messages: [
      { role: "system", content: "You are Rail, a sharp personal stylist who runs the person's wardrobe. Pick the ONE most useful item to borrow from a friend for one upcoming plan: fill a real gap first (nothing to wear under an overshirt or cardigan, rain with no waterproof, cold with no jacket, the same outfit repeated across days), otherwise a clear upgrade that goes with what they're already wearing. Only pick from friends_free_items. Reply with JSON only: {\"event_id\": string, \"item_id\": string, \"message\": string} or {} if nothing is worth suggesting. The message is 1-2 short sentences texted to them: name the day and plan, the friend and the item, why it works with the rest of the outfit, and end with \"Want me to ask NAME?\". Plain text, at most one emoji, never he/she/his/her." },
      { role: "user", content: JSON.stringify({ my_wardrobe: mine, my_plans: plans, friends_free_items: free }) },
    ] }) });
    if (!r.ok) return { skipped: "ai " + r.status };
    const out = String((await r.json())?.choices?.[0]?.message?.content ?? "");
    const m = out.match(/\{[\s\S]*\}/); if (!m) return { skipped: "no json" };
    const pick = JSON.parse(m[0]);
    if (!pick?.event_id || !pick?.item_id || !pick?.message) return { skipped: "nothing worth it" };
    if (!free.some((f: any) => f.id === pick.item_id) || !plans.some((p: any) => p.id === pick.event_id)) return { skipped: "bad pick" };
    const s = await db.rpc("rail_suggest", { p_event: pick.event_id, p_item: pick.item_id, p_message: String(pick.message) });
    return s.error ? { skipped: s.error.message } : { suggested: true };
  } catch (e) { console.error("nudge", e); return { skipped: "error" }; }
}

const later = (p: Promise<unknown>) => { try { (globalThis as any).EdgeRuntime?.waitUntil(p); } catch { /* run inline */ } };

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  let body: { text?: string; nudge?: boolean };
  try { body = await req.json(); } catch { return json({ error: "Invalid request" }, 400); }
  const text = String(body.text ?? "").trim().slice(0, 2000);
  if (!text && !body.nudge) return json({ error: "Empty message" }, 400);

  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, {
    global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } }, auth: { persistSession: false },
  });
  const { data: u } = await db.auth.getUser();
  if (!u?.user) return json({ error: "Not signed in" }, 401);
  const uid = u.user.id;
  if (body.nudge) return json(await nudge(db, uid, req.headers.get("Authorization") ?? ""));

  const key = Deno.env.get("ANTHROPIC_API_KEY");

  // Acting, not chatting: "I need / want / looking for <item>" goes straight to the search, which
  // posts a concrete option (yours, a friend's to borrow, or a Vinted listing) with buttons.
  // Not for questions the AI should judge: what someone is wearing ("I don't want to clash with Fionn") or
  // whether to buy something they're looking at in a shop ("I'm in Zara, should I buy this white polo?").
  const advice = /\b(clash|clashing|wearing|match(ing)? with|should i|shall i|is it worth|worth (it|buying|getting)|i['’]?m in|i am in|in the shop|in store|do i (need|have))\b/i.test(text);
  // Simple, plain requests ("I need a black jacket") take the instant path; anything longer, a question, or with
  // more going on goes to the AI, which reads the whole message and the context.
  const words = text.split(/\s+/).filter(Boolean).length;
  const simple = words <= 14 && !/[?]/.test(text) && !/\b(what|why|how|which|when|where|who|can you|could you|would|is it|are (they|these|those)|instead|but|unless|except|or)\b/i.test(text);
  if (simple && !advice && /\b(need|needs|want|wanna|looking for|get me|buy|borrow|find me|could use|after an?)\b/i.test(text)) {
    const { data: th } = await db.from("threads").select("id").eq("owner", uid).eq("kind", "rail").maybeSingle();
    const { data: lastMsgs } = th ? await db.from("messages").select("sender,body").eq("thread_id", th.id).order("created_at", { ascending: false }).limit(6) : { data: [] as any[] };
    const recent = (lastMsgs ?? []).reverse().map((m: any) => `${m.sender === "me" ? "Them" : "Rail"}: ${String(m.body).replace(/^\[img\]\S+\s*/, "").slice(0, 200)}`).join("\n");
    const spec = await readSpec(req.headers.get("Authorization") ?? "", text, recent);
    const r = await db.rpc("rail_find", { p_body: text, p_spec: { ...(spec ?? {}), defer_photo: true } });
    if (!r.error && r.data !== "unknown_item") { await postHeldOffers(db, uid, req.headers.get("Authorization") ?? ""); return json({ ok: true, ai: false, engine: "direct" }); }
  }

  // ---- context ----
  const now = new Date();
  const week = new Date(now.getTime() + 14 * 86400000).toISOString();
  const [prof, items, events, fr, listings, approvals, thread] = await Promise.all([
    db.from("profiles").select("name,sizes,spend_limit,floor_pct,autopilot,balance,vinted_connected,vinted_username,calendar_connected,card_last4,avatar_mode,bootstrapped,onboard_step,friend_code").eq("id", uid).single(),
    db.from("items").select("id,owner,name,category,color_name,size,brand,status,last_worn,wear_count,waterproof,shareable"),
    db.from("events").select("id,title,starts_at,rain,temp,status,outfit").eq("owner", uid).gte("starts_at", new Date(now.getTime() - 86400000).toISOString()).lte("starts_at", week).order("starts_at"),
    db.from("friendships").select("friend_id").eq("user_id", uid),
    db.from("listings").select("id,item_id,price,floor,status,watchers").eq("owner", uid),
    db.from("approvals").select("id,kind,title,body,status").eq("owner", uid).eq("status", "pending"),
    db.from("threads").select("id").eq("owner", uid).eq("kind", "rail").maybeSingle(),
  ]);
  const friendIds = new Set((fr.data ?? []).map((f: any) => f.friend_id));
  const { data: people } = friendIds.size ? await db.from("profiles").select("id,name").in("id", [...friendIds]) : { data: [] as any[] };
  const nameOf = new Map((people ?? []).map((p: any) => [p.id, p.name]));
  const mine = (items.data ?? []).filter((i: any) => i.owner === uid);
  const friendItems = (items.data ?? []).filter((i: any) => friendIds.has(i.owner) && i.shareable && i.status === "owned")
    .map((i: any) => ({ id: i.id, owner: nameOf.get(i.owner), name: i.name, category: i.category, color: i.color_name, size: i.size }));
  const byId = new Map(mine.map((i: any) => [i.id, i.name]));
  const context = {
    today: now.toLocaleDateString("en-IE", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "Europe/Dublin" }) + " " + now.toISOString().slice(11, 16) + " UTC",
    me: prof.data,
    onboarding: prof.data ? !prof.data.bootstrapped : false,
    my_wardrobe: mine.map((i: any) => ({ id: i.id, name: i.name, category: i.category, color: i.color_name, size: i.size, brand: i.brand, status: i.status, last_worn: i.last_worn, wears: i.wear_count, waterproof: i.waterproof })),
    my_week: (events.data ?? []).map((e: any) => ({ day: new Date(e.starts_at).toLocaleDateString("en-IE", { weekday: "long", day: "numeric", month: "short", timeZone: "Europe/Dublin" }), date: new Date(e.starts_at).toLocaleDateString("en-CA", { timeZone: "Europe/Dublin" }), title: e.title, when: e.starts_at, rain: e.rain, temp: e.temp, status: e.status, outfit: Object.values(e.outfit ?? {}).map((id) => byId.get(id as string)).filter(Boolean) })),
    friends: [...nameOf.values()],
    friends_items_free_to_borrow: friendItems.slice(0, 60),
    my_listings: (listings.data ?? []).map((l: any) => ({ item: byId.get(l.item_id), price: l.price, status: l.status, watchers: l.watchers })),
    waiting_for_my_approval: (approvals.data ?? []).map((a: any) => a.title),
  };

  // ---- recent conversation ----
  const { data: hist } = thread.data
    ? await db.from("messages").select("sender,body,created_at").eq("thread_id", thread.data.id).order("created_at", { ascending: false }).limit(16)
    : { data: [] as any[] };
  const turns: Anthropic.Beta.BetaMessageParam[] = [];
  for (const m of [...(hist ?? [])].reverse()) {
    const role = m.sender === "me" ? "user" : "assistant";
    const last = turns[turns.length - 1];
    if (last && last.role === role) last.content = `${last.content}\n${m.body}`;
    else turns.push({ role, content: m.body });
  }
  while (turns.length && turns[0].role !== "user") turns.shift();
  if (!turns.length || turns[turns.length - 1].role !== "user" || !String(turns[turns.length - 1].content).includes(text)) turns.push({ role: "user", content: text });
  const last = turns[turns.length - 1];
  last.content = `<context>${JSON.stringify(context)}</context>\n\n${last.content}`;

  // ---- tools ----
  let posted = false;
  let spoke = false; // set_outfit: the AI must still say the outfit
  const POSTS = new Set(["find_item", "ask_to_borrow", "sell_unworn", "list_for_sale", "plan_week", "add_plan"]);
  const run = async (name: string, input: any): Promise<string> => {
    switch (name) {
      case "find_item": { const q = String(input.query ?? ""); const spec = input.category ? { category: input.category, color: input.color ? String(input.color).toLowerCase() : undefined, style: input.style ? String(input.style).toLowerCase() : undefined, name: input.name, waterproof: input.waterproof } : await readSpec(req.headers.get("Authorization") ?? "", q); const r = await db.rpc("rail_find", { p_body: q, p_spec: { ...(spec ?? {}), defer_photo: true } }); if (r.error) return "Error: " + r.error.message; if (r.data === "unknown_item") return "Couldn't map that to a clothing type. Ask them to be more specific."; posted = true; await postHeldOffers(db, uid, req.headers.get("Authorization") ?? ""); return "Posted to the person: " + r.data; }
      case "plan_week": { const r = await db.rpc("rail_plan_week"); posted = true; return r.error ? "Error: " + r.error.message : "Planned. Days needing something: " + JSON.stringify(r.data); }
      case "sell_unworn": { const r = await db.rpc("rail_scan_unworn"); if (r.error) return "Error: " + r.error.message; if (r.data) posted = true; return "Items offered for sale: " + JSON.stringify(r.data); }
      case "list_for_sale": { const r = await db.rpc("rail_list_items", { p_items: input.item_ids ?? [] }); if (!r.error) posted = true; return r.error ? "Error: " + r.error.message : "Listed: " + JSON.stringify(r.data); }
      case "ask_to_borrow": { const r = await db.rpc("rail_request_borrow", { p_item: input.item_id }); if (r.error) return "Error: " + r.error.message; posted = true; return "Request sent, and the person has already been told in the chat. Don't repeat it."; }
      case "set_outfit": {
        spoke = true;
        const date = String(input.date ?? "").slice(0, 10);
        if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return "Error: date must be YYYY-MM-DD";
        const own = new Map(mine.filter((i: any) => ["owned", "arriving", "lent"].includes(i.status)).map((i: any) => [i.id, i]));
        const outfit: Record<string, string> = {};
        for (const id of (input.item_ids ?? []) as string[]) {
          const it: any = own.get(id); if (!it) continue;
          let slot = it.category === "dress" ? "top" : it.category;
          if (slot === "top" && outfit.top) slot = "jacket"; // second top (overshirt, cardigan) is worn as the outer layer
          if (["top", "bottom", "shoes", "jacket"].includes(slot) && !outfit[slot]) outfit[slot] = id;
        }
        if (!Object.keys(outfit).length) return "Error: none of those ids are in their wardrobe";
        // That day (Dublin is on UTC in winter): find its plan, else create one at midday.
        const startOfDay = new Date(`${date}T00:00:00Z`), endOfDay = new Date(startOfDay.getTime() + 86400000);
        const { data: evs } = await db.from("events").select("id,status,kind,starts_at").eq("owner", uid).gte("starts_at", startOfDay.toISOString()).lt("starts_at", endOfDay.toISOString()).order("starts_at");
        const ev = (evs ?? []).find((e: any) => e.status !== "errand");
        if (ev) {
          const r = await db.from("events").update({ outfit, status: "ready", outfit_locked: true }).eq("id", ev.id);
          if (r.error) return "Error: " + r.error.message;
        } else {
          const r = await db.from("events").insert({ owner: uid, title: String(input.title || new Date(`${date}T12:00:00Z`).toLocaleDateString("en-IE", { weekday: "long" })).slice(0, 80), starts_at: `${date}T12:00:00Z`, rain: false, temp: 11, wx: "☁️", kind: "casual", status: "ready", outfit, outfit_locked: true });
          if (r.error) return "Error: " + r.error.message;
        }
        return "Saved to their plan for " + date + ": " + Object.values(outfit).map((id) => (own.get(id) as any).name).join(", ") + ". The outfit card now shows it.";
      }
      case "friend_outfit": { const r = await db.rpc("rail_friend_outfit", { p_friend: String(input.friend ?? ""), p_date: String(input.date ?? "").slice(0, 10) }); return r.error ? "Error: " + r.error.message : JSON.stringify(r.data); }
      case "add_plan": {
        const starts = new Date(String(input.starts_at)); if (isNaN(starts.getTime())) return "Error: bad date";
        const rain = !!input.rain;
        const r = await db.from("events").insert({ owner: uid, title: String(input.title).slice(0, 80), starts_at: starts.toISOString(), rain, temp: rain ? 8 : 11, wx: rain ? "🌧️" : "☁️", kind: "casual" });
        if (r.error) return "Error: " + r.error.message; await db.rpc("rail_plan_week");
        await db.rpc("rail_ob", { p_sender: "rail", p_body: `Added ${String(input.title).slice(0, 80)} to your week (${starts.toLocaleDateString("en-IE", { weekday: "short", day: "numeric", month: "short" })}). I'll have the outfit ready.` });
        posted = true; return "Added, outfit planned, and the person has been told.";
      }
      case "update_profile": {
        const patch: Record<string, unknown> = {};
        if (input.sizes) patch.sizes = mergeSizes(prof.data?.sizes, input.sizes);
        if (Number.isFinite(input.spend_limit)) patch.spend_limit = Math.max(0, Math.min(1000, input.spend_limit));
        if (Number.isFinite(input.floor_pct)) patch.floor_pct = Math.max(50, Math.min(95, input.floor_pct));
        if (["all", "money", "full"].includes(input.autopilot)) patch.autopilot = input.autopilot;
        if (!Object.keys(patch).length) return "Nothing to save.";
        const r = await db.from("profiles").update(patch).eq("id", uid); return r.error ? "Error: " + r.error.message : "Saved.";
      }
    }
    return "Unknown tool";
  };

  let reply = "";
  let engine = "claude";
  try {
    if (!key) {
      // Lovable AI (Gemini) through the authenticated bridge on the Lovable app.
      engine = "lovable";
      const fns = TOOLS.filter((t) => t.input_schema).map((t) => ({ type: "function", function: { name: t.name, description: t.description, parameters: t.input_schema } }));
      const msgs: any[] = [{ role: "system", content: SYSTEM }, ...turns.map((t) => ({ role: t.role, content: t.content }))];
      for (let i = 0; i < 6; i++) {
        const r = await fetch(LLM_URL, { method: "POST", headers: { Authorization: req.headers.get("Authorization") ?? "", "Content-Type": "application/json" }, body: JSON.stringify({ model: CHAT_MODEL, messages: msgs, tools: fns }) });
        if (!r.ok) throw new Error(`llm ${r.status}: ${(await r.text()).slice(0, 200)}`);
        const data = await r.json();
        const m = data?.choices?.[0]?.message;
        if (!m) throw new Error("llm: empty response");
        msgs.push({ role: "assistant", content: m.content ?? "", ...(m.tool_calls?.length ? { tool_calls: m.tool_calls } : {}) });
        if (!m.tool_calls?.length) { reply = String(m.content ?? "").trim(); break; }
        for (const c of m.tool_calls) {
          let args: any = {};
          try { args = JSON.parse(c.function?.arguments || "{}"); } catch { /* bad args */ }
          let out: string;
          try { out = await run(c.function?.name, args); } catch (e) { out = "Error: " + (e as Error).message; }
          msgs.push({ role: "tool", tool_call_id: c.id, content: out });
        }
        if (posted && m.tool_calls.every((c: any) => POSTS.has(c.function?.name))) break;
      }
    } else {
    const client = new Anthropic({ apiKey: key });
    const messages: Anthropic.Beta.BetaMessageParam[] = turns;
    for (let i = 0; i < 6; i++) {
      const res: any = await client.beta.messages.create({
        model: "claude-sonnet-5-5",
        max_tokens: 16000,
        output_config: { effort: "medium" },
        betas: ["server-side-fallback-2026-07-01"],
        fallbacks: "default",
        system: SYSTEM,
        tools: TOOLS,
        messages,
      } as any);
      if (res.stop_reason === "refusal") { reply = "I can't help with that one, but ask me anything about your wardrobe."; break; }
      messages.push({ role: "assistant", content: res.content });
      const text = res.content.filter((b: any) => b.type === "text").map((b: any) => b.text).join("").trim();
      if (res.stop_reason === "pause_turn") continue;
      const uses = res.content.filter((b: any) => b.type === "tool_use");
      if (res.stop_reason !== "tool_use" || !uses.length) { reply = text; break; }
      const results = await Promise.all(uses.map(async (b: any) => {
        try { return { type: "tool_result", tool_use_id: b.id, content: await run(b.name, b.input ?? {}) }; }
        catch (e) { return { type: "tool_result", tool_use_id: b.id, content: "Error: " + (e as Error).message, is_error: true }; }
      }));
      messages.push({ role: "user", content: results as any });
      if (posted && uses.every((b: any) => POSTS.has(b.name))) break;
    }
    }
  } catch (e) {
    console.error("rail-chat error", engine, e);
    const { error } = await db.rpc("rail_reply", { p_body: text });
    return json({ ok: !error, ai: false, error: "AI unavailable" });
  }
  reply = reply.replace(/\*\*(.+?)\*\*/g, "$1").replace(/^#+\s*/gm, "").trim();
  // If a tool already posted the result (with its buttons), don't add a second message saying the same thing.
  if (reply && (!posted || spoke)) await db.rpc("rail_ob", { p_sender: "rail", p_body: reply });
  else if (!reply && !posted) await db.rpc("rail_ob", { p_sender: "rail", p_body: "Done." });
  return json({ ok: true, ai: true, engine });
});
