-- Launch: anyone can sign up and use Rail. To close it again: recreate the block_prelaunch_signup trigger on
-- auth.users and restore the access_allowlist check in rail_has_access.
drop trigger if exists block_prelaunch_signup on auth.users;
create or replace function public.rail_has_access()
returns boolean language sql stable security definer set search_path to 'public' as $$ select auth.uid() is not null; $$;
