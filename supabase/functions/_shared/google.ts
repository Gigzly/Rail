// Google Calendar + Gmail receipt sync, shared by oauth-finish (right after sign-in) and google-sync (later syncs).
// Needs GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET (the same OAuth client set up in Supabase Auth → Google).
// Gmail receipts also need ANTHROPIC_API_KEY; without it, receipts are left unscanned until the key is added.
import Anthropic from "npm:@anthropic-ai/sdk";
import type { SupabaseClient } from "npm:@supabase/supabase-js@2.45.4";

export const CAL_SCOPE = "https://www.googleapis.com/auth/calendar.readonly";
export const GMAIL_SCOPE = "https://www.googleapis.com/auth/gmail.readonly";

export const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
export const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

const CATS = ["top", "bottom", "jacket", "shoes", "dress", "other"];
const DAYS_AHEAD = 14;
const MAX_EMAILS = 10;
const MAX_CAL_PAGES = 5;

/** Scopes actually granted to an access token (the person may have unticked Gmail or Calendar). */
export async function grantedScopes(accessToken: string): Promise<string> {
  const r = await fetch(`https://oauth2.googleapis.com/tokeninfo?access_token=${encodeURIComponent(accessToken)}`, { signal: AbortSignal.timeout(8000) });
  if (!r.ok) return "";
  const j = await r.json();
  return String(j.scope ?? "");
}

export async function accessTokenFor(refreshToken: string): Promise<string | null> {
  const id = Deno.env.get("GOOGLE_CLIENT_ID"), secret = Deno.env.get("GOOGLE_CLIENT_SECRET");
  if (!id || !secret) throw new Error("GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET not set");
  const r = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST", signal: AbortSignal.timeout(8000),
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: id, client_secret: secret, refresh_token: refreshToken, grant_type: "refresh_token" }),
  });
  if (r.status === 400 || r.status === 401) return null; // revoked or expired: treat as disconnected
  if (!r.ok) throw new Error(`google token ${r.status}`);
  return (await r.json()).access_token as string;
}

const gget = async (token: string, url: string) => {
  const r = await fetch(url, { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(10000) });
  if (!r.ok) throw new Error(`google ${r.status} ${url.split("?")[0]}`);
  return r.json();
};

/** A timed Google Calendar event, as Rail stores it. */
export type GoogleEvent = { id: string; title: string; starts_at: string; ends_at: string | null };

/** Read the next two weeks of the primary Google Calendar (all pages). Timed events only. */
export async function fetchCalendarEvents(token: string, days = DAYS_AHEAD): Promise<GoogleEvent[]> {
  const now = new Date(), until = new Date(now.getTime() + days * 86400000);
  const out: GoogleEvent[] = [];
  let pageToken: string | undefined;
  for (let page = 0; page < MAX_CAL_PAGES; page++) {
    const q = new URLSearchParams({ timeMin: now.toISOString(), timeMax: until.toISOString(), singleEvents: "true", orderBy: "startTime", maxResults: "100" });
    if (pageToken) q.set("pageToken", pageToken);
    const data = await gget(token, `https://www.googleapis.com/calendar/v3/calendars/primary/events?${q}`);
    // Timed events only: all-day blocks (holidays, birthdays) don't need an outfit at a time of day.
    for (const e of (data.items ?? []) as any[]) {
      if (e.status === "cancelled" || !e.start?.dateTime) continue;
      out.push({
        id: String(e.id),
        title: String(e.summary ?? "Busy").slice(0, 80),
        starts_at: new Date(e.start.dateTime).toISOString(),
        ends_at: e.end?.dateTime ? new Date(e.end.dateTime).toISOString() : null,
      });
    }
    pageToken = data.nextPageToken;
    if (!pageToken) break;
  }
  return out;
}

// ends_at comes from migration 20261128160000; until it's applied, sync without it instead of failing.
const missingColumn = (e: { code?: string; message?: string } | null) => !!e && (e.code === "42703" || e.code === "PGRST204" || /ends_at/.test(e.message ?? ""));

