# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

Mobile-first web app, installable to the home screen (PWA: `public/manifest.webmanifest`, `public/sw.js`). On wide screens it renders as a phone-sized column.

## Users

Young adults (roughly 18 to 30) on a tight budget. University students are the first group Rail is built to win: a busy, irregular week of lectures, society nights, interviews and trips home, little money for clothes, and friends or flatmates nearby whose wardrobes could fill a gap. Broader young adults are the market after that.

Their job: "Get me dressed for whatever is on this week without spending money or thinking about it."

## Product Purpose

Rail is a consumer AI wardrobe agent built around Vinted. It plans outfits around the person's week, borrows from friends, sells clothes they don't wear and buys what's missing. The one job, in the team's words: "Get me dressed for anything, for €0."

Success means the person shows up dressed for each event having spent little or nothing, with the only effort being a tap to approve.

## Positioning

**Rail acts, you approve.** It is an agent, not a planner, a closet catalogue or a marketplace. Rail does the work itself (plans the week, asks friends to lend, lists items, replies to buyers, counters low offers, buys) and stops only at the key step (borrow, sell, buy) for a yes. That is the claim neighbouring wardrobe and resale apps can't make honestly.

Borrow-first, calendar planning and selling unworn clothes are how it delivers on that. They are not the headline on their own.

## Operating Context

- Rail talks to the person in a chat (the Home screen) that works like WhatsApp: Rail texts first, and approvals are tap-to-answer buttons.
- Onboarding happens inside that chat: photo or avatar, sizes (more than one per type allowed), wardrobe (camera, video, receipt, or tapping basics), calendar, Vinted, monthly budget, card (can be skipped with "Later"), how hands-off Rail should be, and notifications. The in-app copy says setup takes about two minutes.
- Tabs: Home (the Rail chat, with the week and the day's outfit on top) · My wardrobe · Buy & Sell · Friends.
- Sign-in: email, Google or Apple. Google also gives read-only access to Google Calendar (real events instead of the sample week) and Gmail (clothes from order-confirmation emails).
- A background loop on the server keeps things moving while the app is closed: friends reply, buyers make offers, Rail counters, parcels arrive. Updates arrive as toasts, phone notifications and badges.

## Capabilities and Constraints

- **Stage: hackathon demo.** Built for TES Startup Weekend 2026 (Team 8). Judges are an audience alongside students.
- **Real:** sign-up, wardrobe, outfit planning, avatar, borrowing between real users, messaging, notifications, calendar invites for pickups, AI clothing recognition, Google Calendar import, and Gmail import (only when the Claude API key is set).
- **Simulated:** Vinted listing, selling and buying (Vinted has no public API), buyers and their offers, the sample calendar week and weather, payment. Demo friends (Aoife, Fionn, Mustafa, Sarah, Rory) are bots that always say yes.
- Spending: the person sets a monthly limit, which can be €0 ("always ask"). Nothing is charged without their OK, and the card step is optional.
- Currency is euro.
- Terminology: "approve", "borrow", "sell", "buy", "your week". Rail calls itself "your wardrobe agent".
- **Undecided:** pricing or business model, launch markets, and whether any Vinted partnership will exist. Don't state or imply any of these.

## Brand Commitments

- Name: **Rail** (a clothes rail), with a hanger logo mark (`src/components/Icons.tsx`, `public/icon.svg`).
- Voice: Rail speaks in the first person, short and plain, and confirms in a few words ("Done.", "No problem."). It always makes clear the person stays in control ("You approve every sale", "Nothing gets charged without your OK").
- Tagline lines already in use: "You just approve." and "Get me dressed for anything, for €0."

## Evidence on Hand

- A working demo app and an end-to-end test of the full onboarding (`tests/e2e.mjs`).
- No real user numbers, testimonials, reviews, press, partner logos or savings figures exist. Don't invent any. Example chats on marketing surfaces must read as examples, not as quotes from real users.
- No affiliation with Vinted. Don't use Vinted branding in a way that implies a partnership.

## Product Principles

1. **The person approves, Rail does the work.** Every surface should make the next yes obvious and everything before it effortless.
2. **€0 first.** Borrow, then rework what's owned, then sell, and only then buy. Spending is the last resort, and it is always capped and asked for.
3. **Plan around real life.** Outfits answer to an actual week (lectures, nights out, interviews, weather), not to a style quiz.
4. **Honest about what's simulated.** In the demo, simulated parts may look real, but no copy should promise outcomes, numbers or partnerships that don't exist yet.
