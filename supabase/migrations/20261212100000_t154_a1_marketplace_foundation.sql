-- T154 A1 — iyzico marketplace (Option A) data foundation. ADDITIVE ONLY.
-- Decisions (user, 2026-12-12): technician 70% / HizmetPey 30% for all service categories; kuruş rounding
-- half-up in the technician's favour (identical to T100 round(total_minor*0.70)); PRE_AUTH platform share 0.
-- Scope: 4 new tables, 2 read-only functions, 3 guard trigger functions, 1 additive column + 2 checks on
-- finance_runtime_config. No existing table/constraint/function/trigger/grant is altered otherwise, no writer RPC,
-- no data rewrite. merchant_model stays 'standard', so no runtime path changes. Raw TCKN/IBAN/VKN are never stored.
-- Rollback: supabase/hosted-test/rollback/20261212100000_t154_a1_marketplace_foundation.rollback.sql
begin;

-- 0. Preconditions (fail closed) --------------------------------------------------------------------------------
do $$
begin
  if to_regclass('public.finance_runtime_config') is null
     or to_regclass('public.finance_payment_intents') is null
     or to_regclass('public.t100_finalizations') is null
     or to_regclass('public.service_jobs') is null
     or to_regprocedure('public.finance_audit_rows_append_only()') is null
     or to_regprocedure('public.stage10_active_role(uuid,text)') is null
     or not exists(select 1 from pg_constraint where conname='finance_intents_id_request_key'
                   and conrelid='public.finance_payment_intents'::regclass)
  then raise exception 'T154 A1: prerequisite missing'; end if;
  if exists(select 1 from information_schema.columns where table_schema='public'
            and table_name='finance_runtime_config' and column_name='merchant_model')
     or to_regclass('public.finance_submerchants') is not null
  then raise exception 'T154 A1: already applied'; end if;
end $$;