/** Copy the next two weeks of the primary Google Calendar into Rail's events table. */
export async function syncCalendar(admin: SupabaseClient, uid: string, token: string) {
  const now = new Date(), until = new Date(now.getTime() + DAYS_AHEAD * 86400000);
  const g = await fetchCalendarEvents(token);

  const { data: have } = await admin.from("events").select("id,google_event_id").eq("owner", uid).not("google_event_id", "is", null)
    .gte("starts_at", now.toISOString()).lte("starts_at", until.toISOString());
  const known = new Map((have ?? []).map((r: any) => [r.google_event_id as string, r.id as string]));

  const fresh = g.filter((e) => !known.has(e.id));
  if (fresh.length) {
    const rows = fresh.map((e) => ({ owner: uid, title: e.title, starts_at: e.starts_at, ends_at: e.ends_at, google_event_id: e.id, kind: "casual", rain: false, temp: 11, wx: "☁️" }));
    let { error } = await admin.from("events").insert(rows);
    if (missingColumn(error)) ({ error } = await admin.from("events").insert(rows.map(({ ends_at: _, ...r }) => r)));
    if (error) throw error;
  }
  // Existing ones: only title and times can change in Google; keep Rail's outfit and weather.
  for (const e of g.filter((e) => known.has(e.id))) {
    const id = known.get(e.id)!;
    const { error } = await admin.from("events").update({ title: e.title, starts_at: e.starts_at, ends_at: e.ends_at }).eq("id", id);
    if (missingColumn(error)) await admin.from("events").update({ title: e.title, starts_at: e.starts_at }).eq("id", id);
  }
  // Deleted or moved out of the window in Google → remove from Rail.
  const gone = [...known.keys()].filter((id) => !g.some((e) => e.id === id));
  if (gone.length) await admin.from("events").delete().eq("owner", uid).in("google_event_id", gone);
  return { added: fresh.length, updated: g.length - fresh.length, removed: gone.length };
}

type Found = { name: string; category: string; color: string; color_name?: string; size?: string; brand?: string; waterproof?: boolean };

function emailText(payload: any): string {
  const parts: any[] = [];
  const walk = (p: any) => { if (!p) return; parts.push(p); (p.parts ?? []).forEach(walk); };
  walk(payload);
  const dec = (s: string) => { try { return new TextDecoder().decode(Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0))); } catch { return ""; } };
  const plain = parts.find((p) => p.mimeType === "text/plain" && p.body?.data);
  if (plain) return dec(plain.body.data);
  const html = parts.find((p) => p.mimeType === "text/html" && p.body?.data);
  if (!html) return "";
  return dec(html.body.data).replace(/<style[\s\S]*?<\/style>/gi, " ").replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/\s+/g, " ");
}

