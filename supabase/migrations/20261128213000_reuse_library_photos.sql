-- Save image tokens: before generating a product photo, reuse a clean photo we already have of a matching item
-- (catalogue basics, earlier generated product shots, marketplace photos). Plain SQL, no AI calls.
-- A match needs the same category, colour family, garment type and the same distinguishing details
-- (striped, hooded, corduroy, long-sleeve...), so a plain tee never borrows a striped tee's photo.

create or replace function public.rail_colour_key(p text)
returns text language sql immutable as $$
  select case
    when c is null or c = '' then null
    when c ~ '(off.?white|cream|ivory|ecru|oat)' then 'cream'
    when c ~ '(light|pale|bleach|stone).?(blue|wash|denim)' then 'light blue'
    when c ~ '(charcoal|dark gr[ae]y)' then 'charcoal'
    when c ~ 'gr[ae]y' then 'grey'
    when c ~ '(beige|sand|tan|camel|stone)' then 'beige'
    when c ~ '(olive|khaki)' then 'khaki'
    when c ~ 'navy' then 'navy'
    else regexp_replace(c, '[^a-z ]', '', 'g') end
  from (select lower(trim(p)) c) x;
$$;

create or replace function public.rail_garment_key(p_name text)
returns text language sql immutable as $$
  select case g when 't-shirt' then 'tee' when 'tshirt' then 'tee' when 'sneakers' then 'trainers' when 'sweater' then 'jumper'
               when 'pants' then 'trousers' when 'raincoat' then 'rain jacket' else g end
  from (select substring(lower(p_name) from
    '(overshirt|t-shirt|tshirt|tee|polo|shirt|hoodie|sweatshirt|jumper|sweater|cardigan|jeans|trousers|pants|chinos|joggers|shorts|skirt|dress|puffer|bomber|parka|blazer|raincoat|coat|jacket|trainers|sneakers|boots|loafers|heels|backpack|bag|cap|beanie|scarf)') g) x;
$$;

-- Details that change how an item looks; they must be the same on both sides. Whole words only ("trainers" contains "rain").
create or replace function public.rail_detail_keys(p_name text)
returns text[] language sql immutable as $$
  select coalesce(array_agg(distinct k order by k), '{}') from (
    select case m[1] when 'striped' then 'stripe' when 'checked' then 'check' when 'plaid' then 'check' when 'printed' then 'print'
                     when 'cord' then 'corduroy' when 'hood' then 'hooded' else m[1] end k
    from regexp_matches(lower(p_name),
      '\m(stripe|striped|check|checked|plaid|print|printed|graphic|floral|corduroy|cord|leather|suede|denim|linen|wool|knit|fleece|quilted|hooded|hood|cropped|cargo|rain|embroidered|zip)\M', 'g') m
    union all select 'long-sleeve' where lower(p_name) ~ 'long.?sleeve'
  ) x;
$$;

-- The app's catalogue photos, always searchable (not only once someone has picked them in setup).
create table if not exists public.photo_library (
  name text primary key, category text not null, color_name text, image_url text not null);