-- 1. Merchant model flag (default keeps today's behaviour) ------------------------------------------------------
alter table public.finance_runtime_config
  add column merchant_model text not null default 'standard',
  add constraint finance_runtime_config_merchant_model_check
    check (merchant_model in ('standard','marketplace')),
  add constraint finance_runtime_marketplace_provider_check
    check (merchant_model='standard' or provider='iyzico');

-- 2. Commission policy (single source, versioned, append-only) --------------------------------------------------
create table public.finance_commission_policies(
  version            integer primary key check (version>0),
  technician_bps     integer not null check (technician_bps between 0 and 10000),
  platform_bps       integer generated always as (10000-technician_bps) stored,
  rounding_rule      text not null check (rounding_rule in ('half_up_technician')),
  scope              text not null default 'all_service_categories' check (scope='all_service_categories'),
  effective_from     timestamptz not null,
  decision_reference text not null check (length(decision_reference) between 8 and 200),
  approved_by        uuid references public.users(id) on delete no action,
  created_at         timestamptz not null default clock_timestamp()
);
create trigger finance_commission_policies_append_only
  before update or delete on public.finance_commission_policies
  for each row execute function public.finance_audit_rows_append_only();
insert into public.finance_commission_policies
  (version,technician_bps,rounding_rule,effective_from,decision_reference)
values (1,7000,'half_up_technician','2026-12-12 00:00:00+03','user-decision-2026-12-12-T154-commission-70-30-half-up');

-- 3. Sub-merchants (platform + technician); no raw PII columns --------------------------------------------------
create table public.finance_submerchants(
  id                   uuid primary key default gen_random_uuid(),
  environment          text not null check (environment in ('sandbox','live')),
  role                 text not null check (role in ('platform','technician')),
  user_id              uuid references public.users(id) on delete no action,
  external_id          text not null check (external_id ~ '^hp-(platform|tech)-[A-Za-z0-9-]{1,80}$'),
  submerchant_type     text not null check (submerchant_type in
                         ('PERSONAL','PRIVATE_COMPANY','LIMITED_OR_JOINT_STOCK_COMPANY')),
  submerchant_key      text check (submerchant_key is null or length(submerchant_key) between 1 and 200),
  status               text not null default 'draft' check (status in
                         ('draft','submitted','active','rejected','needs_update','disabled')),
  iban_last4           text check (iban_last4 is null or iban_last4 ~ '^[0-9]{4}$'),
  identity_last4       text check (identity_last4 is null or identity_last4 ~ '^[0-9]{4}$'),
  last_verified_at     timestamptz,
  verified_evidence_operation_id text check (verified_evidence_operation_id is null
                         or verified_evidence_operation_id ~ '^[A-Za-z0-9:_-]{8,128}$'),
  revision             integer not null default 1 check (revision>0),
  created_at           timestamptz not null default clock_timestamp(),
  updated_at           timestamptz not null default clock_timestamp(),
  constraint finance_submerchants_role_user_check check (
    (role='platform' and user_id is null) or (role='technician' and user_id is not null)),
  constraint finance_submerchants_role_external_check check (
    (role='platform' and external_id like 'hp-platform-%') or (role='technician' and external_id like 'hp-tech-%')),
  constraint finance_submerchants_active_check check (
    status<>'active' or (submerchant_key is not null and last_verified_at is not null)),
  constraint finance_submerchants_external_uq unique (environment,external_id)
);
create unique index finance_submerchants_key_uq
  on public.finance_submerchants(environment,submerchant_key) where submerchant_key is not null;
create unique index finance_submerchants_technician_uq
  on public.finance_submerchants(environment,user_id) where role='technician';
create unique index finance_submerchants_one_active_platform_uq
  on public.finance_submerchants(environment) where role='platform' and status='active';

create function public.t154_guard_submerchant() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if tg_op='DELETE' then raise exception 'T154 sub-merchant rows are never deleted'; end if;
  if tg_op='INSERT' then
    if new.role='technician' and not public.stage10_active_role(new.user_id,'technician') then
      raise exception 'T154 sub-merchant user must be an active technician'; end if;
    new.revision:=1; new.created_at:=clock_timestamp(); new.updated_at:=new.created_at;
    return new;
  end if;
  if new.id<>old.id or new.environment<>old.environment or new.role<>old.role
     or new.user_id is distinct from old.user_id or new.external_id<>old.external_id
     or new.submerchant_type<>old.submerchant_type
     or (old.submerchant_key is not null and new.submerchant_key is distinct from old.submerchant_key)
  then raise exception 'T154 sub-merchant identity is immutable'; end if;
  new.revision:=old.revision+1; new.updated_at:=clock_timestamp(); new.created_at:=old.created_at;
  return new;
end $$;
create trigger finance_submerchants_guard before insert or update or delete
  on public.finance_submerchants for each row execute function public.t154_guard_submerchant();

-- 4. Provider payment items (one per successfully authorized intent) --------------------------------------------
create table public.finance_payment_items(
  id                        uuid primary key default gen_random_uuid(),
  intent_id                 uuid not null,
  service_request_id        uuid not null,
  environment               text not null check (environment in ('sandbox','live')),
  payment_id                text not null check (length(payment_id) between 1 and 200),
  payment_transaction_id    text not null check (length(payment_transaction_id) between 1 and 200),
  item_price_minor          bigint not null check (item_price_minor>0),
  paid_price_minor          bigint not null default 0 check (paid_price_minor>=0),
  initial_submerchant_id    uuid not null references public.finance_submerchants(id) on delete no action,
  initial_submerchant_price_minor bigint not null check (initial_submerchant_price_minor=0),
  provider_transaction_status smallint check (provider_transaction_status in (-1,0,1,2)),
  approved_at               timestamptz,
  revision                  integer not null default 1 check (revision>0),
  created_at                timestamptz not null default clock_timestamp(),
  updated_at                timestamptz not null default clock_timestamp(),
  constraint finance_payment_items_intent_fk foreign key (intent_id,service_request_id)
    references public.finance_payment_intents(id,service_request_id) on delete no action,
  constraint finance_payment_items_intent_uq unique (intent_id),
  constraint finance_payment_items_ptx_uq unique (environment,payment_transaction_id),
  constraint finance_payment_items_paid_check check (paid_price_minor<=item_price_minor),
  constraint finance_payment_items_approved_check check (
    (approved_at is null) = (provider_transaction_status is distinct from 2))
);

create function public.t154_guard_payment_item() returns trigger
language plpgsql security definer set search_path='' as $$
declare i public.finance_payment_intents%rowtype; s public.finance_submerchants%rowtype;
begin
  if tg_op='DELETE' then raise exception 'T154 payment items are never deleted'; end if;
  if tg_op='INSERT' then
    select * into i from public.finance_payment_intents where id=new.intent_id;
    select * into s from public.finance_submerchants where id=new.initial_submerchant_id;
    if i.id is null or i.provider<>'iyzico' or i.environment<>new.environment
       or s.id is null or s.role<>'platform' or s.environment<>new.environment
    then raise exception 'T154 payment item scope mismatch'; end if;
    new.revision:=1; new.created_at:=clock_timestamp(); new.updated_at:=new.created_at;
    return new;
  end if;
  if new.id<>old.id or new.intent_id<>old.intent_id or new.service_request_id<>old.service_request_id
     or new.environment<>old.environment or new.payment_id<>old.payment_id
     or new.payment_transaction_id<>old.payment_transaction_id
     or new.item_price_minor<>old.item_price_minor
     or new.initial_submerchant_id<>old.initial_submerchant_id
     or new.initial_submerchant_price_minor<>old.initial_submerchant_price_minor
  then raise exception 'T154 payment item identity is immutable'; end if;
  -- the captured amount is set once (0 -> captured) and never moves
  if old.paid_price_minor<>0 and new.paid_price_minor<>old.paid_price_minor then
    raise exception 'T154 payment item paid amount is final'; end if;
  -- approval is terminal (iyzico 5223: an approved item cannot be updated)
  if old.provider_transaction_status=2 and new.provider_transaction_status is distinct from 2 then
    raise exception 'T154 approved payment item is final'; end if;
  new.revision:=old.revision+1; new.updated_at:=clock_timestamp(); new.created_at:=old.created_at;
  return new;
end $$;
create trigger finance_payment_items_guard before insert or update or delete
  on public.finance_payment_items for each row execute function public.t154_guard_payment_item();

-- 5. Central commission calculation (read-only, takes no locks => STABLE is safe) -------------------------------
create function public.finance_active_commission_policy(p_at timestamptz default clock_timestamp())
returns integer language sql stable security definer set search_path='' as $$
  select version from public.finance_commission_policies
  where effective_from<=p_at order by effective_from desc, version desc limit 1
$$;

create function public.finance_marketplace_split(p_total_minor bigint, p_policy_version integer)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare p public.finance_commission_policies%rowtype; tech bigint;
begin
  if p_total_minor is null or p_total_minor<=0 or p_total_minor>99999999999999 then
    raise exception 'T154 split amount invalid'; end if;
  select * into p from public.finance_commission_policies where version=p_policy_version;
  if p.version is null or p.rounding_rule<>'half_up_technician' then
    raise exception 'T154 commission policy unavailable'; end if;
  -- exact integer half-up; equals T100 round(total_minor*0.70) for technician_bps=7000
  tech:=(p_total_minor*p.technician_bps+5000)/10000;
  return jsonb_build_object('policyVersion',p.version,'technicianBps',p.technician_bps,
    'totalMinor',p_total_minor,'technicianMinor',tech,'platformMinor',p_total_minor-tech);
end $$;

-- 6. Payout assignments (who gets what for one item; immutable targets, revisioned) -----------------------------
create table public.finance_payout_assignments(
  id                        uuid primary key default gen_random_uuid(),
  item_id                   uuid not null references public.finance_payment_items(id) on delete no action,
  finalization_id           uuid not null references public.t100_finalizations(id) on delete no action,
  job_id                    uuid not null references public.service_jobs(id) on delete no action,
  technician_id             uuid not null references public.users(id) on delete no action,
  target_submerchant_id     uuid not null references public.finance_submerchants(id) on delete no action,
  policy_version            integer not null references public.finance_commission_policies(version) on delete no action,
  paid_minor                bigint not null check (paid_minor>0),
  technician_minor          bigint not null check (technician_minor>=0),
  platform_minor            bigint not null check (platform_minor>=0),
  submerchant_price_minor   bigint not null check (submerchant_price_minor>=0),
  state                     text not null default 'planned' check (state in
    ('planned','updating','updated','verified','approving','approved','blocked','failed','superseded')),
  assignment_revision       integer not null check (assignment_revision>0),
  update_operation_id       text check (update_operation_id is null or update_operation_id ~ '^[A-Za-z0-9:_-]{8,128}$'),
  verified_evidence_operation_id text check (verified_evidence_operation_id is null
                              or verified_evidence_operation_id ~ '^[A-Za-z0-9:_-]{8,128}$'),
  verified_at               timestamptz,
  approve_operation_id      text check (approve_operation_id is null or approve_operation_id ~ '^[A-Za-z0-9:_-]{8,128}$'),
  approved_at               timestamptz,
  block_code                text check (block_code is null or block_code ~ '^[a-z0-9_]{3,100}$'),
  created_at                timestamptz not null default clock_timestamp(),
  updated_at                timestamptz not null default clock_timestamp(),
  constraint finance_payout_split_check check (technician_minor+platform_minor=paid_minor),
  constraint finance_payout_item_revision_uq unique (item_id,assignment_revision),
  constraint finance_payout_verified_check check (
    state not in ('verified','approving','approved')
    or (verified_evidence_operation_id is not null and verified_at is not null)),
  constraint finance_payout_approved_check check ((state='approved')=(approved_at is not null)),
  constraint finance_payout_blocked_check check ((state in ('blocked','failed'))=(block_code is not null))
);
-- At most one live assignment per item; history rows are 'superseded' or 'failed'.
create unique index finance_payout_one_live_uq on public.finance_payout_assignments(item_id)
  where state not in ('superseded','failed');

create function public.t154_guard_payout_assignment() returns trigger
language plpgsql security definer set search_path='' as $$
declare it public.finance_payment_items%rowtype; f public.t100_finalizations%rowtype;
  j public.service_jobs%rowtype; s public.finance_submerchants%rowtype; split jsonb;
begin
  if tg_op='DELETE' then raise exception 'T154 payout assignments are never deleted'; end if;
  if tg_op='INSERT' then
    select * into it from public.finance_payment_items where id=new.item_id;
    select * into f  from public.t100_finalizations where id=new.finalization_id;
    select * into j  from public.service_jobs where id=new.job_id;
    select * into s  from public.finance_submerchants where id=new.target_submerchant_id;
    -- the target is the finalized job's technician; never the platform, never another environment
    if it.id is null or f.id is null or j.id is null or s.id is null
       or f.service_request_id<>it.service_request_id or f.job_id is distinct from new.job_id
       or j.service_request_id<>it.service_request_id or j.technician_id is distinct from new.technician_id
       or s.role<>'technician' or s.user_id<>new.technician_id or s.environment<>it.environment
    then raise exception 'T154 payout assignment scope mismatch'; end if;
    -- amounts: only after capture, equal to the captured amount, split by the central policy
    split:=public.finance_marketplace_split(new.paid_minor,new.policy_version);
    if it.paid_price_minor<=0 or new.paid_minor<>it.paid_price_minor
       or new.technician_minor<>(split->>'technicianMinor')::bigint
       or new.platform_minor<>(split->>'platformMinor')::bigint
    then raise exception 'T154 payout assignment amount mismatch'; end if;
    if new.state<>'planned' then raise exception 'T154 payout assignment must start planned'; end if;
    new.created_at:=clock_timestamp(); new.updated_at:=new.created_at;
    return new;
  end if;
  if new.id<>old.id or new.item_id<>old.item_id or new.finalization_id<>old.finalization_id
     or new.job_id<>old.job_id or new.technician_id<>old.technician_id
     or new.target_submerchant_id<>old.target_submerchant_id or new.policy_version<>old.policy_version
     or new.paid_minor<>old.paid_minor or new.technician_minor<>old.technician_minor
     or new.platform_minor<>old.platform_minor or new.submerchant_price_minor<>old.submerchant_price_minor
     or new.assignment_revision<>old.assignment_revision
  then raise exception 'T154 payout assignment target and amounts are immutable; supersede instead'; end if;
  if old.state='approved' then raise exception 'T154 approved payout assignment is final'; end if;
  -- forward-only state machine
  if not (old.state=new.state
     or (old.state,new.state) in (('planned','updating'),('updating','updated'),('updating','failed'),
        ('updated','updating'),('updated','verified'),('updated','blocked'),('verified','approving'),
        ('approving','approved'),('approving','blocked'),('approving','failed'),
        ('planned','superseded'),('updating','superseded'),('updated','superseded'),
        ('verified','superseded'),('blocked','superseded')))
  then raise exception 'T154 payout assignment transition % -> % refused',old.state,new.state; end if;
  new.updated_at:=clock_timestamp(); new.created_at:=old.created_at;
  return new;
end $$;
create trigger finance_payout_assignments_guard before insert or update or delete
  on public.finance_payout_assignments for each row execute function public.t154_guard_payout_assignment();

-- 7. Privileges: same pattern as finance_* / t100_* -------------------------------------------------------------
alter table public.finance_commission_policies enable row level security;
alter table public.finance_submerchants        enable row level security;
alter table public.finance_payment_items       enable row level security;
alter table public.finance_payout_assignments  enable row level security;
revoke all on public.finance_commission_policies,public.finance_submerchants,
  public.finance_payment_items,public.finance_payout_assignments
  from public,anon,authenticated,service_role;
grant select on public.finance_commission_policies,public.finance_submerchants,
  public.finance_payment_items,public.finance_payout_assignments to service_role;

revoke all on function public.t154_guard_submerchant(),public.t154_guard_payment_item(),
  public.t154_guard_payout_assignment() from public,anon,authenticated,service_role;
revoke all on function public.finance_active_commission_policy(timestamptz),
  public.finance_marketplace_split(bigint,integer) from public,anon,authenticated;
grant execute on function public.finance_active_commission_policy(timestamptz),
  public.finance_marketplace_split(bigint,integer) to service_role;

-- 8. Self-check (raises on residue) -----------------------------------------------------------------------------
do $$
begin
  if (select merchant_model from public.finance_runtime_config where id=1) is distinct from 'standard' then
    raise exception 'T154 A1 self-check: runtime must stay standard'; end if;
  if exists(select 1 from public.finance_submerchants) or exists(select 1 from public.finance_payment_items)
     or exists(select 1 from public.finance_payout_assignments)
     or (select count(*) from public.finance_commission_policies)<>1 then
    raise exception 'T154 A1 self-check: unexpected rows'; end if;
  if (public.finance_marketplace_split(100,1)->>'technicianMinor')::bigint<>70
     or (public.finance_marketplace_split(5,1)->>'technicianMinor')::bigint<>4
     or public.finance_active_commission_policy('2026-12-12 12:00:00+03') is distinct from 1 then
    raise exception 'T154 A1 self-check: commission mismatch'; end if;
  if has_table_privilege('anon','public.finance_submerchants','SELECT')
     or has_table_privilege('authenticated','public.finance_payout_assignments','SELECT')
     or has_table_privilege('service_role','public.finance_payment_items','INSERT')
     or has_function_privilege('anon','public.finance_marketplace_split(bigint,integer)','EXECUTE') then
    raise exception 'T154 A1 self-check: privilege residue'; end if;
end $$;

commit;