/** Find order confirmations in Gmail, have Claude pull out the clothes, and add them to the wardrobe. */
export async function syncGmail(admin: SupabaseClient, user: SupabaseClient, uid: string, token: string) {
  const key = Deno.env.get("ANTHROPIC_API_KEY");
  if (!key) return { scanned: 0, added: 0, skipped: "no_ai_key" };

  const q = '(category:purchases OR subject:(receipt OR "order confirmation" OR "your order" OR "order confirmed")) newer_than:1y -in:spam -in:trash';
  const list = await gget(token, `https://gmail.googleapis.com/gmail/v1/users/me/messages?${new URLSearchParams({ q, maxResults: "40" })}`);
  const ids = ((list.messages ?? []) as any[]).map((m) => String(m.id));
  if (!ids.length) return { scanned: 0, added: 0 };
  const { data: seen } = await admin.from("gmail_receipts").select("message_id").eq("user_id", uid).in("message_id", ids);
  const todo = ids.filter((id) => !(seen ?? []).some((s: any) => s.message_id === id)).slice(0, MAX_EMAILS);
  if (!todo.length) return { scanned: 0, added: 0 };

  const emails = await Promise.all(todo.map(async (id) => {
    const m = await gget(token, `https://gmail.googleapis.com/gmail/v1/users/me/messages/${id}?format=full`);
    const h = (n: string) => ((m.payload?.headers ?? []) as any[]).find((x) => x.name?.toLowerCase() === n)?.value ?? "";
    return { id, from: h("from"), subject: h("subject"), text: emailText(m.payload).slice(0, 5000) };
  }));

  const client = new Anthropic({ apiKey: key });
  const response = await client.beta.messages.create({
    model: "claude-sonnet-5-5",
    max_tokens: 16000,
    output_config: { effort: "medium" },
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    system: "You read order-confirmation emails for a wardrobe app and list only clothing, footwear and outerwear that was bought (ignore returns, cancellations, marketing, groceries, electronics, tickets). Reply with JSON only: {\"emails\":[{\"id\":string,\"items\":[{\"name\":string (short plain name, e.g. 'Navy rain jacket'),\"category\":one of top|bottom|jacket|shoes|dress|other,\"color\":hex like #22324f,\"color_name\":string,\"size\":string or null,\"brand\":string or null (the shop),\"waterproof\":boolean}]}]}. Include every email id, with an empty items list if it has no clothes.",
    messages: [{ role: "user", content: emails.map((e) => `<email id="${e.id}">\nFrom: ${e.from}\nSubject: ${e.subject}\n\n${e.text}\n</email>`).join("\n\n") }],
  } as any);
  const text = ((response as any).content as any[]).filter((b) => b.type === "text").map((b) => b.text).join("");
  const match = text.match(/\{[\s\S]*\}/);
  const parsed = match ? JSON.parse(match[0]) : { emails: [] };

  const byId = new Map<string, Found[]>();
  for (const e of (parsed.emails ?? []) as any[]) {
    byId.set(String(e.id), ((e.items ?? []) as any[]).slice(0, 15).map((x) => ({
      name: String(x?.name ?? "Item").slice(0, 60),
      category: CATS.includes(x?.category) ? x.category : "other",
      color: /^#[0-9a-fA-F]{6}$/.test(x?.color) ? x.color : "#888888",
      color_name: x?.color_name ? String(x.color_name).slice(0, 30) : undefined,
      size: x?.size ? String(x.size).slice(0, 12) : undefined,
      brand: x?.brand ? String(x.brand).slice(0, 30) : undefined,
      waterproof: Boolean(x?.waterproof),
    })));
  }
  const found = emails.flatMap((e) => byId.get(e.id) ?? []);
  if (found.length) {
    // rail_add_items runs as the person (auth.uid()), same as a photographed receipt.
    const { error } = await user.rpc("rail_add_items", { p_items: found.map((f) => ({ ...f, source: "receipt", wear_count: 0, last_worn: null })) });
    if (error) throw error;
  }
  await admin.from("gmail_receipts").upsert(emails.map((e) => ({ user_id: uid, message_id: e.id, subject: e.subject.slice(0, 200), items: (byId.get(e.id) ?? []).length })));
  return { scanned: emails.length, added: found.length, names: found.slice(0, 6).map((f) => f.name.toLowerCase()) };
}

