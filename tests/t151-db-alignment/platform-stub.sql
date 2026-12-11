-- T151 local-only stub: platform objects the plain supabase/postgres image lacks (storage service, some GoTrue columns).
-- Never apply to a hosted project.
-- T151 LOCAL STUB: minimal storage-api tables (the image has no storage service).
create table if not exists storage.buckets(id text primary key,name text not null unique,owner uuid,created_at timestamptz default now(),updated_at timestamptz default now(),public boolean default false,avif_autodetection boolean default false,file_size_limit bigint,allowed_mime_types text[],owner_id text,type text);
create table if not exists storage.objects(id uuid primary key default gen_random_uuid(),bucket_id text references storage.buckets(id),name text,owner uuid,created_at timestamptz default now(),updated_at timestamptz default now(),last_accessed_at timestamptz default now(),metadata jsonb,path_tokens text[] generated always as (string_to_array(name,'/')) stored,version text,owner_id text,user_metadata jsonb);
alter table storage.objects enable row level security;
create or replace function storage.foldername(name text) returns text[] language sql immutable as $$ select (string_to_array(name,'/'))[1:array_length(string_to_array(name,'/'),1)-1] $$;
create or replace function storage.filename(name text) returns text language sql immutable as $$ select (string_to_array(name,'/'))[array_length(string_to_array(name,'/'),1)] $$;
create or replace function storage.extension(name text) returns text language sql immutable as $$ select reverse(split_part(reverse(name),'.',1)) $$;
grant usage on schema storage to anon,authenticated,service_role;
grant all on storage.buckets,storage.objects to service_role;
grant select on storage.buckets,storage.objects to anon,authenticated;
-- T151 LOCAL STUB: GoTrue-managed auth columns/tables used by the application (same as earlier T14x audit containers).
alter table auth.users add column if not exists phone text, add column if not exists phone_confirmed_at timestamptz,
  add column if not exists email_confirmed_at timestamptz, add column if not exists banned_until timestamptz,
  add column if not exists deleted_at timestamptz, add column if not exists is_anonymous boolean not null default false;
create table if not exists auth.sessions(id uuid primary key, user_id uuid not null references auth.users(id) on delete cascade, created_at timestamptz, updated_at timestamptz,
  factor_id uuid, aal text, not_after timestamptz, refreshed_at timestamp, user_agent text, ip inet, tag text);
create table if not exists auth.mfa_amr_claims(id uuid primary key default gen_random_uuid(), session_id uuid not null references auth.sessions(id) on delete cascade,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(), authentication_method text not null, unique(session_id,authentication_method));
create or replace function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claim',true),''),nullif(current_setting('request.jwt.claims',true),''))::jsonb $$;
grant execute on function auth.jwt() to anon,authenticated,service_role;
-- T151 LOCAL: hosted projects already have pg_net; pre-create it as the platform admin so the image's
-- extension event trigger does not re-grant cron privileges during an application migration.
create extension if not exists pg_net with schema extensions;
