-- T152 §9 — narrowest permission fix for app roles.
-- Verified read-only on Hosted TEST (ysbaycbflopdmzwfhhnc) on 2026-12-11:
--   * anon and authenticated each hold TRUNCATE, REFERENCES, TRIGGER and MAINTAIN on 25 public tables
--     (left over from the platform default ACL "arwdDxtm"; SELECT/INSERT/UPDATE/DELETE were already revoked).
--     TRUNCATE is not subject to RLS, so these grants bypass every row policy if ever reachable.
--   * public.set_updated_at() is EXECUTE-able by PUBLIC (proacl "=X/postgres"). It is a trigger function
--     (27 triggers); trigger firing does not check EXECUTE, so no caller needs it.
-- Nothing else changes: no SELECT/INSERT/UPDATE/DELETE grant, no RLS policy, no function body, no
-- service_role privilege and no SECURITY DEFINER function is touched. App RPCs keep their current grants.
-- Rerunnable: REVOKE of an absent privilege is a no-op. Ends with a self-check that raises on residue.

do $$
declare r record;
begin
  for r in
    select c.oid::regclass as rel
    from pg_class c join pg_namespace n on n.oid=c.relnamespace
    where n.nspname='public' and c.relkind in ('r','p')
      and (has_table_privilege('anon',c.oid,'TRUNCATE') or has_table_privilege('authenticated',c.oid,'TRUNCATE')
        or has_table_privilege('anon',c.oid,'REFERENCES') or has_table_privilege('authenticated',c.oid,'REFERENCES')
        or has_table_privilege('anon',c.oid,'TRIGGER') or has_table_privilege('authenticated',c.oid,'TRIGGER')
        or has_table_privilege('anon',c.oid,'MAINTAIN') or has_table_privilege('authenticated',c.oid,'MAINTAIN'))
    order by 1
  loop
    execute format('revoke truncate, references, trigger, maintain on table %s from anon, authenticated', r.rel);
  end loop;
end $$;

-- Future tables created by postgres in public must not inherit these four privileges either.
alter default privileges for role postgres in schema public
  revoke truncate, references, trigger, maintain on tables from anon, authenticated;

revoke execute on function public.set_updated_at() from public, anon, authenticated;

do $$
declare residue int; fn_open boolean;
begin
  select count(*) into residue
  from pg_class c join pg_namespace n on n.oid=c.relnamespace
  where n.nspname='public' and c.relkind in ('r','p')
    and (has_table_privilege('anon',c.oid,'TRUNCATE') or has_table_privilege('authenticated',c.oid,'TRUNCATE')
      or has_table_privilege('anon',c.oid,'REFERENCES') or has_table_privilege('authenticated',c.oid,'REFERENCES')
      or has_table_privilege('anon',c.oid,'TRIGGER') or has_table_privilege('authenticated',c.oid,'TRIGGER')
      or has_table_privilege('anon',c.oid,'MAINTAIN') or has_table_privilege('authenticated',c.oid,'MAINTAIN'));
  select has_function_privilege('anon','public.set_updated_at()','EXECUTE')
      or has_function_privilege('authenticated','public.set_updated_at()','EXECUTE') into fn_open;
  if residue>0 or fn_open then
    raise exception 'T152 permission fix incomplete: % tables still open, set_updated_at open=%', residue, fn_open;
  end if;
end $$;