/** Run whichever syncs this person granted, then tell them in their Rail chat what changed. */
export async function syncAll(admin: SupabaseClient, user: SupabaseClient, uid: string, opts: { authHeader: string; only?: "calendar" }) {
  const { data: acct } = await admin.from("google_accounts").select("refresh_token,scopes").eq("user_id", uid).maybeSingle();
  if (!acct) return { connected: false };
  const token = await accessTokenFor(acct.refresh_token);
  if (!token) { await disconnect(admin, uid); return { connected: false, reason: "Google access was revoked. Sign in with Google again to reconnect." }; }

  const out: Record<string, unknown> = { connected: true };
  if (acct.scopes.includes(CAL_SCOPE)) {
    try { out.calendar = await syncCalendar(admin, uid, token); await user.rpc("rail_plan_week"); }
    catch (e) { console.error("calendar sync", e); out.calendar = { error: "Calendar sync failed" }; }
  }
  if (opts.only !== "calendar" && acct.scopes.includes(GMAIL_SCOPE)) {
    try {
      const g = await syncGmail(admin, user, uid, token);
      out.gmail = g;
      if (g.added && "names" in g) {
        await user.rpc("rail_ob", { p_sender: "rail", p_body: `I found ${g.added} clothing item${g.added === 1 ? "" : "s"} in your Gmail receipts and added them to your wardrobe: ${(g.names as string[]).join(", ")}${g.added > 6 ? "…" : "."} You can edit them in My wardrobe.` });
        // Look up real shop photos for the new items, same as a photographed receipt.
        const { data: rows } = await admin.from("items").select("id").eq("owner", uid).eq("source", "receipt").is("image_url", null).order("created_at", { ascending: false }).limit(g.added);
        const ids = (rows ?? []).map((r: any) => r.id);
        if (ids.length) await fetch(`${Deno.env.get("SUPABASE_URL")}/functions/v1/rail-ai`, {
          method: "POST", signal: AbortSignal.timeout(60000),
          headers: { "Content-Type": "application/json", Authorization: opts.authHeader, apikey: Deno.env.get("SUPABASE_ANON_KEY")! },
          body: JSON.stringify({ mode: "image", item_ids: ids }),
        }).catch((e) => console.error("image lookup", e));
      }
    } catch (e) { console.error("gmail sync", e); out.gmail = { error: "Gmail receipt scan failed" }; }
  }
  await admin.from("google_accounts").update({ last_sync: new Date().toISOString() }).eq("user_id", uid);
  return out;
}

export type GoogleTokens = { provider_token?: string | null; provider_refresh_token?: string | null };

/**
 * Save Google tokens for a signed-in person so Rail can keep reading their calendar.
 * Works with any sign-in: pass the provider_token / provider_refresh_token from the Supabase
 * session straight after a Google OAuth redirect (signInWithOAuth or linkIdentity) that asked for
 * CAL_SCOPE with access_type=offline and prompt=consent.
 */
export async function linkGoogle(admin: SupabaseClient, u: { id: string; identities?: { provider: string; identity_data?: Record<string, any> }[] }, t: GoogleTokens) {
  if (!t.provider_token) return { google: false, error: "No Google token. Sign in with Google first." };
  const scopes = await grantedScopes(t.provider_token);
  const cal = scopes.includes(CAL_SCOPE), gmail = scopes.includes(GMAIL_SCOPE);
  if (t.provider_refresh_token) {
    const googleEmail = (u.identities ?? []).find((i) => i.provider === "google")?.identity_data?.email ?? null;
    const { error } = await admin.from("google_accounts").upsert({ user_id: u.id, refresh_token: t.provider_refresh_token, scopes, google_email: googleEmail, connected_at: new Date().toISOString() });
    if (error) { console.error("store token", error); return { google: false, error: "Couldn't link Google Calendar." }; }
  } else {
    // No refresh token (Google only sends one on a consent screen). Keep any we already have.
    const { data: had } = await admin.from("google_accounts").select("user_id").eq("user_id", u.id).maybeSingle();
    if (!had) return { google: false, error: "Google didn't grant offline access. Try connecting again." };
    await admin.from("google_accounts").update({ scopes }).eq("user_id", u.id);
  }
  await admin.from("profiles").update({ calendar_google: cal, gmail_connected: gmail, ...(cal ? { calendar_connected: true } : {}) }).eq("id", u.id);
  return { google: true, calendar: cal, gmail };
}

export async function disconnect(admin: SupabaseClient, uid: string) {
  const { data: acct } = await admin.from("google_accounts").select("refresh_token").eq("user_id", uid).maybeSingle();
  if (acct) await fetch(`https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(acct.refresh_token)}`, { method: "POST", signal: AbortSignal.timeout(8000) }).catch(() => undefined);
  await admin.from("google_accounts").delete().eq("user_id", uid);
  await admin.from("events").delete().eq("owner", uid).not("google_event_id", "is", null);
  await admin.from("profiles").update({ calendar_google: false, gmail_connected: false }).eq("id", uid);
}
