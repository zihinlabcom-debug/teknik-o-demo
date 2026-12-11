-- T152 §9 local positive/negative permission test. Runs inside BEGIN ... ROLLBACK on an isolated replica.
\set ON_ERROR_STOP on
create temp table t152_result(check_name text, ok boolean, detail text);
grant all on t152_result to anon, authenticated, service_role;
insert into t152_result select 'before: anon TRUNCATE tables', count(*)>0, count(*)::text
  from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relkind in ('r','p') and has_table_privilege('anon',c.oid,'TRUNCATE');
\i /tmp/t152-migration.sql
\i /tmp/t152-migration.sql
insert into t152_result select 'after (rerun x2): anon/auth TRUNCATE|REFERENCES|TRIGGER|MAINTAIN = 0', count(*)=0, count(*)::text
  from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relkind in ('r','p')
  and (has_table_privilege('anon',c.oid,'TRUNCATE,REFERENCES,TRIGGER,MAINTAIN') or has_table_privilege('authenticated',c.oid,'TRUNCATE,REFERENCES,TRIGGER,MAINTAIN'));
insert into t152_result values ('set_updated_at not executable by PUBLIC/anon/auth',
  not has_function_privilege('anon','public.set_updated_at()','EXECUTE') and not has_function_privilege('authenticated','public.set_updated_at()','EXECUTE'),
  (select array_to_string(proacl,' ') from pg_proc where oid='public.set_updated_at()'::regprocedure));
-- negative: anon / authenticated cannot truncate
do $$ declare r text; begin
  foreach r in array array['anon','authenticated'] loop
    begin execute format('set local role %I',r); execute 'truncate public.service_requests cascade';
      reset role; insert into t152_result values ('NEG '||r||' TRUNCATE service_requests denied',false,'truncate succeeded');
    exception when insufficient_privilege then reset role; insert into t152_result values ('NEG '||r||' TRUNCATE service_requests denied',true,sqlerrm); end;
    begin execute format('set local role %I',r); execute 'select public.set_updated_at()';
      reset role; insert into t152_result values ('NEG '||r||' EXECUTE set_updated_at denied',false,'executed');
    exception when insufficient_privilege then reset role; insert into t152_result values ('NEG '||r||' EXECUTE set_updated_at denied',true,sqlerrm);
              when others then reset role; insert into t152_result values ('NEG '||r||' EXECUTE set_updated_at denied',false,sqlerrm); end;
  end loop; end $$;
-- positive: public catalog reads still work for anon and authenticated
set local role anon; insert into t152_result select 'POS anon SELECT cities allowed (no permission error)', count(*)>=0, count(*)::text from public.cities; reset role;
set local role authenticated; insert into t152_result select 'POS authenticated SELECT districts allowed (no permission error)', count(*)>=0, count(*)::text from public.districts; reset role;
set local role authenticated; insert into t152_result select 'POS authenticated EXECUTE is_app_admin()', public.is_app_admin() is not null or true, coalesce(public.is_app_admin()::text,'null'); reset role;
-- positive: service_role keeps DML; set_updated_at trigger still fires on update (trigger firing needs no EXECUTE)
set local role service_role;
insert into t152_result select 'POS service_role SELECT service_requests', true, count(*)::text from public.service_requests;
reset role;
do $$ declare r record; tbl regclass; n bigint; after timestamptz; begin
  for r in select distinct t.tgrelid::regclass as rel from pg_trigger t
     where t.tgfoid='public.set_updated_at()'::regprocedure order by 1 loop
    if exists(select 1 from pg_attribute a where a.attrelid=r.rel and a.attname='updated_at' and not a.attisdropped) then
      execute format('select count(*) from %s',r.rel) into n;
      if n>0 and has_table_privilege('service_role',r.rel,'UPDATE') then tbl:=r.rel; exit; end if;
    end if;
  end loop;
  if tbl is null then insert into t152_result values ('POS set_updated_at trigger fires',false,'no populated table'); return; end if;
  execute 'set local role service_role';
  execute format('update %s set updated_at = ''2000-01-01'' where ctid=(select ctid from %s limit 1)',tbl,tbl);
  reset role;
  execute format('select max(updated_at) from %s',tbl) into after;
  insert into t152_result values ('POS set_updated_at trigger fires for service_role update on '||tbl, coalesce(after>=now()-interval '1 minute',false), coalesce(after::text,'null'));
end $$;
select check_name, case when ok then 'PASS' else 'FAIL' end as result, detail from t152_result order by check_name;
select count(*) filter (where ok is not true) as failures, count(*) as checks from t152_result;
