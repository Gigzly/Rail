-- 1) Ask before re-planning: clothes added after setup stay out of outfits (plan_ready = false) until the person taps
--    "Update my outfits" on Rail's message (approval kind 'replan'), or asks Rail to plan their week.
-- 2) Judgment: the planner never changes an outfit for something that has started or starts within 90 minutes.
-- 3) Clean item photos: a scan photo the AI marks as poor (photo_ok = false) is kept in photo_source, and rail-ai
--    (mode 'tidy') turns it into a clean product shot of just that item.

alter table public.items add column if not exists plan_ready boolean not null default true;
alter table public.items add column if not exists photo_source text;

alter table public.approvals drop constraint if exists approvals_kind_check;
alter table public.approvals add constraint approvals_kind_check
  check (kind = any (array['borrow','sell_batch','offer','buy','lend','replan']));

create or replace function public.rail_add_items(p_items jsonb)
 returns integer language plpgsql security definer set search_path to 'public'
as $function$
declare uid uuid := auth.uid(); e jsonb; n int := 0; rarely boolean; ready boolean; poor boolean;
begin
  if uid is null then raise exception 'not signed in'; end if;
  -- During setup everything goes straight into the plan; afterwards Rail asks first (rail_offer_replan).
  select not coalesce(bootstrapped, false) into ready from profiles where id = uid;
  for e in select * from jsonb_array_elements(p_items) loop
    rarely := coalesce((e->>'rarely')::boolean, false);
    poor := (e->>'photo_ok') = 'false' and e->>'image_url' is not null;
    insert into items(owner,name,category,color,color_name,size,brand,waterproof,wear_count,last_worn,source,image_url,photo_source,plan_ready)
    values (uid, coalesce(e->>'name','Item'),
      case when e->>'category' in ('top','bottom','jacket','shoes','dress','other') then e->>'category' else 'other' end,
      coalesce(e->>'color','#888888'), e->>'color_name', e->>'size', e->>'brand',
      coalesce((e->>'waterproof')::boolean,false),
      case when rarely then 0 else coalesce((e->>'wear_count')::int, 3 + floor(random()*12)::int) end,
      case when rarely then current_date - 150 else coalesce((e->>'last_worn')::date, current_date - floor(random()*25)::int) end,
      coalesce(e->>'source','manual'),
      case when poor then null else e->>'image_url' end,
      case when poor then e->>'image_url' end,
      coalesce(ready, true));
    n := n + 1;
  end loop;
  return n;
end $function$;

-- Rail's question after new clothes arrive. One open question at a time, covering everything not yet in the plan.
create or replace function public.rail_offer_replan()
 returns void language plpgsql security definer set search_path to 'public'
as $function$
declare uid uuid := auth.uid(); ids jsonb; names text; cnt int; a uuid; frozen boolean; msg text;
begin
  if uid is null then raise exception 'not signed in'; end if;
  select jsonb_agg(id), regexp_replace(string_agg(lower(name), ', ' order by created_at), ', ([^,]*)$', ' and \1'), count(*) into ids, names, cnt
    from items where owner = uid and not plan_ready and status = 'owned';
  if coalesce(cnt, 0) = 0 then return; end if;
  update approvals set status = 'expired', resolved_at = now() where owner = uid and kind = 'replan' and status = 'pending';
  if not exists (select 1 from events where owner = uid and status <> 'errand' and starts_at >= now() + interval '90 minutes' and starts_at < now() + interval '8 days') then
    return; -- nothing left to plan this week; they join the plan next time it's made
  end if;
  frozen := exists (select 1 from events where owner = uid and status <> 'errand' and starts_at >= date_trunc('day', now()) and starts_at < now() + interval '90 minutes');
  insert into approvals(owner, kind, title, body, payload)
    values (uid, 'replan', 'Use your new clothes?', cnt || ' new item' || case when cnt = 1 then '' else 's' end, jsonb_build_object('item_ids', ids))
    returning id into a;
  msg := 'Your ' || names || case when cnt = 1 then ' is' else ' are' end || ' in your wardrobe now. Want me to work '
      || case when cnt = 1 then 'it' else 'them' end || ' into your outfits for the week?'
      || case when frozen then ' I''ll leave today''s outfit as it is.' else '' end;
  perform rail_say(uid, msg, jsonb_build_array(
    jsonb_build_object('label', 'Update my outfits', 'approval_id', a, 'decision', 'approve'),
    jsonb_build_object('label', 'Not now', 'approval_id', a, 'decision', 'decline')));
end $function$;
grant execute on function public.rail_offer_replan() to authenticated;

-- Asking Rail to plan the week is a yes to using everything.
create or replace function public.rail_plan_week()
 returns integer language plpgsql security definer set search_path to 'public'
as $function$
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  update items set plan_ready = true where owner = auth.uid() and not plan_ready;
  update approvals set status = 'expired', resolved_at = now() where owner = auth.uid() and kind = 'replan' and status = 'pending';
  return rail_plan_for(auth.uid());
end $function$;

-- Planner: only plan_ready items, and leave anything started or starting within 90 minutes alone.
do $$
declare src text := pg_get_functiondef('public.rail_plan_for(uuid)'::regprocedure); n int;
begin
  n := (length(src) - length(replace(src, 'from items where owner = uid and status', ''))) / length('from items where owner = uid and status');
  if n <> 7 then raise exception 'rail_plan_for: expected 7 item queries, found %', n; end if;
  if position('if ev.outfit_locked and ev.outfit ? ''top'' then' in src) = 0 then raise exception 'rail_plan_for: lock check not found'; end if;
  src := replace(src, 'from items where owner = uid and status', 'from items where owner = uid and plan_ready and status');
  src := replace(src, 'if ev.outfit_locked and ev.outfit ? ''top'' then',
                      'if (ev.outfit_locked or ev.starts_at < now() + interval ''90 minutes'') and ev.outfit ? ''top'' then');
  execute src;
end $$;

-- rail_respond: handle the 'replan' answer (everything else unchanged).
do $$
declare src text := pg_get_functiondef('public.rail_respond(uuid,text)'::regprocedure);
  anchor text := '  elsif a.kind = ''lend'' then';
begin
  if position(anchor in src) = 0 then raise exception 'rail_respond: anchor not found'; end if;
  src := replace(src, anchor,
'  elsif a.kind = ''replan'' then
    if p_decision = ''approve'' then
      update items set plan_ready = true where owner = uid and id in (select (jsonb_array_elements_text(a.payload->''item_ids''))::uuid);
      perform rail_say(uid, ''Done. Your outfits for the week now use your new clothes. Swipe through the days on Home to see them.'');
    else
      perform rail_say(uid, ''No problem, I''''ll keep your outfits as they are. Say "plan my week" whenever you want the new clothes in.'');
    end if;
' || anchor);
  execute src;
end $$;
