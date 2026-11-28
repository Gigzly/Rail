# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

Rail is a hackathon demo (TES Startup Weekend 2026): a mobile-first PWA where an AI "wardrobe agent" plans outfits around your week, borrows from friends, sells unworn clothes and buys what's missing, with the person only tapping to approve. `README.md` covers setup of Google/Apple sign-in and the waitlist page. `PRODUCT.md` holds the product, voice and copy rules. Read it before changing anything user-facing.

## Commands

```bash
npm install
npm run dev              # Vite on :5173 (.claude/launch.json "rail-dev" uses --port 5173 --strictPort)
npm run build            # tsc -b && vite build
npm run preview          # serves dist on :4173
npm run typecheck        # tsc -b (covers src/ only)
npm run test:unit        # node --test "tests/unit/**/*.test.ts"
npm run ci               # typecheck + unit tests + build: same web checks as CI
deno check --node-modules-dir=none supabase/functions/*/index.ts   # the edge-function half of CI
```

- There is no linter. Typecheck, unit tests, build and `deno check` are the whole gate (see `.github/workflows/ci.yml`, which runs on PRs to `main`).
- Unit tests run `.ts` files directly through Node's built-in type stripping (CI uses Node 24) and import sources with the extension (`../../src/scan.ts`). Run a single file with `node --test tests/unit/scan.test.ts`, or one test with `node --test --test-name-pattern="dedupe" tests/unit/scan.test.ts`.
- End-to-end: `npm run build && npm run preview`, then `NODE_PATH=$(npm root -g) node tests/e2e.mjs http://127.0.0.1:4173`. It needs a global Playwright install. It **signs up real accounts on the live Supabase project**, which is why it isn't in CI. Screenshots go to `tests/shots/` (gitignored).
- `.env.example` / `.env` aren't read by the app. The Supabase URL and publishable key are hard-coded in `src/supabase.ts` on purpose, because hosts like Lovable inject their own `VITE_SUPABASE_*` for a different database.

## Architecture

### There is no backend in this repo beyond edge functions
The browser talks straight to the Supabase project (`vjvacusyadeuctivcirn`, eu-west-1) with the publishable key, and row-level security is the security boundary. **Most of the agent's logic lives in Postgres functions named `rail_*` (`rail_tick`, `rail_respond`, `rail_ob`, `rail_plan_week`, `rail_find`, `rail_add_items`, `rail_bootstrap`, …), and they are not versioned here.** The base schema, those functions, the `pg_cron` job that runs `rail_tick()` every 10 s, and the `signup` edge function exist only in the live project. `supabase/migrations/` holds just three later additive changes. They are applied by hand in the Supabase SQL editor and written to be safe to re-run (`if not exists`, `create or replace`). If a change needs different database behaviour, say so rather than guessing at a function body you can't see.

### Frontend data flow (`src/store.tsx`)
- `RailProvider` is the single data layer. `reload()` fetches every table the user can see in one `Promise.all` and puts it in context. Screens read from `useRail()` and don't fetch their own data.
- It subscribes to realtime `postgres_changes` on all those tables and reloads (debounced 250 ms) on any change. It also calls `rail_tick` every 8 s while the app is open and polls every 15 s. New `notifications` rows become toasts and service-worker notifications.
- Writes go through `sb.rpc("rail_*")` followed by `reload()`. Approvals (borrow, sell, offer, buy, lend) are resolved via `respond(approvalId, decision)` → `rail_respond`.
- There is no router. `tab` (`chat | wardrobe | sell | friends`, kept in sessionStorage) and `openThread` in the store drive navigation. Overlays (`JobBar`, `ManualAddHost`, `Toasts`, `OpenThread`) render at the `App.tsx` root so iOS Safari can't cover them.
- Until `profile.bootstrapped` is true the whole app is `ChatHome` running onboarding. The steps are `STEPS` in `src/screens/Onboard.tsx`, progress is `profiles.onboard_step`, and chat lines are posted with `rail_ob`. Onboarding ends in `rail_bootstrap`.
- Chat messages can carry `actions` (`MessageAction` in `src/types.ts`): either an approval decision or `open: "add_manual"`. The app can't write messages directly (RLS), so client-side buttons are attached with `rail_message_action`.

