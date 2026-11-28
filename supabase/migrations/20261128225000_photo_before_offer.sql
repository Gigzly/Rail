-- 1) A Vinted offer must show its photo straight away. When the listing has no photo yet and the caller asks for it
--    (p_spec.defer_photo), rail_find holds the message in pending_posts instead of posting it; rail-chat makes the photo
--    (the person sees Rail typing), then posts the message with the photo already in it.
-- 2) Sold or listed clothes leave future outfits automatically (a sold pair of trainers was still in Monday's plan).
create table if not exists public.pending_posts (
  id uuid primary key default gen_random_uuid(),
  owner uuid not null references public.profiles(id) on delete cascade,
  body text not null,
  actions jsonb,
  market_item_id uuid,
  created_at timestamptz not null default now()
);
alter table public.pending_posts enable row level security; -- no policies: only security-definer functions and the service role

do $$
declare src text := pg_get_functiondef('public.rail_find(text,jsonb)'::regprocedure);
  a text := E'    perform rail_say(uid, coalesce(''[img]'' || mk.image_url || '' '', '''') || msg,\n      jsonb_build_array(jsonb_build_object(''label'',''Buy it ('' || rail_eur(mk.price) || '')'',''approval_id'',a,''decision'',''approve''), jsonb_build_object(''label'',''No thanks'',''approval_id'',a,''decision'',''decline'')));';
begin
  if position(a in src) = 0 then raise exception 'rail_find: offer anchor not found'; end if;
  src := replace(src, a,
E'    if mk.image_url is null and coalesce((p_spec->>''defer_photo'')::boolean, false) then
      insert into pending_posts(owner, body, actions, market_item_id) values (uid, msg,
        jsonb_build_array(jsonb_build_object(''label'',''Buy it ('' || rail_eur(mk.price) || '')'',''approval_id'',a,''decision'',''approve''), jsonb_build_object(''label'',''No thanks'',''approval_id'',a,''decision'',''decline'')),
        mk.id);
    else
' || a || E'\n    end if;');
  execute src;
end $$;

-- Post a held offer (called by rail-chat once the photo is ready, or without one if it failed).
create or replace function public.rail_post_pending(p_id uuid, p_image text default null)
returns void language plpgsql security definer set search_path to 'public' as $$
declare p record;
begin
  delete from pending_posts where id = p_id and owner = auth.uid() returning * into p;
  if p.id is null then return; end if;
  perform rail_say(p.owner, coalesce('[img]' || p_image || ' ', '') || p.body, p.actions);
end $$;
grant execute on function public.rail_post_pending(uuid, text) to authenticated;

create or replace function public.rail_drop_sold_from_outfits()
returns trigger language plpgsql security definer set search_path to 'public' as $$
begin
  if new.status in ('sold', 'listed') and old.status is distinct from new.status then
    update events e set outfit = (select coalesce(jsonb_object_agg(s.k, s.v), '{}'::jsonb) from jsonb_each_text(e.outfit) s(k, v) where s.v <> new.id::text)
     where e.owner = new.owner and e.starts_at > now() and e.outfit is not null
       and exists (select 1 from jsonb_each_text(e.outfit) s(k, v) where s.v = new.id::text);
  end if;
  return new;
end $$;
drop trigger if exists drop_sold_from_outfits on public.items;
create trigger drop_sold_from_outfits after update of status on public.items
  for each row execute function public.rail_drop_sold_from_outfits();

-- Wording: bought clothes may still be on the way.
do $$ declare src text := pg_get_functiondef('public.rail_offer_replan()'::regprocedure); a text := ''' in your wardrobe now. Want me to work ''';
begin if position(a in src) > 0 then execute replace(src, a, ''' yours now. Want me to work '''); end if; end $$;
