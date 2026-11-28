# Rail

Consumer AI agent for Vinted users (TES Startup Weekend 2026, Team 8).
Rail plans your outfits around your week, borrows from friends, sells what you don't wear and buys what's missing. **You just approve.**

## The one job
"Get me dressed for anything, for €0." Rail executes; the person approves the key step (borrow, sell, buy).

## Tabs
**Home** (the Rail chat, with your week and the day's outfit on top) · My wardrobe · Buy & Sell · Friends

## Architecture
- **Frontend:** React 18 + Vite + TypeScript, mobile-first web app (installable to home screen), plain CSS.
- **Backend:** Supabase project `rail-hackathon` (eu-west-1).
  - Postgres tables with row-level security: profiles, items, events, approvals, borrow_requests, listings, offers, purchases, market_items, threads, messages, notifications, transactions.
  - **The agent lives in Postgres functions** (`rail_*`): plan the week, spot gaps (rain + no jacket), borrow first / buy second, scan unworn clothes, list, negotiate, accept, buy.
  - **Background loop:** `pg_cron` runs `rail_tick()` every 10 seconds (friends reply, buyers make offers, Rail counters low offers, price drops, parcels arrive). The open app also ticks every 8s.
  - **Realtime:** the app subscribes to table changes → in-app toasts + phone notifications (service worker) + badges.
  - **Not in this repo:** the tables, the `rail_*` functions, the `pg_cron` job and the `signup` edge function (creates confirmed accounts, no email step) live only in the Supabase project. `supabase/migrations/` holds just the later changes, applied by hand in the SQL editor.
  - **Edge functions** (`supabase/functions/`): `rail-ai` (tags clothes from a photo, a pile, a receipt or wardrobe-video frames, and makes product photos), `rail-chat` (Rail's replies and actions in the chat), `rail-tryon` (the person's photo wearing a planned outfit), `oauth-finish` and `google-sync` (Google/Apple sign-in, Google Calendar and Gmail).
  - **AI:** Claude when `ANTHROPIC_API_KEY` is set, otherwise Lovable AI (Gemini) through the "Rail Wardrobe" Lovable app. Scans never save made-up items: if the AI can't answer, the scan fails and offers "Add manually". If `rail-chat` fails, Rail falls back to keyword replies (`rail_reply`).

## Real vs simulated (say this in the demo)
| Real | Simulated |
|---|---|
| Sign-up, wardrobe, outfit planning, avatar | Vinted listing / selling / buying (no public Vinted API) |
| Borrowing between real users, messaging, notifications | Buyers and their offers |
| Calendar invites for pickups | Sample calendar week + weather |
| AI clothing recognition | Payment |

Demo friends (Aoife, Fionn, Mustafa, Sarah, Rory) are bots that always say yes; real users can add each other by friend code.

## Run
```bash
npm install
npm run dev          # or: npm run build && npm run preview
NODE_PATH=$(npm root -g) node tests/e2e.mjs http://127.0.0.1:4173   # end-to-end test (25 steps)
```
No `.env` is needed: the Supabase URL and publishable key are set in `src/supabase.ts` on purpose, because hosts like Lovable inject their own `VITE_SUPABASE_*` values for a different database.

## CI
Every PR to `main` runs [.github/workflows/ci.yml](.github/workflows/ci.yml) (about a minute): typecheck, unit tests (`tests/unit`, Node's built-in runner), production build, and `deno check` on the Supabase edge functions. Run the same web checks locally with `npm run ci`.
The end-to-end test is not in CI because it signs up real accounts on the live Supabase project.

## Waitlist page
The public waitlist at https://rail-wardrobe.lovable.app/waitlist is served by the Lovable project "Rail Wardrobe", not by this app. Its source of truth is [marketing/waitlist.tsx](marketing/waitlist.tsx), and the Lovable project holds an exact copy at `src/routes/waitlist.tsx`. Merging here does not deploy it. To ship a change:
1. Edit `marketing/waitlist.tsx` here.
2. Copy it verbatim over `src/routes/waitlist.tsx` in Lovable, changing nothing else. With the Lovable MCP, use `send_message` with the full file, then `read_file` to check the copy matches.
3. Publish the Lovable project. Publishing ships everything on Lovable's main, not just this page.

Keep the file out of `src/`: it imports `@tanstack/react-router`, which this app doesn't install, so the typecheck would fail. Sign-ups go to `join_waitlist` and `waitlist_count` in the same Supabase project as the app.

## Use Claude for AI
Without a key, chat, scans and product photos run on Lovable AI. To use Claude instead: Supabase dashboard → Edge Functions → Secrets → add `ANTHROPIC_API_KEY`. No redeploy needed. Gmail receipts are only read when this key is set.

## Turn on Google / Apple sign-in
Google sign-in also links Google Calendar (real events instead of the sample week) and Gmail (clothes from order-confirmation emails are added to the wardrobe). Both are read-only.

1. **SQL:** run `supabase/migrations/20261128120000_google_apple_signin.sql` and `20261128160000_calendar_event_end_times.sql` in the Supabase SQL editor.
2. **Google Cloud:** create an OAuth client (Web). Authorised redirect URI: `https://vjvacusyadeuctivcirn.supabase.co/auth/v1/callback`. Enable the Google Calendar API and Gmail API. On the consent screen add the `calendar.readonly` and `gmail.readonly` scopes and, while the app is in Testing, add each tester's Google account as a test user.
3. **Supabase → Authentication → Providers → Google:** paste the client ID and secret. Under URL Configuration add your app URLs (e.g. `http://localhost:5173`, the deployed URL) to Redirect URLs. Turn on **Manual linking** so email users can connect Google later.
4. **Supabase → Edge Functions → Secrets:** add `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` (same values). Gmail receipts also need `ANTHROPIC_API_KEY`.
5. **Deploy functions:** `supabase functions deploy oauth-finish google-sync rail-chat` (`google-sync` must be redeployed for calendar linking and end times).
6. **Apple (optional):** needs a paid Apple Developer account. Create a Services ID + Sign in with Apple key, then fill in Supabase → Providers → Apple. Apple is login only; it doesn't share a calendar or mail.

### Google Calendar, for whoever wires up login
Calendar sync doesn't depend on which login screen is used. `src/calendar.ts` is the hand-off:
1. On the Google OAuth redirect, request `CALENDAR_SCOPE` with `GOOGLE_OFFLINE_PARAMS` (offline access + consent, so Google returns a refresh token).
2. Back in the app, call `linkGoogleCalendar(session)` once. The `google-sync` function (`action: "link"`) stores the refresh token server-side, sets `profiles.calendar_google`, and runs the first sync.
3. From then on, the app opening (`syncGoogle()`) and Profile → Sync keep the next 14 days of timed events in the `events` table, which the week on Home shows. Use `syncGoogle({ calendarOnly: true })` to skip Gmail.

Run `supabase/migrations/20261128160000_calendar_event_end_times.sql` to also store end times (sync still works without it).

## Next: WhatsApp-native
The Rail chat on Home already works like WhatsApp: Rail texts first, tap-to-approve buttons. Next step is to pipe the same `messages` + `rail_respond` through Telegram (instant) or the WhatsApp Business API (needs Meta approval).
