-- Pre-launch lock: only allowlisted emails can create an account or get into the app.
-- Apply in Supabase → SQL editor (safe to re-run). Already applied to rail-hackathon.
-- To let someone in: insert into public.access_allowlist(email) values ('name@example.com');
-- To open Rail to everyone: drop trigger block_prelaunch_signup on auth.users; and make rail_has_access() return true.
create table if not exists public.access_allowlist (email text primary key);
alter table public.access_allowlist enable row level security;

create or replace function public.rail_has_access() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from access_allowlist a where a.email = lower(coalesce(auth.jwt()->>'email', '')));
$$;
grant execute on function public.rail_has_access() to authenticated, anon;

create or replace function public.block_prelaunch_signup() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.email is not null and not exists (select 1 from public.access_allowlist where email = lower(new.email)) then
    raise exception 'Rail is not open yet. Join the waitlist at rail-wardrobe.lovable.app/waitlist';
  end if;
  return new;
end $$;
drop trigger if exists block_prelaunch_signup on auth.users;
create trigger block_prelaunch_signup before insert on auth.users for each row execute function public.block_prelaunch_signup();
