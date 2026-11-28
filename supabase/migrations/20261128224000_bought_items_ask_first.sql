-- Bought clothes followed the old rule and went straight into the week's outfits (a bought black polo replaced the
-- outfit the person had chosen). Now: bought for a specific plan -> used there (that's what they approved);
-- otherwise it waits (plan_ready = false) and Rail asks "Want me to work it into your outfits?" like any new clothes.
do $$
declare src text := pg_get_functiondef('public.rail_buy(uuid,uuid,uuid)'::regprocedure);
  a1 text := 'insert into items(owner,name,category,color,color_name,size,waterproof,wear_count,last_worn,status,source,image_url)';
  a2 text := 'values (uid, mk.name, mk.category, mk.color, mk.color_name, mk.size, mk.waterproof, 0, null, ''arriving'', ''bought'', mk.image_url) returning id into it;';
  a3 text := '  perform rail_notify(uid, ''Bought ✓ '' || mk.name';
begin
  if position(a1 in src) = 0 or position(a2 in src) = 0 or position(a3 in src) = 0 then raise exception 'rail_buy anchors not found'; end if;
  src := replace(src, a1, 'insert into items(owner,name,category,color,color_name,size,waterproof,wear_count,last_worn,status,source,image_url,plan_ready,photo_tried)');
  src := replace(src, a2, 'values (uid, mk.name, mk.category, mk.color, mk.color_name, mk.size, mk.waterproof, 0, null, ''arriving'', ''bought'', mk.image_url, p_event is not null, mk.image_url is not null) returning id into it;');
  src := replace(src, a3, '  if p_event is null and auth.uid() = uid then perform rail_offer_replan(); end if;
' || a3);
  execute src;
end $$;

-- rail_offer_replan also covers clothes still on their way.
do $$
declare src text := pg_get_functiondef('public.rail_offer_replan()'::regprocedure);
  a text := 'from items where owner = uid and not plan_ready and status = ''owned'';';
begin
  if position(a in src) = 0 then raise exception 'rail_offer_replan anchor not found'; end if;
  execute replace(src, a, 'from items where owner = uid and not plan_ready and status in (''owned'', ''arriving'');');
end $$;