alter table public.photo_library enable row level security;
insert into public.photo_library(name, category, color_name, image_url) values
  ('White tee', 'top', 'White', 'https://vjvacusyadeuctivcirn.supabase.co/storage/v1/object/public/items/7e9252e2-6bfd-487c-9a01-237a6ccdfbbc/catalog-basic-white-tee-1795881444794.png'),
  ('Black tee', 'top', 'Black', 'https://vjvacusyadeuctivcirn.supabase.co/storage/v1/object/public/items/7e9252e2-6bfd-487c-9a01-237a6ccdfbbc/catalog-basic-black-tee-1795881444838.png'),
  ('Grey hoodie', 'top', 'Grey', 'https://vjvacusyadeuctivcirn.supabase.co/storage/v1/object/public/items/7e9252e2-6bfd-487c-9a01-237a6ccdfbbc/catalog-basic-grey-hoodie-1795881444529.png'),
  ('Navy jumper', 'top', 'Navy', 'https://vjvacusyadeuctivcirn.supabase.co/storage/v1/object/public/items/7e9252e2-6bfd-487c-9a01-237a6ccdfbbc/catalog-basic-navy-jumper-1795881443906.png'),
  ('Stripe tee', 'top', 'Navy', 'https://vjvacusyadeuctivcirn.supabase.co/storage/v1/object/public/items/7e9252e2-6bfd-487c-9a01-237a6ccdfbbc/catalog-basic-stripe-tee-1795881444289.png'),
  ('White shirt', 'top', 'White', 'https://vjvacusyadeuctivcirn.supabase.co/storage/v1/object/public/items/7e9252e2-6bfd-487c-9a01-237a6ccdfbbc/catalog-basic-white-shirt-1795881462381.png'),
  ('Black jeans', 'bottom', 'Black', 'https://vjvacusyadeuctivcirn.supabase.co/storage/v1/object/public/items/7e9252e2-6bfd-487c-9a01-237a6ccdfbbc/catalog-basic-black-jeans-1795881462143.png'),
  ('Blue jeans', 'bottom', 'Blue', 'https://vjvacusyadeuctivcirn.supabase.co/storage/v1/object/public/items/7e9252e2-6bfd-487c-9a01-237a6ccdfbbc/catalog-basic-blue-jeans-1795881462898.png'),
  ('Light jeans', 'bottom', 'Light blue', 'https://vjvacusyadeuctivcirn.supabase.co/storage/v1/object/public/items/7e9252e2-6bfd-487c-9a01-237a6ccdfbbc/catalog-basic-light-jeans-1795881462996.png'),
  ('Black trousers', 'bottom', 'Black', 'https://vjvacusyadeuctivcirn.supabase.co/storage/v1/object/public/items/7e9252e2-6bfd-487c-9a01-237a6ccdfbbc/catalog-basic-black-trousers-1795881461669.png'),
  ('Khaki bomber', 'jacket', 'Khaki', 'https://vjvacusyadeuctivcirn.supabase.co/storage/v1/object/public/items/7e9252e2-6bfd-487c-9a01-237a6ccdfbbc/catalog-basic-khaki-bomber-1795881488950.png'),
  ('Black puffer', 'jacket', 'Black', 'https://vjvacusyadeuctivcirn.supabase.co/storage/v1/object/public/items/7e9252e2-6bfd-487c-9a01-237a6ccdfbbc/catalog-basic-black-puffer-1795881480763.png'),
  ('Rain jacket', 'jacket', 'Navy', 'https://vjvacusyadeuctivcirn.supabase.co/storage/v1/object/public/items/7e9252e2-6bfd-487c-9a01-237a6ccdfbbc/catalog-basic-rain-jacket-1795881479167.png'),
  ('White trainers', 'shoes', 'White', 'https://vjvacusyadeuctivcirn.supabase.co/storage/v1/object/public/items/7e9252e2-6bfd-487c-9a01-237a6ccdfbbc/catalog-basic-white-trainers-1795881480602.png'),
  ('Black boots', 'shoes', 'Black', 'https://vjvacusyadeuctivcirn.supabase.co/storage/v1/object/public/items/7e9252e2-6bfd-487c-9a01-237a6ccdfbbc/catalog-basic-black-boots-1795881480460.png'),
  ('Black dress', 'dress', 'Black', 'https://vjvacusyadeuctivcirn.supabase.co/storage/v1/object/public/items/7e9252e2-6bfd-487c-9a01-237a6ccdfbbc/catalog-basic-black-dress-1795881507000.png')
on conflict (name) do update set category = excluded.category, color_name = excluded.color_name, image_url = excluded.image_url;

