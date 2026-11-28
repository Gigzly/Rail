-- 1) Profile picture, separate from the full-body outfit photo (photo_url, used for AI try-on).
-- 2) Specific searches: "black sambas" must find Sambas, not any black shoes. rail-chat asks the AI for a spec
--    {category, color, style, name, waterproof}; style is the specific model/brand/style that must match.
-- Apply in Supabase → SQL editor (safe to re-run).

alter table public.profiles add column if not exists avatar_url text;

-- Does an item's name/brand contain the requested style ("sambas" matches "Adidas Samba OG")? No style = any.
create or replace function public.rail_style_match(p_name text, p_brand text, p_style text)
returns boolean language sql immutable as $$
  select p_style is null or trim(p_style) = ''
      or lower(coalesce(p_name, '') || ' ' || coalesce(p_brand, '')) like '%' || regexp_replace(lower(trim(p_style)), 's$', '') || '%';
$$;

drop function if exists public.rail_source_listing(uuid, text, text, text, boolean);
create or replace function public.rail_source_listing(uid uuid, p_body text, p_cat text, p_col text, p_wp boolean, p_spec jsonb default null)
 returns market_items
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare lb text := lower(p_body); noun text; sz text; s jsonb; mk market_items; hex text; style text; nm text;
  sty text := nullif(trim(p_spec->>'style'), '');
begin
  noun := substring(lb from '\m(raincoats?|coats?|jackets?|parkas?|puffers?|blazers?|boots?|trainers?|sneakers?|heels?|loafers?|shoes?|dress(es)?|jeans|trousers|pants|skirts?|shorts|chinos|t-?shirts?|shirts?|tees?|tops?|jumpers?|hoodies?|knits?|sweaters?|blouses?|overshirts?)\M');
  noun := coalesce(noun, case p_cat when 'jacket' then 'jacket' when 'shoes' then 'shoes' when 'dress' then 'dress' when 'bottom' then 'trousers' else 'top' end);
  noun := regexp_replace(noun, '^(coat|jacket|parka|puffer|blazer|raincoat|boot|trainer|sneaker|heel|loafer|skirt|shirt|tee|top|jumper|hoodie|knit|sweater|blouse|overshirt)s$', '\1');
  style := case noun when 'coat' then 'wool ' when 'jacket' then case when p_wp then 'rain ' else '' end when 'trainer' then 'leather ' when 'boot' then 'chelsea ' else '' end;
  if noun in ('boot','trainer','sneaker','heel','loafer') then noun := noun || 's'; end if;
  -- The AI's plain name wins ("Black Adidas Samba"); otherwise build one from colour + style + noun.
  nm := coalesce(nullif(trim(p_spec->>'name'), ''), case when sty is not null then initcap(trim(coalesce(p_col || ' ', '') || sty)) end,
                 initcap(trim(coalesce(p_col || ' ', '') || style || noun)));
  select coalesce(sizes, '{}'::jsonb) into s from profiles where id = uid;
  sz := case p_cat when 'shoes' then 'EU ' || (rail_sizes(s, 'shoe'))[1]
                   when 'bottom' then (rail_sizes(s, 'bottom'))[1]
                   when 'dress' then null when 'other' then null
                   else (rail_sizes(s, 'top'))[1] end;
  hex := case coalesce(p_col,'') when 'black' then '#1d1d1f' when 'white' then '#f4f3ef' when 'navy' then '#22324f' when 'blue' then '#2c4a74' when 'grey' then '#7a7a7c'
    when 'green' then '#3f5a3a' when 'khaki' then '#6f7146' when 'brown' then '#6b4a32' when 'beige' then '#d8c8a8' when 'cream' then '#efe4cf' when 'red' then '#9b2d30'
    when 'pink' then '#e8a0b0' when 'yellow' then '#e8c547' when 'sage' then '#9caf88' else '#55555a' end;
  insert into market_items(name, category, color, color_name, size, price, waterproof, condition, image_url)
  values (nm, p_cat, hex, initcap(p_col), sz,
          round(rail_price_for(p_cat) * (0.8 + random() * 0.5)), p_wp, (array['Great condition','Like new','Very good condition'])[1 + floor(random()*3)::int],
          -- Reuse the closest existing photo, no paid image generation. A specific style only reuses a photo of that
          -- style; if there isn't one, no photo beats a photo of the wrong shoe.
          case when sty is not null then
            coalesce((select image_url from market_items where image_url is not null and category = p_cat and rail_style_match(name, null, sty) limit 1),
                     (select image_url from items where image_url is not null and category = p_cat and source <> 'item' and rail_style_match(name, brand, sty) limit 1))
          else
            coalesce((select image_url from market_items where image_url is not null and category = p_cat and lower(coalesce(color_name,'')) = lower(coalesce(p_col,'-')) limit 1),
                     (select image_url from items where image_url is not null and category = p_cat and lower(coalesce(color_name,'')) = lower(coalesce(p_col,'-')) and source <> 'item' limit 1),
                     (select image_url from market_items where image_url is not null and category = p_cat order by random() limit 1))
          end)
  returning * into mk;
  return mk;
