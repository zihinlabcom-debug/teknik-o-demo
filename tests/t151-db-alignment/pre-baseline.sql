-- T151 local-only reconstruction of the seven manually created tables that existed in the original project before
-- 20260926000001 (see supabase/README.md). Never apply to a hosted project.
-- T151 LOCAL PRE-BASELINE (reconstructed, local audit only).
-- The first repo migration (20260926000001) requires seven tables that were created by hand in the
-- original project before any migration existed (supabase/README.md). Column names/types are the
-- original subset taken from the T104 hosted baseline dump and the core_schema structure check list.
-- official_error_codes_raw is verbatim from the T104 dump (id identity column appended last).
begin;
create table public.users(id uuid not null primary key, name character varying(100) not null, role character varying(20) not null, created_at timestamptz default current_timestamp);
create table public.customer_profiles(user_id uuid not null primary key);
create table public.technician_profiles(user_id uuid not null primary key, approval_status text default 'pending', is_available boolean default true);
create table public.customer_adresses(id uuid not null primary key default gen_random_uuid(), customer_id uuid not null, label text, city text, district text, adress_line text, is_default boolean default false, created_at timestamptz not null default now());
create table public.service_requests(id uuid default gen_random_uuid() not null primary key, customer_id uuid, technician_id uuid,
  status character varying(50) default 'diagnosing' not null, category character varying(50), issue_title character varying(255),
  confidence_score integer, base_part numeric(10,2) default 0, base_labor numeric(10,2) default 0, risk_premium numeric(10,2) default 0,
  service_fee numeric(10,2) default 0, final_price numeric(10,2) default 0, uncertain_scenarios jsonb, created_at timestamptz default current_timestamp);
create table public.diagnostic_logs(id uuid default gen_random_uuid() not null primary key, request_id uuid, sender character varying(20) not null, message text not null, created_at timestamptz default current_timestamp);
create table public.official_error_codes_raw(brand text, official_model text, error_code text, official_description text, official_action text, source_url text, import_batch text,
  id bigint generated always as identity not null primary key);
alter table public.official_error_codes_raw enable row level security;
alter table public.customer_profiles enable row level security;
alter table public.technician_profiles enable row level security;
alter table public.customer_adresses enable row level security;
commit;
