-- A sourced Vinted listing only reuses a photo when the colour matches ("black polo" got a cream polo's photo):
-- a library photo of the same garment, colour and details first; for a specific style (e.g. sambas) a photo of that
-- style in that colour; otherwise none, and rail-chat makes a matching photo once (then the library reuses it).
create or replace function public.rail_source_listing(uid uuid, p_body text, p_cat text, p_col text, p_wp boolean, p_spec jsonb default null)
 returns market_items
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare lb text := lower(p_body); noun text; sz text; s jsonb; mk market_items; hex text; style text; nm text; kw text;
  sty text := nullif(trim(p_spec->>'style'), '');
begin
  noun := substring(lb from '\m(raincoats?|coats?|jackets?|parkas?|puffers?|blazers?|boots?|trainers?|sneakers?|heels?|loafers?|shoes?|dress(es)?|jeans|trousers|pants|skirts?|shorts|chinos|t[- ]?shirts?|shirts?|tees?|tops?|jumpers?|hoodies?|knits?|sweaters?|blouses?|overshirts?)\M');
  noun := regexp_replace(coalesce(noun, ''), '^t[- ]?shirt', 't-shirt');
  noun := coalesce(nullif(noun, ''), case p_cat when 'jacket' then 'jacket' when 'shoes' then 'shoes' when 'dress' then 'dress' when 'bottom' then 'trousers' else 'top' end);
  noun := regexp_replace(noun, '^(coat|jacket|parka|puffer|blazer|raincoat|boot|trainer|sneaker|heel|loafer|skirt|t-shirt|shirt|tee|top|jumper|hoodie|knit|sweater|blouse|overshirt)s$', '\1');
  style := case noun when 'coat' then 'wool ' when 'jacket' then case when p_wp then 'rain ' else '' end when 'trainer' then 'leather ' when 'boot' then 'chelsea ' else '' end;
  if noun in ('boot','trainer','sneaker','heel','loafer') then noun := noun || 's'; end if;
  nm := coalesce(nullif(trim(p_spec->>'name'), ''), case when sty is not null then initcap(trim(coalesce(p_col || ' ', '') || sty)) end,
                 initcap(trim(coalesce(p_col || ' ', '') || style || noun)));
  kw := coalesce(sty, case when noun in ('top','shoes','trousers','dress') and p_spec->>'name' is null then null else regexp_replace(noun, 's$', '') end);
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
          coalesce(rail_library_photo(nm, p_cat, p_col),
            case when sty is not null and p_col is not null then
              (select image_url from market_items where image_url is not null and category = p_cat and rail_style_match(name, null, sty)
                 and rail_colour_key(coalesce(nullif(color_name, ''), name)) = rail_colour_key(p_col) limit 1) end))
  returning * into mk;
  return mk;
end $function$;

-- One-off cleanup run on 28 Nov: listings (and the chat message / bought item) carrying a photo of a different colour
-- were cleared so a matching photo is made; scanned items still showing raw scan frames were queued for a clean shot.