end $function$;

drop function if exists public.rail_find(text);
create or replace function public.rail_find(p_body text, p_spec jsonb default null)
 returns text
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare uid uuid := auth.uid(); lb text := lower(p_body); cat text; col text; wp boolean; sty text;
  own record; fi record; mk record; a uuid; msg text; named record; v_sizes jsonb;
begin
  if uid is null then raise exception 'not signed in'; end if;
  select coalesce(sizes, '{}'::jsonb) into v_sizes from profiles where id = uid;
  cat := case when p_spec->>'category' in ('top','bottom','jacket','shoes','dress','other') then p_spec->>'category' end;
  cat := coalesce(cat, case
    when lb ~ '\m(jackets?|coats?|parkas?|raincoats?|puffers?|blazers?)\M' then 'jacket'
    when lb ~ '\m(shoes?|boots?|trainers?|sneakers?|heels?|loafers?)\M' then 'shoes'
    when lb ~ '\mdress(es)?\M' then 'dress'
    when lb ~ '\m(jeans|trousers|pants|skirts?|shorts|chinos)\M' then 'bottom'
    when lb ~ '\m(tops?|shirts?|t-?shirts?|tees?|jumpers?|hoodies?|knits?|sweaters?|blouses?|overshirts?)\M' then 'top'
    else null end);
  if cat is null then return 'unknown_item'; end if;
  col := nullif(lower(trim(p_spec->>'color')), '');
  col := coalesce(col, substring(lb from '\m(black|white|navy|blue|green|red|grey|gray|brown|beige|cream|khaki|pink|yellow|sage)\M'));
  if col = 'gray' then col := 'grey'; end if;
  wp := coalesce((p_spec->>'waterproof')::boolean, false) or lb ~ '\m(rain|waterproof|raincoat)';
  sty := nullif(trim(p_spec->>'style'), '');

  select * into own from items where owner = uid and status in ('owned','arriving') and category = cat
    and (not wp or waterproof) and (col is null or lower(coalesce(color_name,'') || ' ' || name) like '%' || col || '%')
    and rail_style_match(name, brand, sty)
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
        and rail_size_fits(v_sizes, cat, i.size) and rail_style_match(i.name, i.brand, sty)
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
      and rail_size_fits(v_sizes, cat, i.size) and rail_style_match(i.name, i.brand, sty)
    order by i.last_worn asc nulls first limit 1;
  end if;
  select * into mk from market_items where category = cat and (not wp or waterproof)
    and (col is null or lower(coalesce(color_name,'') || ' ' || name) like '%' || col || '%')
    and rail_size_fits(v_sizes, cat, size) and rail_style_match(name, null, sty) order by price limit 1;
  if mk.id is null then
    mk := rail_source_listing(uid, p_body, cat, col, wp, p_spec);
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
    msg := 'Nobody you know has one, so I found this on Vinted: ' || mk.name || coalesce(', size ' || mk.size, '') || ', ' || lower(mk.condition) || ', ' || rail_eur(mk.price) || ' with delivery. Want it?';
    perform rail_say(uid, coalesce('[img]' || mk.image_url || ' ', '') || msg,
      jsonb_build_array(jsonb_build_object('label','Buy it (' || rail_eur(mk.price) || ')','approval_id',a,'decision','approve'), jsonb_build_object('label','No thanks','approval_id',a,'decision','decline')));
  else
    msg := 'I couldn''t find that anywhere yet. I''ll keep looking and tell you when one turns up.';
    perform rail_say(uid, msg);
  end if;
  return msg;
end $function$;
grant execute on function public.rail_find(text, jsonb) to authenticated;
