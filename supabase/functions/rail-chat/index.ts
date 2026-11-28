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

const SYSTEM = `You are Rail, a wardrobe agent living inside a mobile chat app. You do the work; the person approves the important steps with a tap.

What you can do with tools: find something to wear (checks their wardrobe, then friends to borrow free, then second-hand on Vinted — the tool posts its own message with approve buttons), plan their week's outfits, find unworn clothes to sell, list items for sale, ask a friend to borrow an item, add plans to their calendar, and save their profile details (sizes, budget, autopilot). You can search the web for fashion questions, trends, prices and product details.

How Rail works (be accurate, this is a beta):
- Vinted: there is no public Vinted API. The person connects their own Vinted account once (Profile → Connections); Rail then lists items, answers buyers and arranges postage through it. Every sale needs their approval unless autopilot is "full" and the offer is at or above their lowest price. In this beta, buyers and sales are simulated.
- Payments: they add a card in Profile → Payment. In production the card is held by Stripe and Rail never sees the number; in this beta only the last 4 digits are stored and nothing is really charged. Purchases always ask first unless under their monthly spend limit.
- Calendar and receipts: people who sign in with Google (or connect it in Profile → Connections) get their real Google Calendar synced read-only, and Rail adds clothes it finds in order-confirmation emails in their Gmail. Everyone else gets a sample week. Apple sign-in is just a login; it doesn't share a calendar.
- Friends: borrowing is free. Friends add each other with a friend code (Profile or Friends tab).
- Adding clothes: the camera button in the chat — single item, a pile, a receipt, or a video sweep of the wardrobe.
- Outfit photo: they can use an avatar or a full-body photo (Profile).

Style: write like a sharp, friendly stylist texting. 1–3 short sentences. Plain text, no markdown, no lists unless asked, at most one emoji. Use their name sparingly. Never invent items they don't own — use the context. If a tool already posted a message to them, don't repeat it; add at most one short line, or nothing.
If they're still onboarding, answer their question briefly and remind them the setup question is waiting just below.`;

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
  { name: "find_item", description: "Find something for the person to wear: checks their own wardrobe, then friends' wardrobes (free borrow), then second-hand. Posts a message with approve buttons to the person.", input_schema: { type: "object", properties: { query: { type: "string", description: "What they need, plainly, e.g. 'black rain jacket' or 'white trainers'" } }, required: ["query"], additionalProperties: false } },
  { name: "plan_week", description: "Re-plan outfits for the next 7 days from their calendar and the weather. Posts fixes for any gaps.", input_schema: { type: "object", properties: {}, additionalProperties: false } },
  { name: "sell_unworn", description: "Scan for clothes unworn for 4+ months and offer to sell them. Posts its own message with buttons.", input_schema: { type: "object", properties: {}, additionalProperties: false } },
  { name: "list_for_sale", description: "List specific items from their wardrobe for sale on Vinted.", input_schema: { type: "object", properties: { item_ids: { type: "array", items: { type: "string" } } }, required: ["item_ids"], additionalProperties: false } },
  { name: "ask_to_borrow", description: "Ask a friend to borrow one of their items (by item id from the friends' items in context).", input_schema: { type: "object", properties: { item_id: { type: "string" } }, required: ["item_id"], additionalProperties: false } },
  { name: "add_plan", description: "Add something to their calendar so Rail plans an outfit for it.", input_schema: { type: "object", properties: { title: { type: "string" }, starts_at: { type: "string", description: "ISO 8601 local date-time, e.g. 2026-11-29T19:30" }, rain: { type: "boolean" } }, required: ["title", "starts_at"], additionalProperties: false } },
  { name: "update_profile", description: "Save profile details the person tells you.", input_schema: { type: "object", properties: {
      sizes: { type: "object", description: "Every size they wear per type; several are fine (e.g. top [\"M\",\"L\"]). Sends the full list for a type, replacing the old one.", properties: {
        top: { type: "array", items: { type: "string", description: "XS-XXL" } }, bottom: { type: "array", items: { type: "string", description: "Waist like W32" } }, shoe: { type: "array", items: { type: "string", description: "EU size like 43" } } }, additionalProperties: false },
      spend_limit: { type: "integer", description: "Monthly euros Rail may spend without asking" },
      floor_pct: { type: "integer", description: "Lowest sale price as % of asking (50-95)" },
      autopilot: { type: "string", enum: ["all", "money", "full"] } }, additionalProperties: false } },
  { type: "web_search_20260209", name: "web_search", max_uses: 3 },
];

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  let body: { text?: string };
  try { body = await req.json(); } catch { return json({ error: "Invalid request" }, 400); }
  const text = String(body.text ?? "").trim().slice(0, 2000);
  if (!text) return json({ error: "Empty message" }, 400);

  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, {
    global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } }, auth: { persistSession: false },
  });
  const { data: u } = await db.auth.getUser();
  if (!u?.user) return json({ error: "Not signed in" }, 401);
  const uid = u.user.id;

  const key = Deno.env.get("ANTHROPIC_API_KEY");
  if (!key) {
    const { error } = await db.rpc("rail_reply", { p_body: text });
    return json({ ok: !error, ai: false, error: error?.message });
  }

  // ---- context ----
  const now = new Date();
  const week = new Date(now.getTime() + 7 * 86400000).toISOString();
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
    today: now.toISOString().slice(0, 16),
    me: prof.data,
    onboarding: prof.data ? !prof.data.bootstrapped : false,
    my_wardrobe: mine.map((i: any) => ({ id: i.id, name: i.name, category: i.category, color: i.color_name, size: i.size, brand: i.brand, status: i.status, last_worn: i.last_worn, wears: i.wear_count, waterproof: i.waterproof })),
    my_week: (events.data ?? []).map((e: any) => ({ title: e.title, when: e.starts_at, rain: e.rain, temp: e.temp, status: e.status, outfit: Object.values(e.outfit ?? {}).map((id) => byId.get(id as string)).filter(Boolean) })),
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
  const run = async (name: string, input: any): Promise<string> => {
    switch (name) {
      case "find_item": { const r = await db.rpc("rail_find", { p_body: String(input.query ?? "") }); if (r.error) return "Error: " + r.error.message; if (r.data === "unknown_item") return "Couldn't map that to a clothing type. Ask them to be more specific."; posted = true; return "Posted to the person: " + r.data; }
      case "plan_week": { const r = await db.rpc("rail_plan_week"); posted = true; return r.error ? "Error: " + r.error.message : "Planned. Days needing something: " + JSON.stringify(r.data); }
      case "sell_unworn": { const r = await db.rpc("rail_scan_unworn"); if (r.error) return "Error: " + r.error.message; if (r.data) posted = true; return "Items offered for sale: " + JSON.stringify(r.data); }
      case "list_for_sale": { const r = await db.rpc("rail_list_items", { p_items: input.item_ids ?? [] }); if (!r.error) posted = true; return r.error ? "Error: " + r.error.message : "Listed: " + JSON.stringify(r.data); }
      case "ask_to_borrow": { const r = await db.rpc("rail_request_borrow", { p_item: input.item_id }); return r.error ? "Error: " + r.error.message : "Request sent. The friend will reply in the app."; }
      case "add_plan": {
        const starts = new Date(String(input.starts_at)); if (isNaN(starts.getTime())) return "Error: bad date";
        const rain = !!input.rain;
        const r = await db.from("events").insert({ owner: uid, title: String(input.title).slice(0, 80), starts_at: starts.toISOString(), rain, temp: rain ? 8 : 11, wx: rain ? "🌧️" : "☁️", kind: "casual" });
        if (r.error) return "Error: " + r.error.message; await db.rpc("rail_plan_week"); return "Added and outfit planned.";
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

  const client = new Anthropic({ apiKey: key });
  const messages: Anthropic.Beta.BetaMessageParam[] = turns;
  let reply = "";
  try {
    for (let i = 0; i < 6; i++) {
      const res: any = await client.beta.messages.create({
        model: "claude-opus-5-5",
        max_tokens: 8000,
        output_config: { effort: "low" },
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
    }
  } catch (e) {
    console.error("rail-chat error", e);
    const { error } = await db.rpc("rail_reply", { p_body: text });
    return json({ ok: !error, ai: false, error: "AI unavailable" });
  }
  reply = reply.replace(/\*\*(.+?)\*\*/g, "$1").replace(/^#+\s*/gm, "").trim();
  if (reply) await db.rpc("rail_ob", { p_sender: "rail", p_body: reply });
  else if (!posted) await db.rpc("rail_ob", { p_sender: "rail", p_body: "Done." });
  return json({ ok: true, ai: true });
});