### Module-level stores outside React
`src/jobs.ts` (background scans → `JobBar`) and `src/manualAdd.ts` (open the manual "Add to wardrobe" form from anywhere) are plain module state with a subscriber set and a `use…()` hook. Follow that pattern for UI that must be triggered from non-React code.

### Wardrobe scan pipeline (`src/jobs.ts`)
Video, pile or receipt → JPEG frames (video frames are filtered for blur and duplicates by `frameFilter.ts`) → saved to IndexedDB (`scanQueue.ts`) so the scan survives reloads and iOS killing the tab (`resumeScans` on app open) → `rail-ai` edge function → `readScan` → `dedupe` against existing items → `rail_add_items` → `rail_plan_week` → a Rail chat message. Invariants: **never save demo or made-up items** (`readScan` treats `demo: true` as an error), and once items are saved, never tell the person to scan again. Failed scans offer "Add manually".

`scan.ts`, `frameFilter.ts`, `manual.ts` and `sizes.ts` are deliberately free of DOM and Supabase so they can be unit tested. Keep new logic of that kind in pure modules and add tests under `tests/unit/`.

### Edge functions (`supabase/functions/`, Deno)
- `rail-ai` (vision: tag clothes from photos/frames/receipts; product shots), `rail-chat` (the chat agent with tools), `rail-tryon` (AI try-on image), `oauth-finish` (creates the profile for OAuth sign-ups and stores Google tokens), `google-sync` (Calendar + Gmail receipts). Shared Google code is in `_shared/google.ts`.
- AI provider order: Claude (`claude-sonnet-5-5` at medium effort) when `ANTHROPIC_API_KEY` is set as a Supabase secret, otherwise the Lovable AI bridge at `https://rail-wardrobe.lovable.app/api/public/rail-llm` (Gemini), which forwards the user's `Authorization` header. `rail-chat` first short-circuits "I need / want / borrow…" messages to the `rail_find` RPC. If `rail-chat` fails, the client falls back to the keyword replies in `rail_reply` (`src/screens/Messages.tsx`).
- Functions use a user-scoped client (anon key + caller's auth header, so RLS applies). The service-role client is used only where needed (e.g. `google_accounts`, which has RLS on and no policies so the browser can never read refresh tokens).
- Deploy with `supabase functions deploy <name>` (the Supabase CLI isn't installed by this repo). Merging doesn't deploy.

### Shared formats to keep in sync
- `profiles.sizes` is `{ top, bottom, shoe, all: { top: [...], ... } }`. The single first-size fields must be kept because the database functions still read them. The format is implemented in `src/sizes.ts` and duplicated in `mergeSizes` in `rail-chat/index.ts`.
- Item categories `top | bottom | jacket | shoes | dress | other` appear in `src/types.ts`, `rail-ai`, and `_shared/google.ts`.

### Waitlist page
`marketing/waitlist.tsx` is the source of truth for a page served by a separate Lovable project. It stays outside `src/` because it imports `@tanstack/react-router`, which this app doesn't install. Shipping it is a manual copy into Lovable (steps in `README.md`).

## Conventions
- Styling is plain CSS in `src/styles.css` with CSS variables and short utility-like class names (`btn g s`, `scroll`, `row`). There's no CSS framework.
- The code is written dense, with comments explaining *why*. Match the surrounding style.
- Branches are named after issue numbers (`16-add-manually`) and commit messages reference them (`(#16)`).
- Copy rules from `PRODUCT.md`: be honest about what's simulated (Vinted selling and buying, buyers, payment, the sample week and weather). Never invent user numbers, testimonials or savings. Never imply a Vinted partnership. Rail speaks in the first person, short and plain, and never uses he/she for friends. Currency is euro.
