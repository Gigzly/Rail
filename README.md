# Rail — your wardrobe, run for you

Consumer AI agent for Vinted users (TES Startup Weekend 2026, Team 8).
Rail plans your outfits around your week, borrows from friends, sells what you don't wear and buys what's missing. **You just approve.**

## The one job
"Get me dressed for anything, for €0." Rail executes; the person approves the key step (borrow, sell, buy).

## Tabs
Wardrobe · Buy & Sell · **Home (calendar)** · Messages · Friends

## Architecture
- **Frontend:** React 18 + Vite + TypeScript, mobile-first web app (installable to home screen), plain CSS.
- **Backend:** Supabase project `rail-hackathon` (eu-west-1).
  - Postgres tables with row-level security: profiles, items, events, approvals, borrow_requests, listings, offers, purchases, market_items, threads, messages, notifications, transactions.
  - **The agent lives in Postgres functions** (`rail_*`): plan the week, spot gaps (rain + no jacket), borrow first / buy second, scan unworn clothes, list, negotiate, accept, buy.
  - **Background loop:** `pg_cron` runs `rail_tick()` every 10 seconds (friends reply, buyers make offers, Rail counters low offers, price drops, parcels arrive). The open app also ticks every 8s.
  - **Realtime:** the app subscribes to table changes → in-app toasts + phone notifications (service worker) + badges.
  - **Edge functions:** `signup` (creates confirmed accounts, no email step) and `rail-ai` (Claude vision tags clothes from a photo, a pile, a receipt or wardrobe-video frames; falls back to demo results if `ANTHROPIC_API_KEY` isn't set).

## Real vs simulated (say this in the demo)
| Real | Simulated |
|---|---|
| Sign-up, wardrobe, outfit planning, avatar | Vinted listing / selling / buying (no public Vinted API) |
| Borrowing between real users, messaging, notifications | Buyers and their offers |
| Calendar invites for pickups | Sample calendar week + weather |
| AI clothing recognition (with API key) | Payment |

Demo friends (Aoife, Fionn, Mustafa, Sarah, Rory) are bots that always say yes; real users can add each other by friend code.

## Run
```bash
npm install
cp .env.example .env
npm run dev          # or: npm run build && npm run preview
NODE_PATH=$(npm root -g) node tests/e2e.mjs http://127.0.0.1:4173   # end-to-end test (17 steps)
```

## Turn on real AI
Supabase dashboard → Edge Functions → Secrets → add `ANTHROPIC_API_KEY`. No redeploy needed.

## Next: WhatsApp-native
The Rail chat thread (Messages → Rail) already works like WhatsApp: Rail texts first, tap-to-approve buttons. Next step is to pipe the same `messages` + `rail_respond` through Telegram (instant) or the WhatsApp Business API (needs Meta approval).