-- Library of clean photos only: never scan frames, the person's own uploads or try-on looks.
create or replace function public.rail_library_photo(p_name text, p_category text, p_color text, p_exclude uuid default null)
returns text language sql stable security definer set search_path to 'public' as $$
  with want as (
    select rail_garment_key(p_name) g, rail_colour_key(coalesce(nullif(p_color, ''), substring(lower(p_name) from '\m(off.?white|cream|ivory|ecru|light blue|light wash|pale blue|charcoal|dark gr[ae]y|gr[ae]y|beige|sand|tan|camel|stone|olive|khaki|navy|black|white|blue|green|red|brown|pink|yellow|purple|orange|burgundy|maroon)\M'))) c, rail_detail_keys(p_name) d
  ), lib as (
    select image_url, name, category, color_name, 0 pri from photo_library
    union all select image_url, name, category, color_name, 1 from items
      where image_url ~ '/catalog-' and id is distinct from p_exclude
    union all select image_url, name, category, color_name, 2 from items
      where image_url ~ '/item-' and id is distinct from p_exclude
    union all select image_url, name, category, color_name, 3 from market_items
      where image_url is not null and image_url !~ '/(scan|look)-' and image_url !~ '/[0-9]{10,}-[0-9]+\.jpg$'
  )
  select l.image_url from lib l, want w
   where w.g is not null and w.c is not null
     and l.category = p_category
     and rail_garment_key(l.name) = w.g
     and rail_colour_key(coalesce(nullif(l.color_name, ''), substring(lower(l.name) from '\m(off.?white|cream|ivory|ecru|light blue|light wash|pale blue|charcoal|dark gr[ae]y|gr[ae]y|beige|sand|tan|camel|stone|olive|khaki|navy|black|white|blue|green|red|brown|pink|yellow|purple|orange|burgundy|maroon)\M'))) = w.c
     and rail_detail_keys(l.name) = w.d
   order by l.pri
   limit 1;
$$;
grant execute on function public.rail_library_photo(text, text, text, uuid) to authenticated;

-- Per item (used by rail-ai before it generates anything): only the owner can ask.
create or replace function public.rail_item_library_photo(p_item uuid)
returns text language sql stable security definer set search_path to 'public' as $$
  select rail_library_photo(i.name, i.category, i.color_name, i.id) from items i where i.id = p_item and i.owner = auth.uid();
$$;
grant execute on function public.rail_item_library_photo(uuid) to authenticated;

-- rail_add_items: a poor scan photo, or no photo at all, takes a library photo when one matches (free);
-- otherwise the poor photo waits in photo_source for rail-ai to make a clean shot.
create or replace function public.rail_add_items(p_items jsonb)
 returns integer language plpgsql security definer set search_path to 'public'
as $function$
declare uid uuid := auth.uid(); e jsonb; n int := 0; rarely boolean; ready boolean; poor boolean; img text; lib text; cat text;
begin
  if uid is null then raise exception 'not signed in'; end if;
  select not coalesce(bootstrapped, false) into ready from profiles where id = uid;
  for e in select * from jsonb_array_elements(p_items) loop
    rarely := coalesce((e->>'rarely')::boolean, false);
    cat := case when e->>'category' in ('top','bottom','jacket','shoes','dress','other') then e->>'category' else 'other' end;
    img := e->>'image_url';
    poor := (e->>'photo_ok') = 'false' and img is not null;
    lib := case when img is null or poor then rail_library_photo(coalesce(e->>'name','Item'), cat, e->>'color_name') end;
    insert into items(owner,name,category,color,color_name,size,brand,waterproof,wear_count,last_worn,source,image_url,photo_source,plan_ready)
    values (uid, coalesce(e->>'name','Item'), cat,
      coalesce(e->>'color','#888888'), e->>'color_name', e->>'size', e->>'brand',
      coalesce((e->>'waterproof')::boolean,false),
      case when rarely then 0 else coalesce((e->>'wear_count')::int, 3 + floor(random()*12)::int) end,
      case when rarely then current_date - 150 else coalesce((e->>'last_worn')::date, current_date - floor(random()*25)::int) end,
      coalesce(e->>'source','manual'),
      case when lib is not null then lib when poor then null else img end,
      case when poor and lib is null then img end,
      coalesce(ready, true));
    n := n + 1;
  end loop;
  return n;
end $function$;
