-- Match borrows and buys against every size a person wears (profiles.sizes.all), not just the first one.
-- Apply in Supabase → SQL editor (safe to re-run). Old profiles without `all` still work (they read as a one-size list).
-- Before this ran, every rail_ function definition was copied into public._rail_fn_backup (label 'before_multi_size').
-- Undo (rail_sizes / rail_size_norm / rail_size_fits can stay, nothing else uses them):
--   do $u$ declare r record; begin
--     for r in select definition from public._rail_fn_backup where label = 'before_multi_size'
--              and proname in ('rail_find', 'rail_source_listing') loop execute r.definition; end loop; end $u$;

-- Every size for one type: all.<key> if present, else the single value, else empty. Mirrors sizeList() in src/sizes.ts.
create or replace function public.rail_sizes(p_sizes jsonb, p_key text)
returns text[] language sql immutable as $$
  select coalesce(
    (select array_agg(v) from jsonb_array_elements_text(p_sizes->'all'->p_key) v),
    case when p_sizes ? p_key and p_sizes->>p_key is not null then array[p_sizes->>p_key] end,
    '{}'::text[]);
$$;

-- "W30" = "30", "EU 42" = "42", "m" = "M".
create or replace function public.rail_size_norm(p text)
returns text language sql immutable as $$
  select nullif(regexp_replace(upper(trim(coalesce(p, ''))), '^(W|EU)\s*', ''), '');
$$;

-- Does an item of this category and size fit the person? Unknown item size, a category without a size type
-- (dress, other) or a person with no saved sizes for that type all count as a fit.
create or replace function public.rail_size_fits(p_sizes jsonb, p_cat text, p_size text)
returns boolean language sql immutable as $$
  select public.rail_size_norm(p_size) is null
      or t.k is null
      or cardinality(public.rail_sizes(coalesce(p_sizes, '{}'), t.k)) = 0
      or exists (select 1 from unnest(public.rail_sizes(coalesce(p_sizes, '{}'), t.k)) x
                 where public.rail_size_norm(x) = public.rail_size_norm(p_size))
  from (select case p_cat when 'shoes' then 'shoe' when 'bottom' then 'bottom'
                          when 'top' then 'top' when 'jacket' then 'top' end as k) t;
$$;

-- rail_find: friends' items and Vinted listings must fit one of the person's sizes.
CREATE OR REPLACE FUNCTION public.rail_find(p_body text)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare uid uuid := auth.uid(); lb text := lower(p_body); cat text; col text; wp boolean;
  own record; fi record; mk record; a uuid; msg text; named record; v_sizes jsonb;
