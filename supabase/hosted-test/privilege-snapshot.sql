-- T152 read-only privilege snapshot for scripts/t151-migration-guard.mjs --privileges.
-- Run as the role that will apply the migration (before) and again after an approved apply (after). SELECT only.
select jsonb_build_object(
  'current_user', current_user,
  'can_create_in_public', has_schema_privilege(current_user,'public','CREATE'),
  'rls_off_tables', coalesce((select jsonb_agg(c.relname order by c.relname) from pg_class c join pg_namespace n on n.oid=c.relnamespace
      where n.nspname='public' and c.relkind='r' and not c.relrowsecurity),'[]'::jsonb),
  'secdef_without_search_path', coalesce((select jsonb_agg(p.oid::regprocedure::text order by 1) from pg_proc p join pg_namespace n on n.oid=p.pronamespace
      where n.nspname='public' and p.prosecdef and not exists(select 1 from unnest(coalesce(p.proconfig,'{}')) c where c like 'search_path=%')),'[]'::jsonb),
  'app_role_maintenance_tables', coalesce((select jsonb_agg(c.relname order by c.relname) from pg_class c join pg_namespace n on n.oid=c.relnamespace
      where n.nspname='public' and c.relkind in ('r','p')
        and (has_table_privilege('anon',c.oid,'TRUNCATE,REFERENCES,TRIGGER,MAINTAIN') or has_table_privilege('authenticated',c.oid,'TRUNCATE,REFERENCES,TRIGGER,MAINTAIN'))),'[]'::jsonb),
  'public_exec_functions', coalesce((select jsonb_agg(p.oid::regprocedure::text order by 1) from pg_proc p join pg_namespace n on n.oid=p.pronamespace
      where n.nspname='public' and (p.proacl is null or array_to_string(p.proacl,',') ~ '(^|,)=X')),'[]'::jsonb)
) as privileges;
