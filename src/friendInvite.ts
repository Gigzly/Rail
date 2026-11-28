import { FRIEND_PARAM, friendError, normCode, parseFriendCode, withoutFriendParam } from "./friendLink";
import { sb } from "./supabase";

// Opening a friend link (?friend=CODE) saves the code on the device, so it survives sign-up, login or the
// "coming soon" screen. The app adds the friend once someone is signed in and inside the app.
const KEY = "rail-pending-friend";

/** Call once at startup: read ?friend= from the address bar, remember it, and tidy the URL. */
export function captureFriendInvite() {
  try {
    const code = parseFriendCode(new URL(window.location.href).searchParams.get(FRIEND_PARAM) ?? "");
    if (!new URL(window.location.href).searchParams.has(FRIEND_PARAM)) return;
    if (code) localStorage.setItem(KEY, code);
    history.replaceState(null, "", withoutFriendParam(window.location.href));
  } catch { /* storage blocked or old browser */ }
}

/** The saved invite code, removed so it's only used once. */
export function takePendingFriend(): string | null {
  try { const c = localStorage.getItem(KEY); if (c) localStorage.removeItem(KEY); return c; } catch { return null; }
}

/** Add a friend by code. Resolves to their name, or a plain-English error. */
export async function addFriendByCode(code: string, ownCode?: string | null): Promise<{ name: string } | { error: string }> {
  const c = normCode(code);
  if (ownCode && c === normCode(ownCode)) return { error: friendError("own code") };
  const { data, error } = await sb.rpc("rail_add_friend", { p_code: c });
  if (error) return { error: friendError(error.message) };
  return { name: String(data ?? "Your friend") };
}
