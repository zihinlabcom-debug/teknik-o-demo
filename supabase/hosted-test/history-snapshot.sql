-- T151 read-only snapshot of the applied migration history, for scripts/t151-migration-guard.mjs --history.
-- Run with a read-only role (SELECT only). Output: one JSON array [{version,name,md5}].
select coalesce(jsonb_agg(jsonb_build_object(
         'version', version,
         'name', name,
         'md5', md5(array_to_string(statements, E'\n;\n')))
       order by version), '[]'::jsonb) as history
from supabase_migrations.schema_migrations;
