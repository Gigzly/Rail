import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2.45.4";

// AI try-on: edits the person's own full-body photo so they're wearing the planned outfit.
// Uses Lovable AI's Gemini 3.1 Flash Image through the authenticated bridge on the Lovable app: in testing it kept
// the person, pose and background better than the Pro image model, at a fraction of the cost and time.
// A look is made once per (photo, outfit) and reused on every day with the same outfit.

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });
const LLM_URL = "https://rail-wardrobe.lovable.app/api/public/rail-llm";
const IMAGE_MODEL = "google/gemini-3.1-flash-image";

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  let body: { event_id?: string; force?: boolean };
  try { body = await req.json(); } catch { return json({ error: "Invalid request" }, 400); }
  const auth = req.headers.get("Authorization") ?? "";
  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, { global: { headers: { Authorization: auth } }, auth: { persistSession: false } });
  const { data: u } = await db.auth.getUser();
  if (!u?.user) return json({ error: "Not signed in" }, 401);
  const uid = u.user.id;

  const [{ data: prof }, { data: ev }] = await Promise.all([
    db.from("profiles").select("photo_url").eq("id", uid).single(),
    db.from("events").select("id,title,rain,temp,outfit,look_url,look_key").eq("id", body.event_id ?? "").eq("owner", uid).maybeSingle(),
  ]);
  if (!prof?.photo_url) return json({ error: "Add a full-body photo first (Profile → Outfit view)." }, 400);
  if (!ev) return json({ error: "Plan not found" }, 404);
  const slots = ["jacket", "top", "bottom", "shoes"].filter((k) => (ev.outfit ?? {})[k]);
  const ids = slots.map((k) => (ev.outfit ?? {})[k]) as string[];
  if (!ids.length) return json({ error: "No outfit planned yet" }, 400);
  const key = `${prof.photo_url}|${ids.join(",")}`;
  if (!body.force && ev.look_url && ev.look_key === key) return json({ url: ev.look_url, cached: true });
  if (!body.force) {
    // Same outfit already styled on another day: reuse it for free.
    const { data: same } = await db.from("events").select("look_url").eq("owner", uid).eq("look_key", key).not("look_url", "is", null).limit(1).maybeSingle();
    if (same?.look_url) { await db.from("events").update({ look_url: same.look_url, look_key: key }).eq("id", ev.id); return json({ url: same.look_url, cached: true }); }
  }

  const { data: items } = await db.from("items").select("id,name,category,color_name,brand,image_url").in("id", ids);
  const pieces = ids.map((id) => (items ?? []).find((i: any) => i.id === id)).filter(Boolean) as any[];
  const label = (p: any) => { const slot = slots[ids.indexOf(p.id)]; return slot === "jacket" && p.category === "top" ? "outer layer, worn open over the top" : slot; };
  const described = pieces.map((p) => `${label(p)}: ${[p.color_name, p.brand, p.name].filter(Boolean).join(" ")}`).join("; ");
  const onlyLayer = !slots.includes("jacket") && /overshirt|shacket|cardigan|flannel/i.test(pieces.find((p) => p.id === ev.outfit?.top)?.name ?? "");
  const refs = pieces.filter((p) => /^https:\/\//.test(p.image_url ?? "")).slice(0, 3);

  const content: any[] = [
    { type: "text", text: `Edit the FIRST photo: dress this exact person in the outfit below. Keep their face, hair, skin tone, body shape, pose, framing and background exactly the same; only change the clothes. Photorealistic, natural fabric folds and lighting, full body visible. Outfit — ${described}. Wear exactly these garments and nothing else visible.${onlyLayer ? " The overshirt is the only top, so wear it buttoned up with no t-shirt showing." : ""}${refs.length ? " The other photos show the actual garments; match their colour, style and details." : ""}${ev.rain ? " It's raining, so the jacket is worn closed." : ""}` },
    { type: "image_url", image_url: { url: prof.photo_url } },
    ...refs.map((p) => ({ type: "image_url", image_url: { url: p.image_url } })),
  ];
  const r = await fetch(LLM_URL, { method: "POST", headers: { Authorization: auth, "Content-Type": "application/json" }, body: JSON.stringify({ model: IMAGE_MODEL, modalities: ["image", "text"], messages: [{ role: "user", content }] }) });
  if (!r.ok) { const t = await r.text(); console.error("tryon llm", r.status, t.slice(0, 300)); return json({ error: r.status === 402 ? "Lovable AI credits have run out." : r.status === 429 ? "Too many try-ons at once. Try again in a minute." : "Couldn't style that one. Try again." }, 502); }
  const data = await r.json();
  const img: string | undefined = data?.choices?.[0]?.message?.images?.[0]?.image_url?.url;
  if (!img) { console.error("tryon: no image", JSON.stringify(data).slice(0, 300)); return json({ error: "The AI didn't return a picture. Try again." }, 502); }

  let bytes: Uint8Array, type = "image/png";
  if (img.startsWith("data:")) {
    const m = img.match(/^data:([^;]+);base64,(.*)$/);
    if (!m) return json({ error: "Bad image" }, 502);
    type = m[1]; bytes = Uint8Array.from(atob(m[2]), (c) => c.charCodeAt(0));
  } else {
    const f = await fetch(img); type = f.headers.get("content-type") ?? type; bytes = new Uint8Array(await f.arrayBuffer());
  }
  const path = `${uid}/look-${ev.id}-${Date.now()}.${type.includes("jpeg") ? "jpg" : "png"}`;
  const up = await db.storage.from("items").upload(path, bytes, { contentType: type });
  if (up.error) return json({ error: up.error.message }, 500);
  const url = db.storage.from("items").getPublicUrl(path).data.publicUrl;
  await db.from("events").update({ look_url: url, look_key: key }).eq("id", ev.id);
  return json({ url });
});
