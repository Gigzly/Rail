import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2.45.4";
import { CAL_SCOPE, cors, GMAIL_SCOPE, grantedScopes, json, syncAll } from "../_shared/google.ts";

// Called by the app straight after a Google or Apple sign-in.
// 1. Makes sure the person has a Rail profile (email sign-ups get one from the `signup` function; OAuth sign-ups don't).
// 2. For Google: stores the refresh token server-side and starts the first Calendar + Gmail sync in the background.

declare const EdgeRuntime: { waitUntil(p: Promise<unknown>): void };

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const authHeader = req.headers.get("Authorization") ?? "";
  const user = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, { global: { headers: { Authorization: authHeader } }, auth: { persistSession: false } });
  const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
  const { data: u } = await user.auth.getUser();
  if (!u?.user) return json({ error: "Not signed in" }, 401);
  const uid = u.user.id;

  let body: { provider_token?: string | null; provider_refresh_token?: string | null } = {};
  try { body = await req.json(); } catch { /* empty body is fine */ }

  // 1. Profile
  const { data: prof } = await admin.from("profiles").select("id").eq("id", uid).maybeSingle();
  if (!prof) {
    const meta = u.user.user_metadata ?? {};
    const name = String(meta.given_name ?? meta.full_name ?? meta.name ?? u.user.email?.split("@")[0] ?? "there").split(" ")[0].slice(0, 40);
    const { error } = await admin.from("profiles").insert({ id: uid, name });
    if (error) { console.error("profile insert", error); return json({ error: "Couldn't set up your profile. Try again." }, 500); }
  }

  // 2. Google tokens (only present on the session right after the Google redirect)
  const provider = u.user.app_metadata?.provider;
  const linkedGoogle = provider === "google" || (u.user.identities ?? []).some((i) => i.provider === "google");
  if (!linkedGoogle || !body.provider_token) return json({ ok: true, google: false });

  const scopes = await grantedScopes(body.provider_token);
  const cal = scopes.includes(CAL_SCOPE), gmail = scopes.includes(GMAIL_SCOPE);
  if (body.provider_refresh_token) {
    const googleEmail = (u.user.identities ?? []).find((i) => i.provider === "google")?.identity_data?.email ?? null;
    const { error } = await admin.from("google_accounts").upsert({ user_id: uid, refresh_token: body.provider_refresh_token, scopes, google_email: googleEmail, connected_at: new Date().toISOString() });
    if (error) { console.error("store token", error); return json({ ok: true, google: false, error: "Couldn't link Google Calendar and Gmail." }); }
  } else {
    // No refresh token (Google only sends one on a consent screen). Keep any we already have.
    const { data: had } = await admin.from("google_accounts").select("user_id").eq("user_id", uid).maybeSingle();
    if (!had) return json({ ok: true, google: false, error: "Google didn't grant offline access. Try connecting again." });
    await admin.from("google_accounts").update({ scopes }).eq("user_id", uid);
  }
  await admin.from("profiles").update({ calendar_google: cal, gmail_connected: gmail, ...(cal ? { calendar_connected: true } : {}) }).eq("id", uid);

  // First sync can take a while (Gmail + AI), so answer now and keep working in the background.
  EdgeRuntime.waitUntil(syncAll(admin, user, uid, { authHeader }).catch((e) => console.error("first sync", e)));
  return json({ ok: true, google: true, calendar: cal, gmail });
});
