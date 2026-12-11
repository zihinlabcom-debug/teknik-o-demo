-- T151 read-only catalog fingerprint (schema, ACL, functions, policies, triggers) for schema-diff between a replica and Hosted TEST.
-- Output: JSON object key -> definition. Compare two outputs with tests/t151-db-alignment/catalog-diff.mjs.
with ns as (select oid,nspname from pg_namespace where nspname in ('public','t100_private','account_private')),
cols as (select 'col:'||n.nspname||'.'||c.relname||'.'||a.attname as k, format_type(a.atttypid,a.atttypmod)||case when a.attnotnull then ' NN' else '' end||coalesce(' D:'||pg_get_expr(d.adbin,d.adrelid),'') as v
 from pg_attribute a join pg_class c on c.oid=a.attrelid join ns n on n.oid=c.relnamespace left join pg_attrdef d on d.adrelid=a.attrelid and d.adnum=a.attnum
 where c.relkind in ('r','p','v') and a.attnum>0 and not a.attisdropped),
rels as (select 'rel:'||n.nspname||'.'||c.relname as k, c.relkind::text||' rls='||c.relrowsecurity||' force='||c.relforcerowsecurity||' acl='||coalesce((select string_agg(x,',' order by x) from unnest(c.relacl::text[]) x),'-')||' owner='||c.relowner::regrole as v
 from pg_class c join ns n on n.oid=c.relnamespace where c.relkind in ('r','p','v','S')),
cons as (select 'con:'||n.nspname||'.'||c.relname||'.'||k.conname as k, pg_get_constraintdef(k.oid) as v from pg_constraint k join pg_class c on c.oid=k.conrelid join ns n on n.oid=c.relnamespace),
idx as (select 'idx:'||schemaname||'.'||indexname as k, regexp_replace(indexdef,'\s+',' ','g') as v from pg_indexes where schemaname in ('public','t100_private','account_private')),
fns as (select 'fn:'||n.nspname||'.'||p.proname||'('||pg_get_function_identity_arguments(p.oid)||')' as k,
 'ret='||pg_get_function_result(p.oid)||' vol='||p.provolatile::text||' secdef='||p.prosecdef||' cfg='||coalesce(array_to_string(p.proconfig,'|'),'-')||' owner='||p.proowner::regrole||' acl='||coalesce((select string_agg(x,',' order by x) from unnest(p.proacl::text[]) x),'-')||' body='||md5(regexp_replace(regexp_replace(p.prosrc,'--[^\n]*','','g'),'\s+','','g')) as v
 from pg_proc p join ns n on n.oid=p.pronamespace),
pol as (select 'pol:'||schemaname||'.'||tablename||'.'||policyname as k, cmd||' '||permissive||' roles='||array_to_string(roles,',')||' q='||coalesce(regexp_replace(qual,'\s+','','g'),'-')||' c='||coalesce(regexp_replace(with_check,'\s+','','g'),'-') as v from pg_policies where schemaname in ('public','storage')),
trg as (select 'trg:'||n.nspname||'.'||c.relname||'.'||t.tgname as k, regexp_replace(pg_get_triggerdef(t.oid),'\s+',' ','g')||' en='||t.tgenabled::text as v from pg_trigger t join pg_class c on c.oid=t.tgrelid join pg_namespace n on n.oid=c.relnamespace where not t.tgisinternal and n.nspname in ('public','t100_private','account_private','auth','storage')),
nsacl as (select 'ns:'||nspname as k, coalesce((select string_agg(x,',' order by x) from unnest(nspacl::text[]) x),'-')||' owner='||nspowner::regrole as v from pg_namespace where nspname in ('public','t100_private','account_private')),
defacl as (select 'defacl:'||defaclrole::regrole||':'||coalesce(defaclnamespace::regnamespace::text,'*')||':'||defaclobjtype::text as k, (select string_agg(x,',' order by x) from unnest(defaclacl::text[]) x) as v from pg_default_acl),
ext as (select 'ext:'||extname as k, extnamespace::regnamespace::text as v from pg_extension)
select json_object_agg(k,v) from (select * from cols union all select * from rels union all select * from cons union all select * from idx union all select * from fns union all select * from pol union all select * from trg union all select * from nsacl union all select * from defacl union all select * from ext) x;
