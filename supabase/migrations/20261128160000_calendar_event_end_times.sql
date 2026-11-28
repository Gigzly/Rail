-- Google Calendar events keep their end time (Rail already stores the start).
-- Apply in Supabase → SQL editor (safe to re-run). Until it's applied, google-sync still works and just skips end times.
alter table public.events add column if not exists ends_at timestamptz;
