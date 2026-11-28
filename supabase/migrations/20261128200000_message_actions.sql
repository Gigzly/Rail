-- Lets the app put an "Add manually" button on Rail's own scan-failure messages (issue #16).
-- The app can't write chat messages directly (row-level security), and rail_ob only takes a body,
-- so this attaches client-side actions to a message rail_ob just posted.
-- Only "open a screen" actions are allowed (no approvals), only on Rail's messages in the caller's own Rail thread.
-- Apply in Supabase → SQL editor (safe to re-run). Assumes messages.actions is jsonb.

create or replace function public.rail_message_action(p_message uuid, p_actions jsonb)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then
    raise exception 'not signed in';
  end if;
  if jsonb_typeof(p_actions) <> 'array' or jsonb_array_length(p_actions) = 0 or jsonb_array_length(p_actions) > 3 then
    raise exception 'actions must be a list of 1 to 3 buttons';
  end if;
  if exists (
    select 1 from jsonb_array_elements(p_actions) a
    where jsonb_typeof(a) <> 'object'
       or coalesce(a ->> 'open', '') not in ('add_manual')
       or length(coalesce(a ->> 'label', '')) not between 1 and 40
       or (select count(*) from jsonb_object_keys(a)) <> 2
  ) then
    raise exception 'unsupported action';
  end if;

  update public.messages m
     set actions = p_actions
    from public.threads t
   where m.id = p_message
     and m.thread_id = t.id
     and t.owner = auth.uid()
     and t.kind = 'rail'
     and m.sender = 'rail';
end;
$$;

revoke all on function public.rail_message_action(uuid, jsonb) from public, anon;
grant execute on function public.rail_message_action(uuid, jsonb) to authenticated;
