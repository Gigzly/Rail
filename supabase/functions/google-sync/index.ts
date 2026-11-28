import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2.45.4";
import { cors, disconnect, json, linkGoogle, syncAll } from "../_shared/google.ts";

// Google Calendar (+ Gmail receipts) for the signed-in person. Independent of how they signed in.
// Body: { action?: "sync" | "link" | "disconnect", force?: boolean, only?: "calendar", provider_token?, provider_refresh_token? }
//  - sync (default): re-sync; at most every 15 minutes unless forced. only: "calendar" skips Gmail.
//  - link: save Google tokens from a fresh OAuth session, then run the first sync in the background.
//  - disconnect: revoke Google and remove synced events.

declare const EdgeRuntime: { waitUntil(p: Promise<unknown>): void };

const MIN_GAP_MS = 15 * 60 * 1000;

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const authHeader = req.headers.get("Authorization") ?? "";
  const user = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, { global: { headers: { Authorization: authHeader } }, auth: { persistSession: false } });
  const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
  const { data: u } = await user.auth.getUser();
  if (!u?.user) return json({ error: "Not signed in" }, 401);

  let body: { action?: string; force?: boolean; only?: string; provider_token?: string | null; provider_refresh_token?: string | null } = {};
  try { body = await req.json(); } catch { /* defaults */ }

  if (body.action === "disconnect") { await disconnect(admin, u.user.id); return json({ ok: true }); }
  const only = body.only === "calendar" ? "calendar" as const : undefined;

  if (body.action === "link") {
    const r = await linkGoogle(admin, u.user, body);
    if (r.google) EdgeRuntime.waitUntil(syncAll(admin, user, u.user.id, { authHeader, only }).catch((e) => console.error("first sync", e)));
    return json({ ok: true, ...r });
  }

  const { data: acct } = await admin.from("google_accounts").select("last_sync").eq("user_id", u.user.id).maybeSingle();
  if (!acct) return json({ connected: false });
  if (!body.force && acct.last_sync && Date.now() - new Date(acct.last_sync).getTime() < MIN_GAP_MS) return json({ connected: true, skipped: "recent" });
  try { return json(await syncAll(admin, user, u.user.id, { authHeader, only })); }
  catch (e) { console.error("google-sync", e); return json({ connected: true, error: "Google sync failed. Try again later." }); }
});
