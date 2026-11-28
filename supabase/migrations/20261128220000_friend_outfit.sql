-- "What's Fionn wearing tomorrow? I don't want to clash." Friends only. Returns the friend's planned outfit(s) for
-- that day next to the person's own, with colours, so Rail can spot a clash and suggest a swap.
-- The friend's event titles stay private: only the time of day is shared.
create or replace function public.rail_friend_outfit(p_friend text, p_date date)
returns jsonb language plpgsql stable security definer set search_path to 'public' as $$
declare uid uuid := auth.uid(); f record; theirs jsonb; mine jsonb;
begin
  if uid is null then raise exception 'not signed in'; end if;
  select p.id, p.name into f from friendships fs join profiles p on p.id = fs.friend_id
   where fs.user_id = uid and lower(p.name) like lower(trim(p_friend)) || '%'
   order by length(p.name) limit 1;
  if f.id is null then
    return jsonb_build_object('error', 'No friend called ' || p_friend || ' on Rail. Friends: ' ||
      coalesce((select string_agg(p.name, ', ') from friendships fs join profiles p on p.id = fs.friend_id where fs.user_id = uid), 'none'));
  end if;
  with ev as (
    select e.owner, to_char(e.starts_at at time zone 'Europe/Dublin', 'HH24:MI') at_time, e.title, e.outfit
      from events e
     where e.owner in (uid, f.id) and e.status <> 'errand' and e.outfit is not null and e.outfit <> '{}'::jsonb
       and (e.starts_at at time zone 'Europe/Dublin')::date = p_date
  ), worn as (
    select ev.owner, ev.at_time, ev.title, s.slot, i.name, coalesce(i.color_name, '') colour
      from ev cross join lateral jsonb_each_text(ev.outfit) s(slot, item_id)
      join items i on i.id = s.item_id::uuid
  )
  select
    (select jsonb_agg(jsonb_build_object('time', at_time, 'outfit', o) order by at_time) from (
       select at_time, jsonb_agg(jsonb_build_object('slot', slot, 'item', name, 'colour', colour)) o from worn where owner = f.id group by at_time) t),
    (select jsonb_agg(jsonb_build_object('time', at_time, 'plan', title, 'outfit', o) order by at_time) from (
       select at_time, title, jsonb_agg(jsonb_build_object('slot', slot, 'item', name, 'colour', colour)) o from worn where owner = uid group by at_time, title) t)
  into theirs, mine;
  return jsonb_build_object('friend', f.name, 'date', p_date, 'friend_outfits', coalesce(theirs, '[]'::jsonb), 'my_outfits', coalesce(mine, '[]'::jsonb),
    'note', case when theirs is null then f.name || ' has no outfit planned that day.' end);
end $$;
grant execute on function public.rail_friend_outfit(text, date) to authenticated;
