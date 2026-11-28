// Friend links and QR codes (issue #4). Pure helpers, no DOM, so they're unit tested.
//
// A friend QR holds a link like https://<app>/?friend=7F3K2A. Scanning it with the phone's camera opens Rail and adds
// the friend (after sign-in if needed). The in-app scanner reads the same link, or a bare code.

export const FRIEND_PARAM = "friend";

/** Friend codes are short and alphanumeric (e.g. 7F3K2A). */
const CODE = /^[A-Z0-9]{4,12}$/;

export const normCode = (s: string) => s.trim().toUpperCase().replace(/[\s-]/g, "");

/** The link a friend QR holds. `base` is the app's address, e.g. window.location.origin. */
export function friendLink(base: string, code: string): string {
  const u = new URL("/", base);
  u.searchParams.set(FRIEND_PARAM, normCode(code));
  return u.toString();
}

/** A friend code from scanned text: a Rail friend link (any host), or a bare code. Null when it isn't one. */
export function parseFriendCode(text: string): string | null {
  const t = text.trim();
  if (!t) return null;
  if (/^https?:\/\//i.test(t)) {
    try {
      const v = new URL(t).searchParams.get(FRIEND_PARAM);
      const c = v ? normCode(v) : "";
      return CODE.test(c) ? c : null;
    } catch { return null; }
  }
  const c = normCode(t);
  return CODE.test(c) ? c : null;
}

/** Remove ?friend= from a URL, keeping everything else (for history.replaceState after reading it). */
export function withoutFriendParam(href: string): string {
  const u = new URL(href);
  u.searchParams.delete(FRIEND_PARAM);
  return u.pathname + (u.search === "?" ? "" : u.search) + u.hash;
}

/** Plain-English message for rail_add_friend errors. */
export function friendError(message: string): string {
  const m = message.toLowerCase();
  if (/own|yourself|self/.test(m)) return "That's your own code. Ask your friend to show theirs.";
  if (/already/.test(m)) return "You're already friends.";
  if (/not found|no (such|user|profile)|invalid|unknown/.test(m)) return "No one has that code. Check it and try again.";
  return message;
}