begin
  if uid is null then raise exception 'not signed in'; end if;
  select coalesce(sizes, '{}'::jsonb) into v_sizes from profiles where id = uid;
  cat := case
    when lb ~ '\m(jackets?|coats?|parkas?|raincoats?|puffers?|blazers?)\M' then 'jacket'
    when lb ~ '\m(shoes?|boots?|trainers?|sneakers?|heels?|loafers?)\M' then 'shoes'
    when lb ~ '\mdress(es)?\M' then 'dress'
    when lb ~ '\m(jeans|trousers|pants|skirts?|shorts|chinos)\M' then 'bottom'
    when lb ~ '\m(tops?|shirts?|t-?shirts?|tees?|jumpers?|hoodies?|knits?|sweaters?|blouses?|overshirts?)\M' then 'top'
    else null end;
  if cat is null then return 'unknown_item'; end if;
  col := substring(lb from '\m(black|white|navy|blue|green|red|grey|gray|brown|beige|cream|khaki|pink|yellow|sage)\M');
  if col = 'gray' then col := 'grey'; end if;
  wp := lb ~ '\m(rain|waterproof|raincoat)';

  select * into own from items where owner = uid and status in ('owned','arriving') and category = cat
    and (not wp or waterproof) and (col is null or lower(coalesce(color_name,'') || ' ' || name) like '%' || col || '%')
    order by wear_count desc limit 1;
  if own.id is not null then
    msg := 'You already have your ' || lower(own.name) || '. No need to borrow or buy anything.';
    perform rail_say(uid, msg); return msg;
  end if;
  select p.id, p.name into named from friendships f join profiles p on p.id = f.friend_id
    where f.user_id = uid and lb ~ ('\m' || lower(p.name) || '(''s)?\M') limit 1;
  if named.id is not null then
    select i.*, p.name as owner_name into fi from items i join profiles p on p.id = i.owner
      where i.owner = named.id and i.category = cat and i.shareable and i.status = 'owned' and (not wp or i.waterproof)
        and (col is null or lower(coalesce(i.color_name,'') || ' ' || i.name) like '%' || col || '%')
        and rail_size_fits(v_sizes, cat, i.size)
      order by i.last_worn asc nulls first limit 1;
    if fi.id is null then
      msg := named.name || ' doesn''t have one in your size free to borrow right now.';
      perform rail_say(uid, msg);
    end if;
  end if;
  if named.id is null then
  select i.*, p.name as owner_name into fi from items i join friendships f on f.friend_id = i.owner and f.user_id = uid join profiles p on p.id = i.owner
    where i.category = cat and i.shareable and i.status = 'owned' and (not wp or i.waterproof)
      and (col is null or lower(coalesce(i.color_name,'') || ' ' || i.name) like '%' || col || '%')
      and rail_size_fits(v_sizes, cat, i.size)
    order by i.last_worn asc nulls first limit 1;
  end if;
  select * into mk from market_items where category = cat and (not wp or waterproof)
    and (col is null or lower(coalesce(color_name,'') || ' ' || name) like '%' || col || '%')
    and rail_size_fits(v_sizes, cat, size) order by price limit 1;
  if mk.id is null then
    mk := rail_source_listing(uid, p_body, cat, col, wp);
  end if;

  if fi.id is not null then
    insert into approvals(owner,kind,title,body,payload) values (uid,'borrow','Borrow ' || fi.owner_name || '''s ' || lower(fi.name) || '?', 'Free · or buy second-hand',
      jsonb_build_object('item_id',fi.id,'lender_id',fi.owner,'lender_name',fi.owner_name,'item_name',fi.name,'item_color',fi.color,'alt_market_id',mk.id,'alt_price',mk.price)) returning id into a;
    msg := 'You can borrow ' || fi.owner_name || '''s ' || lower(fi.name) || ' for free.' ||
        case when mk.id is not null then ' Or I can get a ' || lower(mk.name) || ' second-hand for ' || rail_eur(mk.price) || '.' else '' end;
    perform rail_say(uid, coalesce('[img]' || fi.image_url || ' ', '') || msg,
      case when mk.id is not null then
        jsonb_build_array(jsonb_build_object('label','Ask ' || fi.owner_name,'approval_id',a,'decision','approve'),
                          jsonb_build_object('label','Buy (' || rail_eur(mk.price) || ')','approval_id',a,'decision','buy'))
      else jsonb_build_array(jsonb_build_object('label','Ask ' || fi.owner_name,'approval_id',a,'decision','approve'),
                             jsonb_build_object('label','No thanks','approval_id',a,'decision','decline')) end);
  elsif mk.id is not null then
    insert into approvals(owner,kind,title,body,payload) values (uid,'buy','Buy ' || lower(mk.name) || '?', rail_eur(mk.price) || ' second-hand',
      jsonb_build_object('market_item_id',mk.id,'price',mk.price,'name',mk.name)) returning id into a;
    msg := 'Nobody you know has one, so I found this on Vinted: ' || lower(mk.name) || coalesce(', size ' || mk.size, '') || ', ' || lower(mk.condition) || ', ' || rail_eur(mk.price) || ' with delivery. Want it?';
    perform rail_say(uid, coalesce('[img]' || mk.image_url || ' ', '') || msg,
      jsonb_build_array(jsonb_build_object('label','Buy it (' || rail_eur(mk.price) || ')','approval_id',a,'decision','approve'), jsonb_build_object('label','No thanks','approval_id',a,'decision','decline')));
  else
    msg := 'I couldn''t find that anywhere yet. I''ll keep looking and tell you when one turns up.';
    perform rail_say(uid, msg);
  end if;
  return msg;
end $function$;

-- rail_source_listing: the simulated Vinted listing uses the person's first size for that type (via rail_sizes).
CREATE OR REPLACE FUNCTION public.rail_source_listing(uid uuid, p_body text, p_cat text, p_col text, p_wp boolean)
 RETURNS market_items
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare lb text := lower(p_body); noun text; sz text; s jsonb; mk market_items; hex text; style text;
begin
  noun := substring(lb from '\m(raincoats?|coats?|jackets?|parkas?|puffers?|blazers?|boots?|trainers?|sneakers?|heels?|loafers?|shoes?|dress(es)?|jeans|trousers|pants|skirts?|shorts|chinos|t-?shirts?|shirts?|tees?|tops?|jumpers?|hoodies?|knits?|sweaters?|blouses?|overshirts?)\M');
  noun := coalesce(noun, case p_cat when 'jacket' then 'jacket' when 'shoes' then 'shoes' when 'dress' then 'dress' when 'bottom' then 'trousers' else 'top' end);
  noun := regexp_replace(noun, '^(coat|jacket|parka|puffer|blazer|raincoat|boot|trainer|sneaker|heel|loafer|skirt|shirt|tee|top|jumper|hoodie|knit|sweater|blouse|overshirt)s$', '\1');
  style := case noun when 'coat' then 'wool ' when 'jacket' then case when p_wp then 'rain ' else '' end when 'trainer' then 'leather ' when 'boot' then 'chelsea ' else '' end;
  if noun in ('boot','trainer','sneaker','heel','loafer') then noun := noun || 's'; end if;
  select coalesce(sizes, '{}'::jsonb) into s from profiles where id = uid;
  sz := case p_cat when 'shoes' then 'EU ' || (rail_sizes(s, 'shoe'))[1]
                   when 'bottom' then (rail_sizes(s, 'bottom'))[1]
                   when 'dress' then null when 'other' then null
                   else (rail_sizes(s, 'top'))[1] end;
  hex := case coalesce(p_col,'') when 'black' then '#1d1d1f' when 'white' then '#f4f3ef' when 'navy' then '#22324f' when 'blue' then '#2c4a74' when 'grey' then '#7a7a7c'
    when 'green' then '#3f5a3a' when 'khaki' then '#6f7146' when 'brown' then '#6b4a32' when 'beige' then '#d8c8a8' when 'cream' then '#efe4cf' when 'red' then '#9b2d30'
    when 'pink' then '#e8a0b0' when 'yellow' then '#e8c547' when 'sage' then '#9caf88' else '#55555a' end;
  insert into market_items(name, category, color, color_name, size, price, waterproof, condition, image_url)
  values (initcap(trim(coalesce(p_col || ' ', '') || style || noun)), p_cat, hex, initcap(p_col), sz,
          round(rail_price_for(p_cat) * (0.8 + random() * 0.5)), p_wp, (array['Great condition','Like new','Very good condition'])[1 + floor(random()*3)::int],
          -- reuse the closest existing photo (same type and colour, else same type): no paid image generation
          coalesce((select image_url from market_items where image_url is not null and category = p_cat and lower(coalesce(color_name,'')) = lower(coalesce(p_col,'-')) limit 1),
                   (select image_url from items where image_url is not null and category = p_cat and lower(coalesce(color_name,'')) = lower(coalesce(p_col,'-')) and source <> 'item' limit 1),
                   (select image_url from market_items where image_url is not null and category = p_cat order by random() limit 1)))
  returning * into mk;
  return mk;
end $function$;
