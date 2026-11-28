import type { Session } from "@supabase/supabase-js";
import { sb } from "./supabase";

/**
 * Google Calendar for Rail, independent of how the person signed in.
 *
 * For the login flow: request CALENDAR_SCOPE with GOOGLE_OFFLINE_PARAMS on the Google OAuth
 * redirect (signInWithOAuth or linkIdentity), then, back in the app, call
 * linkGoogleCalendar(session) once. After that Rail keeps the calendar in sync on its own
 * (server-side refresh token); the Home calendar shows the events from the `events` table.
 */
export const CALENDAR_SCOPE = "https://www.googleapis.com/auth/calendar.readonly";
/** Google only returns a refresh token with offline access on a consent screen. */
export const GOOGLE_OFFLINE_PARAMS = { access_type: "offline", prompt: "consent" } as const;

export type CalendarSyncResult = { added: number; updated: number; removed: number } | { error: string };
export type GoogleSyncResponse = {
  connected?: boolean; skipped?: string; reason?: string; error?: string;
  calendar?: CalendarSyncResult;
  gmail?: { scanned?: number; added?: number; skipped?: string } | { error: string };
};
export type LinkResponse = { ok?: boolean; google: boolean; calendar?: boolean; gmail?: boolean; error?: string };

const call = async <T>(body: Record<string, unknown>): Promise<T> => {
  const { data, error } = await sb.functions.invoke("google-sync", { body });
  if (error) throw new Error("Couldn't reach Google sync. Check your connection and try again.");
  return data as T;
};

/** Save the Google tokens from a fresh OAuth session server-side and start the first calendar sync. */
export async function linkGoogleCalendar(s: Pick<Session, "provider_token" | "provider_refresh_token">): Promise<LinkResponse> {
  if (!s.provider_token) return { google: false, error: "No Google token on this session. Sign in with Google first." };
  return call<LinkResponse>({ action: "link", provider_token: s.provider_token, provider_refresh_token: s.provider_refresh_token ?? null });
}

/**
 * Pull the latest events from Google. Skipped server-side if it synced in the last 15 minutes unless force.
 * calendarOnly skips the Gmail receipt scan.
 */
export function syncGoogle(opts: { force?: boolean; calendarOnly?: boolean } = {}): Promise<GoogleSyncResponse> {
  return call<GoogleSyncResponse>({ ...(opts.force ? { force: true } : {}), ...(opts.calendarOnly ? { only: "calendar" } : {}) });
}

/** Revoke Google access and remove the synced events. */
export function disconnectGoogle(): Promise<{ ok?: boolean }> {
  return call<{ ok?: boolean }>({ action: "disconnect" });
}
