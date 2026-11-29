-- rail_find skipped a friend's item for 2 hours after ANY unapproved offer of it, including one left unanswered
-- (e.g. a cleared chat), so "I need a grey hoodie" missed Alper's hoodie. Only an actual "No thanks" hides it now.
do $$ declare src text := pg_get_functiondef('public.rail_find(text,jsonb)'::regprocedure); a text := 'x.status <> ''approved''';
begin
  if position(a in src) > 0 then execute replace(src, a, 'x.status = ''declined'''); end if;
end $$;
