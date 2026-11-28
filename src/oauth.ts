import type { Session } from "@supabase/supabase-js";
import { sb } from "./supabase";

/** Read-only access: Rail plans outfits around the calendar and adds clothes it finds in order-confirmation emails. */
export const GOOGLE_SCOPES = "https://www.googleapis.com/auth/calendar.readonly https://www.googleapis.com/auth/gmail.readonly";
// offline + consent so Google returns a refresh token and Rail can keep syncing after this session.
const GOOGLE_PARAMS = { access_type: "offline", prompt: "consent" };

const redirectTo = () => window.location.origin + window.location.pathname;

export async function signInWith(provider: "google" | "apple") {
  const { error } = await sb.auth.signInWithOAuth({
    provider,
    options: provider === "google" ? { redirectTo: redirectTo(), scopes: GOOGLE_SCOPES, queryParams: GOOGLE_PARAMS } : { redirectTo: redirectTo() },
  });
  if (error) throw new Error(error.message);
}

/** Link Google to an existing (email or Apple) account. Needs "Manual linking" enabled in Supabase Auth. */
export async function connectGoogle() {
  const { error } = await sb.auth.linkIdentity({ provider: "google", options: { redirectTo: redirectTo(), scopes: GOOGLE_SCOPES, queryParams: GOOGLE_PARAMS } });
  if (error) throw new Error(error.message);
}

const doneKey = (uid: string) => "rail-oauth-ok:" + uid;

// The stored session keeps provider_token until it next refreshes, so remember which one was already handled.
const mark = (s: Session) => (s.provider_token ?? "").slice(-16) || "1";
/** Does this session still need oauth-finish (profile set-up and/or saving Google tokens)? */
export function needsFinish(s: Session) {
  let done: string | null = null;
  try { done = localStorage.getItem(doneKey(s.user.id)); } catch { /* storage blocked */ }
  if (s.provider_token) return done !== mark(s); // fresh back from Google/Apple
  return (s.user.app_metadata?.provider ?? "email") !== "email" && !done;
}

/** fatal: the account isn't usable yet (no profile). warn: signed in fine, but Google Calendar/Gmail didn't link. */
export async function finishOAuth(s: Session): Promise<{ fatal?: string; warn?: string }> {
  const { data, error } = await sb.functions.invoke("oauth-finish", { body: { provider_token: s.provider_token ?? null, provider_refresh_token: s.provider_refresh_token ?? null } });
  if (error) return { fatal: "Couldn't finish signing in. Check your connection and try again." };
  try { localStorage.setItem(doneKey(s.user.id), mark(s)); } catch { /* storage blocked */ }
  // Google tokens only ride on the first session after the redirect; drop them from the URL hash either way.
  if (window.location.hash.includes("access_token")) history.replaceState(null, "", window.location.pathname + window.location.search);
  const warn = (data as { error?: string } | null)?.error;
  return warn ? { warn } : {};
}
