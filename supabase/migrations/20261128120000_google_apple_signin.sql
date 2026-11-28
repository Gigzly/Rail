-- Sign in with Google / Apple, plus Google Calendar and Gmail receipt sync.
-- Apply in Supabase → SQL editor (safe to re-run).

-- Which Google features this person granted (Google lets people untick scopes on the consent screen).
alter table public.profiles add column if not exists calendar_google boolean not null default false;
alter table public.profiles add column if not exists gmail_connected boolean not null default false;

-- Google refresh tokens. Server-only: RLS is on and there are no policies, so the browser can never read them.
create table if not exists public.google_accounts (
  user_id       uuid primary key references auth.users (id) on delete cascade,
  refresh_token text not null,
  google_email  text,
  scopes        text not null default '',
  connected_at  timestamptz not null default now(),
  last_sync     timestamptz
);
alter table public.google_accounts enable row level security;
revoke all on public.google_accounts from anon, authenticated;

-- Calendar events pulled from Google keep their Google id, so re-syncing updates instead of duplicating.
alter table public.events add column if not exists google_event_id text;
create unique index if not exists events_owner_google_event_id on public.events (owner, google_event_id);

-- Gmail messages already scanned for receipts (so each email is read by the AI once).
create table if not exists public.gmail_receipts (
  user_id    uuid not null references auth.users (id) on delete cascade,
  message_id text not null,
  subject    text,
  items      int  not null default 0,
  scanned_at timestamptz not null default now(),
  primary key (user_id, message_id)
);
alter table public.gmail_receipts enable row level security;
revoke all on public.gmail_receipts from anon, authenticated;
