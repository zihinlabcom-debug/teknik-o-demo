-- md5 of full content of every table outside the kombi reference set (read-only).
do $$ declare r record; v text; out jsonb:='{}';
begin
 for r in select n.nspname s, c.relname t from pg_class c join pg_namespace n on n.oid=c.relnamespace
   where c.relkind='r' and n.nspname in ('public','t100_private','account_private','auth','storage','supabase_migrations')
     and not (n.nspname='public' and c.relname in ('official_error_codes_raw','boiler_model_families','boiler_official_models','boiler_model_aliases','boiler_fault_candidates','boiler_diagnostic_questions','boiler_question_effects'))
   order by 1,2 loop
  execute format('select count(*)||'':''||md5(coalesce(string_agg(x::text,E''\n'' order by x::text),'''')) from %I.%I x',r.s,r.t) into v;
  out:=out||jsonb_build_object(r.s||'.'||r.t,v);
 end loop;
 raise notice 'SNAP %',out;
end $$;
