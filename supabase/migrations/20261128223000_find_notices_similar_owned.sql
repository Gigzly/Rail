-- "I need a white Zara long-sleeve polo" when they own an off-white long-sleeved polo: the exact-match wardrobe check
-- misses it (brand, wording), so the reply said "Nobody you know has one". Now, before sourcing, rail_find looks for
-- something close they already own (same garment type and colour family, off-white/cream counting as white) and leads
-- with it: "You already have your off-white long-sleeved polo shirt, which is close. If you still want another, ..."
create or replace function public.rail_colour_family(p text)
returns text language sql immutable as $$
  select case rail_colour_key(p) when 'cream' then 'white' when 'beige' then 'beige' else rail_colour_key(p) end;
$$;

do $$
declare src text := pg_get_functiondef('public.rail_find(text,jsonb)'::regprocedure);
  a1 text := 'named record; v_sizes jsonb;';
  a2 text := '  select p.id, p.name into named from friendships';
  a3 text := 'msg := ''Nobody you know has one, so I found this on Vinted: ''';
  a4 text := 'msg := ''You can borrow ''';
begin
  if position(a1 in src) = 0 or position(a2 in src) = 0 or position(a3 in src) = 0 or position(a4 in src) = 0 then
    raise exception 'rail_find anchors not found';
  end if;
  src := replace(src, a1, 'named record; v_sizes jsonb; sim record;');
  src := replace(src, a2,
'  -- Something close they already own (same garment and colour family), even if the brand or wording differs.
  select * into sim from items where owner = uid and status in (''owned'',''arriving'') and category = cat
    and col is not null and rail_colour_family(coalesce(nullif(color_name, ''''), name)) = rail_colour_family(col)
    and rail_garment_key(name) is not distinct from rail_garment_key(coalesce(nullif(p_spec->>''name'', ''''), p_body))
    order by wear_count desc limit 1;
' || a2);
  src := replace(src, a3, 'msg := case when sim.id is not null then ''You already have your '' || lower(sim.name) || '', which is close. If you still want another, I found this on Vinted: '' else ''Nobody you know has one, so I found this on Vinted: '' end || ''''');
  src := replace(src, a4, 'msg := case when sim.id is not null then ''You already have your '' || lower(sim.name) || '', which is close. If you still want another, you can borrow '' else ''You can borrow '' end');
  execute src;
end $$;
