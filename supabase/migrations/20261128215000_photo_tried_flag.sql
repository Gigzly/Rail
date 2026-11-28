-- Each item gets at most one generated photo attempt (cost guard), whoever's app triggers it: rail-ai 'tidy' now
-- fills photos for the person's own items and their friends' (library first, then a clean shot from their scan
-- photo, then one from the description), and marks each item photo_tried.
alter table public.items add column if not exists photo_tried boolean not null default false;
update public.items set photo_tried = true where image_url is not null;
