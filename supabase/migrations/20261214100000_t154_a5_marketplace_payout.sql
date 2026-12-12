-- T154 A5 — iyzico marketplace payout: item registration, assignment, item_update -> item_retrieve -> item_approve,
-- a durable lease queue, the database approval gate (plan §2.5), the 24 h payout hold and the merchant-model lock.
--
-- Binding decisions: main service 70 % technician / 30 % HizmetPey, integer kuruş, half_up_technician; approved
-- additional cost 100 % technician / 0 % HizmetPey; iyzico fees are borne by HizmetPey (never deducted here);
-- approval no earlier than 24 h after the verified service completion; an open customer complaint alone does not
-- block approval (complaint tables are never read); a financial dispute, a wrong technician, a wrong amount or an
-- unverifiable provider result does.
--
-- Design notes:
-- * Provider calls of the marketplace are recorded in a NEW ledger (finance_marketplace_operations). The standard
--   finance_iyzico_operations ledger, its constraints and its claim chain (T145 fence) are not changed: its
--   'succeeded'/'declined' states require a response signature, while item_update / item_approve answers are unsigned
--   and become final only through a later signed item_retrieve.
-- * Raw sub-merchant keys are never stored in the new ledger; only sha256 hex digests.
-- * Every write path is a service_role SECURITY DEFINER RPC. anon/authenticated get nothing.
-- * The merchant-model switch is refused while any finance work is in progress, and every switch is recorded, so the
--   model under which a payment was created is always known (t154_merchant_model_at).
-- * Changed A1 objects: finance_payment_items gets `purpose` and a purpose-aware initial-price check (replacing the
--   A1 "= 0" check); the A1 guard functions t154_guard_payment_item / t154_guard_payout_assignment are replaced;
--   finance_payout_assignments gets queue/hold columns. The rollback restores the A1 text verbatim.
-- NOT applied to any hosted database by this change; Hosted TEST apply needs its own approval.
begin;

do $$ begin
  if to_regclass('public.finance_payout_assignments') is null or to_regclass('public.finance_payment_items') is null
     or to_regprocedure('public.t154_guard_payout_target_eligible()') is null
     or to_regprocedure('public.t154_submerchant_eligibility(text,uuid)') is null
     or to_regclass('public.finance_iyzico_operations') is null
     or to_regclass('public.finance_reconciliation_issues') is null
     or to_regclass('public.service_additional_cost_requests') is null
  then raise exception 'T154 A5 requires T154 A1 and A3'; end if;
  if to_regclass('public.finance_marketplace_operations') is not null
     or to_regclass('public.finance_merchant_model_history') is not null
  then raise exception 'T154 A5 objects already exist'; end if;
  if (select merchant_model from public.finance_runtime_config where id=1) is distinct from 'standard'
     or exists(select 1 from public.finance_payment_items) or exists(select 1 from public.finance_payout_assignments)
  then raise exception 'T154 A5 needs merchant_model=standard and empty A1 payout tables'; end if;
end $$;

-- 1. Helpers -------------------------------------------------------------------------------------------------------
create function public.t154_key_sha256(p_key text) returns text
language sql immutable set search_path='' as $$
  select case when p_key is null then null else encode(pg_catalog.sha256(pg_catalog.convert_to(p_key,'UTF8')),'hex') end
$$;

-- Additional cost: 100 % technician (binding decision). Main service: the central A1 policy split.
create function public.finance_marketplace_split_for(p_total_minor bigint,p_policy_version integer,p_purpose text)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare p public.finance_commission_policies%rowtype;
begin
  if p_purpose='service' then return public.finance_marketplace_split(p_total_minor,p_policy_version); end if;
  if p_purpose<>'additional' then raise exception 'T154 split purpose invalid'; end if;
  if p_total_minor is null or p_total_minor<=0 or p_total_minor>99999999999999 then
    raise exception 'T154 split amount invalid'; end if;
  select * into p from public.finance_commission_policies where version=p_policy_version;
  if p.version is null then raise exception 'T154 commission policy unavailable'; end if;
  return jsonb_build_object('policyVersion',p.version,'technicianBps',10000,'totalMinor',p_total_minor,
    'technicianMinor',p_total_minor,'platformMinor',0);
end $$;

-- iyzico scales subMerchantPrice by paidPrice/price (T153). The written price is the inverse-scaled technician share,
-- rounded half up; the signed item_retrieve must then show a payout equal to technician_minor, otherwise approval is
-- blocked (plan §8.1). Full capture: price = paid, so the written price is the technician share itself.
create function public.t154_submerchant_price_for(p_technician_minor bigint,p_price_minor bigint,p_paid_minor bigint)
returns bigint language plpgsql immutable set search_path='' as $$
declare v bigint;
begin
  if p_technician_minor is null or p_price_minor is null or p_paid_minor is null or p_technician_minor<0
     or p_paid_minor<=0 or p_price_minor<p_paid_minor or p_technician_minor>p_paid_minor
  then raise exception 'T154 sub-merchant price input invalid'; end if;
  if p_paid_minor=p_price_minor then return p_technician_minor; end if;
  v:=(p_technician_minor*p_price_minor*2+p_paid_minor)/(2*p_paid_minor);
  if v>p_price_minor then raise exception 'T154 sub-merchant price exceeds item price'; end if;
  return v;
end $$;

-- 2. Merchant-model history and switch lock ------------------------------------------------------------------------
create table public.finance_merchant_model_history(
  id             bigint generated always as identity primary key,
  merchant_model text not null check (merchant_model in ('standard','marketplace')),
  previous_model text not null check (previous_model in ('standard','marketplace')),
  changed_at     timestamptz not null default clock_timestamp()
);
create trigger finance_merchant_model_history_append_only before update or delete
  on public.finance_merchant_model_history for each row execute function public.finance_audit_rows_append_only();

-- No history row = the A1 default ('standard') has never been switched.
create function public.t154_merchant_model_at(p_at timestamptz) returns text
language sql stable security definer set search_path='' as $$
  select coalesce((select h.merchant_model from public.finance_merchant_model_history h
    where h.changed_at<=p_at order by h.changed_at desc, h.id desc limit 1),'standard')
$$;

-- Reason code while any finance work is open, null when a model switch is safe.
create function public.t154_finance_work_in_progress() returns text
language plpgsql stable security definer set search_path='' as $$
begin
  if exists(select 1 from public.finance_payment_intents
            where status in ('pending_authorization','authorized','capture_failed','requires_review'))
  then return 'payment_in_progress'; end if;
  if exists(select 1 from public.finance_iyzico_operations where state in ('in_flight','unknown'))
  then return 'provider_operation_unresolved'; end if;
  -- an unsigned item_retrieve changes nothing at the provider: only in-flight reads and unresolved mutations count
  if exists(select 1 from public.finance_marketplace_operations where state='in_flight'
            or (operation<>'item_retrieve' and state in ('unknown','accepted')))
  then return 'marketplace_operation_unresolved'; end if;
  if exists(select 1 from public.t100_finalizations where state in ('pending','running','unknown'))
  then return 'finalization_in_progress'; end if;
  if exists(select 1 from public.finance_payout_assignments
            where state not in ('approved','superseded','failed'))
  then return 'payout_in_progress'; end if;
  if exists(select 1 from public.finance_payment_items it where it.provider_transaction_status is distinct from 2
            and not exists(select 1 from public.finance_payout_assignments a where a.item_id=it.id and a.state='approved'))
  then return 'payout_pending'; end if;
  if exists(select 1 from public.finance_payment_intents i
            where i.provider='iyzico' and i.status='captured'
              and public.t154_merchant_model_at(i.created_at)='marketplace'
              and not exists(select 1 from public.finance_payment_items it where it.intent_id=i.id))
  then return 'payout_not_registered'; end if;
  return null;
end $$;

create function public.t154_guard_merchant_model_change() returns trigger
language plpgsql security definer set search_path='' as $$
declare reason text;
begin
  reason:=public.t154_finance_work_in_progress();
  if reason is not null then
    raise exception 'T154 merchant model change refused: %',reason using errcode='55000'; end if;
  insert into public.finance_merchant_model_history(merchant_model,previous_model)
    values(new.merchant_model,old.merchant_model);
  return new;
end $$;
create trigger finance_runtime_config_merchant_model_lock before update of merchant_model
  on public.finance_runtime_config for each row when (old.merchant_model is distinct from new.merchant_model)
  execute function public.t154_guard_merchant_model_change();

-- 3. Payment items: purpose ----------------------------------------------------------------------------------------
-- service    = initial PRE_AUTH item, platform sub-merchant, initial share 0 (A1 rule, unchanged)
-- additional = T143 direct AUTH item, bound to the requesting technician at 100 % of the item price (A4)
alter table public.finance_payment_items
  add column purpose text not null default 'service' check (purpose in ('service','additional'));
alter table public.finance_payment_items drop constraint finance_payment_items_initial_submerchant_price_minor_check;
alter table public.finance_payment_items add constraint finance_payment_items_initial_price_check check (
  (purpose='service' and initial_submerchant_price_minor=0)
  or (purpose='additional' and initial_submerchant_price_minor=item_price_minor));

create or replace function public.t154_guard_payment_item() returns trigger
language plpgsql security definer set search_path='' as $$
declare i public.finance_payment_intents%rowtype; s public.finance_submerchants%rowtype;
  c public.service_additional_cost_requests%rowtype;
begin
  if tg_op='DELETE' then raise exception 'T154 payment items are never deleted'; end if;
  if tg_op='INSERT' then
    select * into i from public.finance_payment_intents where id=new.intent_id;
    select * into s from public.finance_submerchants where id=new.initial_submerchant_id;
    if i.id is null or i.provider<>'iyzico' or i.environment<>new.environment
       or s.id is null or s.environment<>new.environment
    then raise exception 'T154 payment item scope mismatch'; end if;
    if new.purpose='service' then
      if i.purpose<>'initial' or s.role<>'platform' then raise exception 'T154 payment item scope mismatch'; end if;
    else
      select * into c from public.service_additional_cost_requests where id=i.additional_cost_id;
      if i.purpose<>'additional' or c.id is null or s.role<>'technician' or s.user_id is distinct from c.technician_id
      then raise exception 'T154 payment item scope mismatch'; end if;
    end if;
    new.revision:=1; new.created_at:=clock_timestamp(); new.updated_at:=new.created_at;
    return new;
  end if;
  if new.id<>old.id or new.intent_id<>old.intent_id or new.service_request_id<>old.service_request_id
     or new.environment<>old.environment or new.payment_id<>old.payment_id
     or new.payment_transaction_id<>old.payment_transaction_id
     or new.item_price_minor<>old.item_price_minor
     or new.initial_submerchant_id<>old.initial_submerchant_id
     or new.initial_submerchant_price_minor<>old.initial_submerchant_price_minor
     or new.purpose<>old.purpose
  then raise exception 'T154 payment item identity is immutable'; end if;
  if old.paid_price_minor<>0 and new.paid_price_minor<>old.paid_price_minor then
    raise exception 'T154 payment item paid amount is final'; end if;
  if old.provider_transaction_status=2 and new.provider_transaction_status is distinct from 2 then
    raise exception 'T154 approved payment item is final'; end if;
  new.revision:=old.revision+1; new.updated_at:=clock_timestamp(); new.created_at:=old.created_at;
  return new;
end $$;

-- 4. Payout assignments: purpose-aware split, 24 h hold, queue lease -------------------------------------------------
alter table public.finance_payout_assignments
  add column service_completed_at timestamptz,
  add column approve_not_before   timestamptz,
  add column next_attempt_at      timestamptz not null default clock_timestamp(),
  add column attempt_count        integer not null default 0 check (attempt_count>=0),
  add column lease_token          uuid,
  add column lease_expires_at     timestamptz,
  add column last_error_code      text check (last_error_code is null or last_error_code ~ '^[a-z0-9_]{3,100}$'),
  add constraint finance_payout_hold_check check (
    service_completed_at is not null and approve_not_before=service_completed_at+interval '24 hours'),
  add constraint finance_payout_lease_check check ((lease_token is null)=(lease_expires_at is null));
create index finance_payout_queue_idx on public.finance_payout_assignments(next_attempt_at)
  where state in ('planned','updating','updated','verified','approving');

create or replace function public.t154_guard_payout_assignment() returns trigger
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
    if it.id is null or f.id is null or j.id is null or s.id is null
       or f.service_request_id<>it.service_request_id or f.job_id is distinct from new.job_id
       or j.service_request_id<>it.service_request_id or j.technician_id is distinct from new.technician_id
       or s.role<>'technician' or s.user_id<>new.technician_id or s.environment<>it.environment
    then raise exception 'T154 payout assignment scope mismatch'; end if;
    split:=public.finance_marketplace_split_for(new.paid_minor,new.policy_version,it.purpose);
    if it.paid_price_minor<=0 or new.paid_minor<>it.paid_price_minor
       or new.technician_minor<>(split->>'technicianMinor')::bigint
       or new.platform_minor<>(split->>'platformMinor')::bigint
       or new.submerchant_price_minor<>public.t154_submerchant_price_for(new.technician_minor,it.item_price_minor,it.paid_price_minor)
    then raise exception 'T154 payout assignment amount mismatch'; end if;
    -- 24 h hold starts at the verified completion of the finalized job (database clock, never client input)
    if j.status<>'completed' or j.completed_at is null then raise exception 'T154 payout job is not completed'; end if;
    new.service_completed_at:=j.completed_at; new.approve_not_before:=j.completed_at+interval '24 hours';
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
     or new.service_completed_at is distinct from old.service_completed_at
     or new.approve_not_before is distinct from old.approve_not_before
  then raise exception 'T154 payout assignment target and amounts are immutable; supersede instead'; end if;
  if old.state='approved' and (new.state<>'approved' or new.lease_token is not null) then
    raise exception 'T154 approved payout assignment is final'; end if;
  if not (old.state=new.state
     or (old.state,new.state) in (('planned','updating'),('planned','updated'),('planned','blocked'),
        ('updating','updated'),('updating','failed'),('updating','blocked'),
        ('updated','updating'),('updated','verified'),('updated','blocked'),
        ('verified','approving'),('verified','blocked'),
        ('approving','approved'),('approving','blocked'),('approving','failed'),
        ('planned','superseded'),('updating','superseded'),('updated','superseded'),
        ('verified','superseded'),('blocked','superseded')))
  then raise exception 'T154 payout assignment transition % -> % refused',old.state,new.state; end if;
  new.updated_at:=clock_timestamp(); new.created_at:=old.created_at;
  return new;
end $$;

-- 5. Marketplace operation ledger (D5 equivalent; separate from finance_iyzico_operations) -------------------------
create table public.finance_marketplace_operations(
  id                     uuid primary key default gen_random_uuid(),
  intent_id              uuid not null references public.finance_payment_intents(id) on delete no action,
  item_id                uuid references public.finance_payment_items(id) on delete no action,
  assignment_id          uuid references public.finance_payout_assignments(id) on delete no action,
  environment            text not null check (environment='sandbox'),
  operation              text not null check (operation in ('item_update','item_retrieve','item_approve')),
  operation_id           text not null check (operation_id ~ '^[A-Za-z0-9:_-]{8,128}$'),
  business_operation_key text not null check (business_operation_key ~ '^[A-Za-z0-9:_-]{8,200}$'),
  conversation_id        text not null check (conversation_id ~ '^[A-Za-z0-9:_-]{8,128}$'),
  fingerprint            text not null check (fingerprint ~ '^[0-9a-f]{64}$'),
  assignment_revision    integer check (assignment_revision>0),
  attempt                integer not null check (attempt>0),
  target_key_sha256      text check (target_key_sha256 ~ '^[0-9a-f]{64}$'),
  submerchant_price_minor bigint check (submerchant_price_minor>=0),
  payout_minor           bigint check (payout_minor>=0),
  -- in_flight: claimed; accepted: unsigned success (needs a signed retrieve); not_applied: a signed retrieve proved the
  -- mutation did not land; succeeded: signed retrieve evidence (retrieve) or proven by one (mutations).
  state                  text not null check (state in ('in_flight','accepted','succeeded','declined','not_applied','unknown')),
  claim_token            uuid,
  lease_expires_at       timestamptz not null,
  signature_verified     boolean not null default false,
  observed_payment_transaction_id text check (observed_payment_transaction_id is null
                           or length(observed_payment_transaction_id) between 1 and 200),
  observed_key_sha256    text check (observed_key_sha256 ~ '^[0-9a-f]{64}$'),
  observed_price_minor   bigint check (observed_price_minor>=0),
  observed_paid_minor    bigint check (observed_paid_minor>=0),
  observed_submerchant_price_minor bigint check (observed_submerchant_price_minor>=0),
  observed_payout_minor  bigint check (observed_payout_minor>=0),
  observed_transaction_status smallint check (observed_transaction_status in (-1,0,1,2)),
  observed_phase         text check (observed_phase in ('AUTH','PRE_AUTH','POST_AUTH')),
  resolution_evidence_operation_id text,
  error_code             text check (error_code is null or error_code ~ '^[A-Za-z0-9:_-]{1,100}$'),
  revision               integer not null default 1 check (revision>0),
  created_at             timestamptz not null default clock_timestamp(),
  updated_at             timestamptz not null default clock_timestamp(),
  constraint finance_marketplace_ops_operation_id_uq unique (environment,operation_id),
  constraint finance_marketplace_ops_business_key_uq unique (environment,operation,business_operation_key),
  constraint finance_marketplace_ops_conversation_uq unique (environment,conversation_id),
  constraint finance_marketplace_ops_claim_check check ((state='in_flight')=(claim_token is not null)),
  constraint finance_marketplace_ops_scope_check check (
    (operation='item_retrieve') or (item_id is not null and assignment_id is not null and assignment_revision is not null
      and target_key_sha256 is not null and submerchant_price_minor is not null and payout_minor is not null)),
  constraint finance_marketplace_ops_evidence_check check (
    operation<>'item_retrieve' or state<>'succeeded' or (signature_verified and observed_payment_transaction_id is not null
      and observed_transaction_status is not null and observed_phase is not null and observed_price_minor is not null
      and observed_paid_minor is not null)),
  constraint finance_marketplace_ops_mutation_states_check check (
    operation='item_retrieve' or state<>'succeeded' or resolution_evidence_operation_id is not null)
);
create index finance_marketplace_ops_assignment_idx on public.finance_marketplace_operations(assignment_id,operation,created_at desc);
create index finance_marketplace_ops_intent_idx on public.finance_marketplace_operations(intent_id,created_at desc);
create unique index finance_marketplace_ops_one_in_flight_uq on public.finance_marketplace_operations(assignment_id,operation)
  where state='in_flight' and assignment_id is not null;

create function public.t154_guard_marketplace_operation() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if tg_op='DELETE' then raise exception 'T154 marketplace operations are never deleted'; end if;
  if tg_op='INSERT' then
    if new.state<>'in_flight' then raise exception 'T154 marketplace operation must start in_flight'; end if;
    new.revision:=1; new.created_at:=clock_timestamp(); new.updated_at:=new.created_at; return new;
  end if;
  if new.id<>old.id or new.intent_id<>old.intent_id or new.item_id is distinct from old.item_id
     or new.assignment_id is distinct from old.assignment_id or new.environment<>old.environment
     or new.operation<>old.operation or new.operation_id<>old.operation_id
     or new.business_operation_key<>old.business_operation_key or new.conversation_id<>old.conversation_id
     or new.fingerprint<>old.fingerprint or new.assignment_revision is distinct from old.assignment_revision
     or new.attempt<>old.attempt or new.target_key_sha256 is distinct from old.target_key_sha256
     or new.submerchant_price_minor is distinct from old.submerchant_price_minor
     or new.payout_minor is distinct from old.payout_minor
  then raise exception 'T154 marketplace operation identity is immutable'; end if;
  if old.state in ('succeeded','declined','not_applied') then
    raise exception 'T154 marketplace operation % is final',old.state; end if;
  if not (old.state=new.state or (old.state,new.state) in (
       ('in_flight','accepted'),('in_flight','succeeded'),('in_flight','declined'),('in_flight','unknown'),
       ('accepted','succeeded'),('accepted','not_applied'),('accepted','unknown'),
       ('unknown','succeeded'),('unknown','not_applied')))
  then raise exception 'T154 marketplace operation transition % -> % refused',old.state,new.state; end if;
  if old.state<>'in_flight' and old.observed_payment_transaction_id is not null
     and new.observed_payment_transaction_id is distinct from old.observed_payment_transaction_id
  then raise exception 'T154 marketplace evidence is immutable'; end if;
  new.revision:=old.revision+1; new.updated_at:=clock_timestamp(); new.created_at:=old.created_at;
  return new;
end $$;
create trigger finance_marketplace_operations_guard before insert or update or delete
  on public.finance_marketplace_operations for each row execute function public.t154_guard_marketplace_operation();

-- 6. Internal helpers -----------------------------------------------------------------------------------------------
create function public.t154_payout_runtime_ready() returns boolean
language sql stable security definer set search_path='' as $$
  select exists(select 1 from public.finance_runtime_config c where c.id=1 and c.merchant_model='marketplace'
    and c.provider='iyzico' and c.environment='sandbox' and c.iyzico_sandbox_enabled)
$$;

create function public.t154_payout_open_issue(p_intent_id uuid,p_code text,p_detail jsonb) returns void
language plpgsql security definer set search_path='' as $$
declare r uuid;
begin
  select service_request_id into r from public.finance_payment_intents where id=p_intent_id;
  insert into public.finance_reconciliation_issues(service_request_id,intent_id,code,detail)
    values(r,p_intent_id,p_code,coalesce(p_detail,'{}'::jsonb))
    on conflict (intent_id,code) where status='open' do nothing;
end $$;

-- Blocks a live assignment and opens a reconciliation issue in the same transaction.
create function public.t154_payout_block(p_assignment_id uuid,p_code text) returns void
language plpgsql security definer set search_path='' as $$
declare a public.finance_payout_assignments%rowtype; it public.finance_payment_items%rowtype;
begin
  select * into a from public.finance_payout_assignments where id=p_assignment_id for update;
  select * into it from public.finance_payment_items where id=a.item_id;
  if a.state not in ('approved','blocked','failed','superseded') then
    update public.finance_payout_assignments set state='blocked',block_code=p_code,lease_token=null,lease_expires_at=null,
      last_error_code=p_code where id=a.id;
  end if;
  perform public.t154_payout_open_issue(it.intent_id,p_code,jsonb_build_object('assignmentId',a.id,
    'assignmentRevision',a.assignment_revision));
end $$;

-- Plan §2.5 approval gate. Returns null when every condition holds, otherwise a stable reason code.
-- Never reads complaint tables (an open customer complaint alone does not block approval).
create function public.t154_payout_approve_gate(p_assignment_id uuid,p_target_key_sha256 text,
  p_submerchant_price_minor bigint,p_payout_minor bigint,p_assignment_revision integer) returns text
language plpgsql stable security definer set search_path='' as $$
declare a public.finance_payout_assignments%rowtype; it public.finance_payment_items%rowtype;
  i public.finance_payment_intents%rowtype; f public.t100_finalizations%rowtype; j public.service_jobs%rowtype;
  s public.finance_submerchants%rowtype; ev public.finance_marketplace_operations%rowtype; last_update timestamptz;
  now_ts timestamptz:=clock_timestamp();
begin
  select * into a from public.finance_payout_assignments where id=p_assignment_id;
  select * into it from public.finance_payment_items where id=a.item_id;
  select * into i from public.finance_payment_intents where id=it.intent_id;
  select * into f from public.t100_finalizations where id=a.finalization_id;
  select * into j from public.service_jobs where id=a.job_id;
  select * into s from public.finance_submerchants where id=a.target_submerchant_id;
  if not public.t154_payout_runtime_ready() then return 'marketplace_disabled'; end if;
  if a.id is null or a.state not in ('verified','approving') or a.assignment_revision<>p_assignment_revision
  then return 'assignment_not_verified'; end if;
  -- the target comes from the finalized job: finalization -> job -> technician -> active sub-merchant
  if f.id is null or f.action<>'distribute' or f.state<>'verified' or f.job_id is distinct from a.job_id
     or f.service_request_id<>it.service_request_id then return 'finalization_not_verified'; end if;
  if j.id is null or j.status<>'completed' or j.completed_at is null or j.technician_id is distinct from a.technician_id
     or exists(select 1 from public.service_jobs n where n.service_request_id=j.service_request_id and n.id<>j.id
               and n.status<>'cancelled' and n.created_at>j.created_at)
  then return 'wrong_technician'; end if;
  if s.id is null or s.role<>'technician' or s.status<>'active' or s.submerchant_key is null or s.last_verified_at is null
     or s.user_id is distinct from a.technician_id or s.environment<>it.environment
     or not public.stage10_active_role(s.user_id,'technician') then return 'target_not_eligible'; end if;
  if public.t154_key_sha256(s.submerchant_key) is distinct from p_target_key_sha256 then return 'wrong_technician'; end if;
  if exists(select 1 from public.finance_submerchants p where p.role='platform'
            and public.t154_key_sha256(p.submerchant_key)=p_target_key_sha256) then return 'platform_target_refused'; end if;
  if p_payout_minor is distinct from a.technician_minor or p_submerchant_price_minor is distinct from a.submerchant_price_minor
  then return 'wrong_amount'; end if;
  -- 24 h hold, database clock
  if now_ts<a.approve_not_before then return 'payout_hold_24h'; end if;
  -- payment financially settled under the marketplace model
  if i.id is null or i.provider<>'iyzico' or i.environment<>'sandbox'
     or public.t154_merchant_model_at(i.created_at)<>'marketplace' then return 'payment_not_marketplace'; end if;
  if i.status in ('partially_refunded','refunded')
     or exists(select 1 from public.finance_iyzico_operations o where o.intent_id=i.id and o.operation='refund')
  then return 'marketplace_refund_review'; end if;
  if i.status<>'captured' or i.captured_amount<=0 or not exists(select 1 from public.finance_iyzico_operations o
       where o.intent_id=i.id and o.state='succeeded' and o.signature_verified
         and o.operation=(case when it.purpose='service' then 'capture' else 'direct_charge' end))
  then return 'payment_not_captured'; end if;
  if exists(select 1 from public.finance_iyzico_operations o where o.intent_id=i.id and o.state in ('in_flight','unknown'))
  then return 'provider_operation_unresolved'; end if;
  if exists(select 1 from public.finance_reconciliation_issues r where r.intent_id=i.id and r.status='open')
  then return 'financial_dispute_open'; end if;
  if exists(select 1 from public.service_additional_cost_requests c where c.service_request_id=it.service_request_id
            and (c.status in ('pending_admin','pending_customer')
                 or (c.status='customer_accepted' and not exists(select 1 from public.finance_payment_intents x
                      where x.additional_cost_id=c.id and x.status='captured'))))
     or exists(select 1 from public.finance_payment_intents x where x.service_request_id=it.service_request_id
            and x.purpose='additional' and x.status in ('pending_authorization','authorized','capture_failed','requires_review'))
  then return 'additional_cost_undecided'; end if;
  if exists(select 1 from public.finance_marketplace_operations o where o.assignment_id=a.id
            and (o.state='in_flight' or (o.operation<>'item_retrieve' and o.state in ('unknown','accepted'))))
  then return 'marketplace_operation_unresolved'; end if;
  -- fresh signed evidence of this assignment, newer than its last item_update, matching target and amounts
  select max(created_at) into last_update from public.finance_marketplace_operations
    where assignment_id=a.id and operation='item_update';
  select * into ev from public.finance_marketplace_operations where assignment_id=a.id and operation='item_retrieve'
    and state='succeeded' order by created_at desc, id desc limit 1;
  if ev.id is null or not ev.signature_verified or ev.operation_id is distinct from a.verified_evidence_operation_id
  then return 'evidence_missing'; end if;
  if last_update is not null and ev.created_at<=last_update then return 'evidence_missing'; end if;
  if now_ts-ev.updated_at>interval '10 minutes' then return 'evidence_stale'; end if;
  if ev.observed_payment_transaction_id is distinct from it.payment_transaction_id
     or ev.observed_key_sha256 is distinct from p_target_key_sha256
     or ev.observed_submerchant_price_minor is distinct from a.submerchant_price_minor
     or ev.observed_payout_minor is distinct from a.technician_minor
     or ev.observed_transaction_status is distinct from 1
     or ev.observed_phase not in ('AUTH','POST_AUTH') then return 'evidence_mismatch'; end if;
  return null;
end $$;

-- 7. Queue RPCs (service_role) ----------------------------------------------------------------------------------------
-- Captured marketplace payments whose finalization is distribute+verified and which have no item row yet.
create function public.t154_payout_candidates(p_limit integer) returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
  if not public.t154_payout_runtime_ready() then return '[]'::jsonb; end if;
  return coalesce((select jsonb_agg(x) from (
    select jsonb_build_object('intentId',i.id,'purpose',case when i.purpose='initial' then 'service' else 'additional' end,
      'serviceRequestId',i.service_request_id,'paymentId',i.provider_reference,'basketId',o.basket_id,
      'authorizationAmount',to_char(i.authorized_amount,'FM999999999990.00'),
      'capturedAmount',to_char(i.captured_amount,'FM999999999990.00')) as x
    from public.finance_payment_intents i
    join public.t100_finalizations f on f.service_request_id=i.service_request_id and f.action='distribute' and f.state='verified'
    join lateral (select o.basket_id from public.finance_iyzico_operations o where o.intent_id=i.id and o.state='succeeded'
      and o.signature_verified and o.operation=(case when i.purpose='initial' then 'capture' else 'direct_charge' end)
      order by o.created_at desc limit 1) o on true
    where i.provider='iyzico' and i.environment='sandbox' and i.status='captured' and i.provider_reference is not null
      and public.t154_merchant_model_at(i.created_at)='marketplace'
      and not exists(select 1 from public.finance_payment_items it where it.intent_id=i.id)
    order by i.created_at limit greatest(1,least(coalesce(p_limit,10),50))) q),'[]'::jsonb);
end $$;

-- Claims an item_retrieve (read-only provider call). Before registration only the intent is known.
create function public.t154_payout_claim_retrieve(p_intent_id uuid,p_assignment_id uuid,p_lease_token uuid,
  p_fingerprint text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare a public.finance_payout_assignments%rowtype; it public.finance_payment_items%rowtype; n integer;
  op public.finance_marketplace_operations%rowtype; scope text;
begin
  if not public.t154_payout_runtime_ready() then raise exception 'T154 marketplace disabled'; end if;
  if p_assignment_id is not null then
    select * into a from public.finance_payout_assignments where id=p_assignment_id for update;
    select * into it from public.finance_payment_items where id=a.item_id;
    if a.id is null or it.intent_id<>p_intent_id or a.lease_token is distinct from p_lease_token
       or a.lease_expires_at<clock_timestamp() then raise exception 'T154 payout lease lost'; end if;
    scope:=a.id::text;
  else
    perform 1 from public.finance_payment_intents where id=p_intent_id for update;
    if not found then raise exception 'T154 payout intent missing'; end if;
    if exists(select 1 from public.finance_payment_items where intent_id=p_intent_id) then
      raise exception 'T154 payout item already registered'; end if;
    scope:=p_intent_id::text;
  end if;
  select count(*)+1 into n from public.finance_marketplace_operations where intent_id=p_intent_id
    and operation='item_retrieve' and assignment_id is not distinct from p_assignment_id;
  insert into public.finance_marketplace_operations(intent_id,item_id,assignment_id,environment,operation,operation_id,
    business_operation_key,conversation_id,fingerprint,assignment_revision,attempt,state,claim_token,lease_expires_at)
  values(p_intent_id,it.id,a.id,'sandbox','item_retrieve','t154r-'||scope||'-'||n,'t154:item_retrieve:'||scope||':'||n,
    't154cr-'||scope||'-'||n,p_fingerprint,a.assignment_revision,n,'in_flight',gen_random_uuid(),clock_timestamp()+interval '2 minutes')
  returning * into op;
  return jsonb_build_object('operationId',op.operation_id,'businessOperationKey',op.business_operation_key,
    'conversationId',op.conversation_id,'claimToken',op.claim_token,'attempt',op.attempt);
end $$;

-- Records a signed item_retrieve (or its failure) and applies its effect to the assignment.
create function public.t154_payout_finalize_retrieve(p_operation_id text,p_claim_token uuid,p_signed boolean,
  p_error_code text,p_payment_transaction_id text,p_key_sha256 text,p_price_minor bigint,p_paid_minor bigint,
  p_submerchant_price_minor bigint,p_payout_minor bigint,p_transaction_status smallint,p_phase text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare op public.finance_marketplace_operations%rowtype; a public.finance_payout_assignments%rowtype;
  it public.finance_payment_items%rowtype; s public.finance_submerchants%rowtype; m public.finance_marketplace_operations%rowtype;
  match boolean; attempts integer;
begin
  select * into op from public.finance_marketplace_operations where environment='sandbox' and operation_id=p_operation_id for update;
  if op.id is null or op.operation<>'item_retrieve' or op.state<>'in_flight' or op.claim_token is distinct from p_claim_token
  then raise exception 'T154 marketplace operation not claimed'; end if;
  if p_signed is not true then
    update public.finance_marketplace_operations set state='unknown',claim_token=null,
      error_code=coalesce(p_error_code,'item_retrieve_unverified') where id=op.id;
    return jsonb_build_object('state','unknown');
  end if;
  update public.finance_marketplace_operations set state='succeeded',claim_token=null,signature_verified=true,
    observed_payment_transaction_id=p_payment_transaction_id,observed_key_sha256=p_key_sha256,
    observed_price_minor=p_price_minor,observed_paid_minor=p_paid_minor,
    observed_submerchant_price_minor=p_submerchant_price_minor,observed_payout_minor=p_payout_minor,
    observed_transaction_status=p_transaction_status,observed_phase=p_phase where id=op.id returning * into op;
  if op.assignment_id is null then return jsonb_build_object('state','evidence'); end if;

  select * into a from public.finance_payout_assignments where id=op.assignment_id for update;
  select * into it from public.finance_payment_items where id=a.item_id;
  select * into s from public.finance_submerchants where id=a.target_submerchant_id;
  if p_payment_transaction_id is distinct from it.payment_transaction_id or p_price_minor is distinct from it.item_price_minor
     or p_paid_minor is distinct from it.paid_price_minor then
    perform public.t154_payout_block(a.id,'marketplace_payout_mismatch');
    return jsonb_build_object('state','blocked','code','marketplace_payout_mismatch');
  end if;
  match:=p_key_sha256=public.t154_key_sha256(s.submerchant_key) and p_submerchant_price_minor=a.submerchant_price_minor
    and p_payout_minor=a.technician_minor;
  if p_transaction_status is not null and it.provider_transaction_status is distinct from 2 then
    update public.finance_payment_items set provider_transaction_status=p_transaction_status,
      approved_at=case when p_transaction_status=2 then clock_timestamp() else null end where id=it.id;
  end if;

  if a.state in ('planned','updating','updated','verified') then
    if match and p_transaction_status=1 then
      update public.finance_marketplace_operations set state='succeeded',resolution_evidence_operation_id=op.operation_id
        where assignment_id=a.id and operation='item_update' and state in ('accepted','unknown');
      if a.state in ('planned','updating') then update public.finance_payout_assignments set state='updated' where id=a.id; end if;
      update public.finance_payout_assignments set state='verified',verified_evidence_operation_id=op.operation_id,
        verified_at=clock_timestamp(),last_error_code=null where id=a.id;
      return jsonb_build_object('state','verified');
    end if;
    if a.state='planned' and p_transaction_status=1 and p_key_sha256 is not distinct from
       (select public.t154_key_sha256(x.submerchant_key) from public.finance_submerchants x where x.id=it.initial_submerchant_id)
       and p_submerchant_price_minor=it.initial_submerchant_price_minor then
      return jsonb_build_object('state','planned');                    -- still on the initial target: item_update next
    end if;
    if a.state='updating' and p_transaction_status=1 then
      -- the last mutation did not land: mark it not applied; a bounded retry with the same target follows
      update public.finance_marketplace_operations set state='not_applied',resolution_evidence_operation_id=op.operation_id
        where assignment_id=a.id and operation='item_update' and state in ('accepted','unknown');
      select count(*) into attempts from public.finance_marketplace_operations where assignment_id=a.id and operation='item_update';
      if attempts>=3 then
        perform public.t154_payout_block(a.id,'marketplace_item_update_exhausted');
        return jsonb_build_object('state','blocked','code','marketplace_item_update_exhausted');
      end if;
      return jsonb_build_object('state','updating');
    end if;
    perform public.t154_payout_block(a.id,'marketplace_payout_mismatch');
    return jsonb_build_object('state','blocked','code','marketplace_payout_mismatch');
  end if;

  if a.state='approving' then
    select * into m from public.finance_marketplace_operations where assignment_id=a.id and operation='item_approve'
      order by created_at desc, id desc limit 1;
    if match and p_transaction_status=2 then
      update public.finance_marketplace_operations set state='succeeded',resolution_evidence_operation_id=op.operation_id
        where assignment_id=a.id and operation='item_approve' and state in ('accepted','unknown');
      update public.finance_payout_assignments set state='approved',approved_at=clock_timestamp(),lease_token=null,
        lease_expires_at=null,last_error_code=null where id=a.id;
      return jsonb_build_object('state','approved');
    end if;
    if match and p_transaction_status=1 and m.state in ('accepted','unknown') then
      update public.finance_marketplace_operations set state='not_applied',resolution_evidence_operation_id=op.operation_id
        where id=m.id;
      update public.finance_payout_assignments set verified_evidence_operation_id=op.operation_id,verified_at=clock_timestamp()
        where id=a.id;
      select count(*) into attempts from public.finance_marketplace_operations where assignment_id=a.id and operation='item_approve';
      if attempts>=2 then
        perform public.t154_payout_block(a.id,'marketplace_item_approve_unresolved');
        return jsonb_build_object('state','blocked','code','marketplace_item_approve_unresolved');
      end if;
      return jsonb_build_object('state','approving');                  -- one bounded retry
    end if;
    perform public.t154_payout_block(a.id,'marketplace_payout_mismatch');
    return jsonb_build_object('state','blocked','code','marketplace_payout_mismatch');
  end if;
  return jsonb_build_object('state',a.state);
end $$;

-- Registers the payment item from a signed item_retrieve of the intent; returns the item id (idempotent).
create function public.t154_payout_register_item(p_intent_id uuid,p_evidence_operation_id text) returns uuid
language plpgsql security definer set search_path='' as $$
declare i public.finance_payment_intents%rowtype; ev public.finance_marketplace_operations%rowtype;
  s public.finance_submerchants%rowtype; existing uuid; id_out uuid; purpose_v text;
begin
  if not public.t154_payout_runtime_ready() then raise exception 'T154 marketplace disabled'; end if;
  select * into i from public.finance_payment_intents where id=p_intent_id for update;
  select id into existing from public.finance_payment_items where intent_id=p_intent_id;
  if existing is not null then return existing; end if;
  select * into ev from public.finance_marketplace_operations where environment='sandbox'
    and operation_id=p_evidence_operation_id;
  if i.id is null or ev.id is null or ev.intent_id<>i.id or ev.operation<>'item_retrieve' or ev.state<>'succeeded'
     or not ev.signature_verified or ev.assignment_id is not null then raise exception 'T154 payout evidence invalid'; end if;
  if i.status<>'captured' or public.t154_merchant_model_at(i.created_at)<>'marketplace'
     or ev.observed_price_minor<>round(i.authorized_amount*100)::bigint
     or ev.observed_paid_minor<>round(i.captured_amount*100)::bigint
     or ev.observed_transaction_status<>1 then raise exception 'T154 payout item amount mismatch'; end if;
  purpose_v:=case when i.purpose='initial' then 'service' else 'additional' end;
  select * into s from public.finance_submerchants x where x.environment=i.environment
    and public.t154_key_sha256(x.submerchant_key)=ev.observed_key_sha256;
  if s.id is null or (purpose_v='service' and (s.role<>'platform' or ev.observed_submerchant_price_minor<>0))
     or (purpose_v='additional' and ev.observed_submerchant_price_minor<>ev.observed_price_minor)
  then raise exception 'T154 payout item initial target mismatch'; end if;
  insert into public.finance_payment_items(intent_id,service_request_id,environment,payment_id,payment_transaction_id,
    item_price_minor,paid_price_minor,initial_submerchant_id,initial_submerchant_price_minor,provider_transaction_status,purpose)
  values(i.id,i.service_request_id,i.environment,i.provider_reference,ev.observed_payment_transaction_id,
    ev.observed_price_minor,ev.observed_paid_minor,s.id,ev.observed_submerchant_price_minor,1,purpose_v)
  returning id into id_out;
  return id_out;
end $$;

-- Plans the live assignment of an item from server rows only (idempotent: returns the live one).
create function public.t154_payout_plan_assignment(p_item_id uuid) returns uuid
language plpgsql security definer set search_path='' as $$
declare it public.finance_payment_items%rowtype; f public.t100_finalizations%rowtype; j public.service_jobs%rowtype;
  e jsonb; split jsonb; pv integer; existing uuid; id_out uuid; rev integer; tech bigint;
begin
  if not public.t154_payout_runtime_ready() then raise exception 'T154 marketplace disabled'; end if;
  select * into it from public.finance_payment_items where id=p_item_id for update;
  if it.id is null then raise exception 'T154 payout item missing'; end if;
  select id into existing from public.finance_payout_assignments where item_id=it.id and state not in ('superseded','failed');
  if existing is not null then return existing; end if;
  if exists(select 1 from public.finance_payout_assignments where item_id=it.id) then
    raise exception 'T154 payout item needs manual review before a new assignment'; end if;
  select * into f from public.t100_finalizations where service_request_id=it.service_request_id;
  if f.id is null or f.action<>'distribute' or f.state<>'verified' or f.job_id is null then
    raise exception 'T154 payout finalization not verified'; end if;
  select * into j from public.service_jobs where id=f.job_id;
  if j.id is null or j.status<>'completed' then raise exception 'T154 payout job is not completed'; end if;
  e:=public.t154_submerchant_eligibility(it.environment,j.technician_id);
  if (e->>'eligible')::boolean is not true then raise exception 'T154 payout target is not eligible'; end if;
  pv:=public.finance_active_commission_policy(clock_timestamp());
  split:=public.finance_marketplace_split_for(it.paid_price_minor,pv,it.purpose);
  tech:=(split->>'technicianMinor')::bigint;
  rev:=1;
  insert into public.finance_payout_assignments(item_id,finalization_id,job_id,technician_id,target_submerchant_id,
    policy_version,paid_minor,technician_minor,platform_minor,submerchant_price_minor,state,assignment_revision)
  values(it.id,f.id,j.id,j.technician_id,(e->>'submerchantId')::uuid,pv,it.paid_price_minor,tech,
    (split->>'platformMinor')::bigint,public.t154_submerchant_price_for(tech,it.item_price_minor,it.paid_price_minor),
    'planned',rev) returning id into id_out;
  return id_out;
end $$;

-- Durable queue: leases the next due assignment (database clock). Verified rows wait for the 24 h hold.
create function public.t154_payout_claim_next(p_lease_seconds integer) returns jsonb
language plpgsql security definer set search_path='' as $$
declare a public.finance_payout_assignments%rowtype; it public.finance_payment_items%rowtype;
  i public.finance_payment_intents%rowtype; s public.finance_submerchants%rowtype; basket text;
  now_ts timestamptz:=clock_timestamp(); lease integer:=greatest(30,least(coalesce(p_lease_seconds,120),600));
begin
  if not public.t154_payout_runtime_ready() then return null; end if;
  select * into a from public.finance_payout_assignments x
    where x.state in ('planned','updating','updated','verified','approving') and x.next_attempt_at<=now_ts
      and (x.lease_expires_at is null or x.lease_expires_at<now_ts)
      and (x.state<>'verified' or x.approve_not_before<=now_ts)
    order by x.next_attempt_at, x.id limit 1 for update skip locked;
  if a.id is null then return null; end if;
  -- an expired in-flight provider call of this assignment becomes unknown; only a signed retrieve resolves it
  update public.finance_marketplace_operations set state='unknown',claim_token=null,error_code='interrupted_before_confirmation'
    where assignment_id=a.id and state='in_flight' and lease_expires_at<now_ts;
  update public.finance_payout_assignments set lease_token=gen_random_uuid(),lease_expires_at=now_ts+make_interval(secs=>lease)
    where id=a.id returning * into a;
  select * into it from public.finance_payment_items where id=a.item_id;
  select * into i from public.finance_payment_intents where id=it.intent_id;
  select * into s from public.finance_submerchants where id=a.target_submerchant_id;
  select o.basket_id into basket from public.finance_iyzico_operations o where o.intent_id=i.id and o.state='succeeded'
    and o.operation in ('capture','direct_charge','authorize') and o.basket_id is not null order by o.created_at desc limit 1;
  -- server-only payload: the target key never leaves the server process
  return jsonb_build_object('assignmentId',a.id,'leaseToken',a.lease_token,'state',a.state,'purpose',it.purpose,
    'assignmentRevision',a.assignment_revision,'intentId',i.id,'itemId',it.id,'paymentId',it.payment_id,
    'paymentTransactionId',it.payment_transaction_id,'basketId',basket,
    'itemPriceMinor',it.item_price_minor,'paidMinor',it.paid_price_minor,'technicianMinor',a.technician_minor,
    'submerchantPriceMinor',a.submerchant_price_minor,'targetSubmerchantKey',s.submerchant_key,
    'serviceCompletedAt',a.service_completed_at,'approveNotBefore',a.approve_not_before,'databaseNow',now_ts,
    'unresolvedOperations',(select count(*) from public.finance_marketplace_operations o where o.assignment_id=a.id
      and o.operation<>'item_retrieve' and o.state in ('unknown','accepted')),
    'updateAttempts',(select count(*) from public.finance_marketplace_operations o where o.assignment_id=a.id and o.operation='item_update'),
    'approveAttempts',(select count(*) from public.finance_marketplace_operations o where o.assignment_id=a.id and o.operation='item_approve'));
end $$;

-- Claims item_update / item_approve under the lease. item_approve runs the §2.5 gate under the row lock.
create function public.t154_payout_claim_mutation(p_assignment_id uuid,p_lease_token uuid,p_operation text,
  p_fingerprint text,p_assignment_revision integer,p_target_key_sha256 text,p_submerchant_price_minor bigint,
  p_payout_minor bigint) returns jsonb
language plpgsql security definer set search_path='' as $$
declare a public.finance_payout_assignments%rowtype; it public.finance_payment_items%rowtype;
  s public.finance_submerchants%rowtype; op public.finance_marketplace_operations%rowtype; n integer; reason text;
  tag text;
begin
  if p_operation not in ('item_update','item_approve') then raise exception 'T154 marketplace operation invalid'; end if;
  if not public.t154_payout_runtime_ready() then return jsonb_build_object('kind','refused','code','marketplace_disabled'); end if;
  select * into a from public.finance_payout_assignments where id=p_assignment_id for update;
  if a.id is null or a.lease_token is distinct from p_lease_token or a.lease_expires_at<clock_timestamp() then
    raise exception 'T154 payout lease lost'; end if;
  select * into it from public.finance_payment_items where id=a.item_id;
  select * into s from public.finance_submerchants where id=a.target_submerchant_id;
  if a.assignment_revision<>p_assignment_revision then return jsonb_build_object('kind','refused','code','revision_changed'); end if;
  if exists(select 1 from public.finance_marketplace_operations o where o.assignment_id=a.id and o.operation=p_operation
            and o.fingerprint<>p_fingerprint) then raise exception 'T154 marketplace fingerprint mismatch'; end if;
  if exists(select 1 from public.finance_marketplace_operations o where o.assignment_id=a.id and o.operation<>'item_retrieve'
            and o.state in ('in_flight','unknown','accepted'))
  then return jsonb_build_object('kind','refused','code','reconcile_first'); end if;
  if p_target_key_sha256 is distinct from public.t154_key_sha256(s.submerchant_key)
     or p_submerchant_price_minor is distinct from a.submerchant_price_minor or p_payout_minor is distinct from a.technician_minor
  then
    perform public.t154_payout_block(a.id,'marketplace_payout_mismatch');
    return jsonb_build_object('kind','refused','code','marketplace_payout_mismatch','blocked',true);
  end if;
  select count(*)+1 into n from public.finance_marketplace_operations where assignment_id=a.id and operation=p_operation;
  if p_operation='item_update' then
    if a.state not in ('planned','updating') then return jsonb_build_object('kind','refused','code','assignment_state'); end if;
    if n>3 then
      perform public.t154_payout_block(a.id,'marketplace_item_update_exhausted');
      return jsonb_build_object('kind','refused','code','marketplace_item_update_exhausted','blocked',true);
    end if;
    tag:='u';
    if a.state='planned' then update public.finance_payout_assignments set state='updating' where id=a.id; end if;
  else
    -- first approve from 'verified'; one bounded retry from 'approving' after a signed retrieve proved it did not land
    if not (a.state='verified' or (a.state='approving' and n=2)) then
      return jsonb_build_object('kind','refused','code','assignment_state'); end if;
    reason:=public.t154_payout_approve_gate(a.id,p_target_key_sha256,p_submerchant_price_minor,p_payout_minor,p_assignment_revision);
    if reason is not null then
        if reason in ('wrong_technician','target_not_eligible','platform_target_refused','wrong_amount',
                      'marketplace_refund_review','evidence_mismatch','payment_not_marketplace') then
          perform public.t154_payout_block(a.id,case when reason='marketplace_refund_review' then reason
            else 'marketplace_approve_refused_'||reason end);
          return jsonb_build_object('kind','refused','code',reason,'blocked',true);
        end if;
        return jsonb_build_object('kind','refused','code',reason);
    end if;
    if a.state='verified' then update public.finance_payout_assignments set state='approving' where id=a.id; end if;
    tag:='a';
  end if;
  insert into public.finance_marketplace_operations(intent_id,item_id,assignment_id,environment,operation,operation_id,
    business_operation_key,conversation_id,fingerprint,assignment_revision,attempt,target_key_sha256,
    submerchant_price_minor,payout_minor,state,claim_token,lease_expires_at)
  values(it.intent_id,it.id,a.id,'sandbox',p_operation,'t154'||tag||'-'||a.id||'-r'||a.assignment_revision||'-'||n,
    't154:'||p_operation||':'||a.id||':r'||a.assignment_revision||':'||n,'t154c'||tag||'-'||a.id||'-r'||a.assignment_revision||'-'||n,
    p_fingerprint,a.assignment_revision,n,p_target_key_sha256,p_submerchant_price_minor,p_payout_minor,'in_flight',
    gen_random_uuid(),a.lease_expires_at) returning * into op;
  update public.finance_payout_assignments set update_operation_id=case when p_operation='item_update' then op.operation_id
      else update_operation_id end,
    approve_operation_id=case when p_operation='item_approve' then op.operation_id else approve_operation_id end
    where id=a.id;
  return jsonb_build_object('kind','claimed','operationId',op.operation_id,'businessOperationKey',op.business_operation_key,
    'conversationId',op.conversation_id,'claimToken',op.claim_token,'attempt',op.attempt);
end $$;

-- Records the provider answer of item_update / item_approve. Unsigned success stays 'accepted' until a signed retrieve.
create function public.t154_payout_finalize_mutation(p_operation_id text,p_claim_token uuid,p_outcome text,p_error_code text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare op public.finance_marketplace_operations%rowtype;
begin
  if p_outcome not in ('accepted','declined','unknown') then raise exception 'T154 marketplace outcome invalid'; end if;
  select * into op from public.finance_marketplace_operations where environment='sandbox' and operation_id=p_operation_id for update;
  if op.id is null or op.operation not in ('item_update','item_approve') or op.state<>'in_flight'
     or op.claim_token is distinct from p_claim_token then raise exception 'T154 marketplace operation not claimed'; end if;
  update public.finance_marketplace_operations set state=p_outcome,claim_token=null,
    error_code=case when p_error_code ~ '^[A-Za-z0-9:_-]{1,100}$' then p_error_code else null end where id=op.id;
  if p_outcome='declined' then
    update public.finance_payout_assignments set state='failed',
      block_code=case when op.operation='item_update' then 'marketplace_item_update_declined' else 'marketplace_item_approve_declined' end,
      lease_token=null,lease_expires_at=null where id=op.assignment_id;
    perform public.t154_payout_open_issue(op.intent_id,case when op.operation='item_update'
      then 'marketplace_item_update_declined' else 'marketplace_item_approve_declined' end,
      jsonb_build_object('assignmentId',op.assignment_id,'operationId',op.operation_id));
    return jsonb_build_object('state','failed');
  end if;
  return jsonb_build_object('state',p_outcome);
end $$;

-- Ends a lease; the row becomes due again after p_delay_seconds (bounded backoff decided by the worker).
create function public.t154_payout_release(p_assignment_id uuid,p_lease_token uuid,p_delay_seconds integer,p_error_code text)
returns void language plpgsql security definer set search_path='' as $$
begin
  update public.finance_payout_assignments set lease_token=null,lease_expires_at=null,attempt_count=attempt_count+1,
    next_attempt_at=clock_timestamp()+make_interval(secs=>greatest(0,least(coalesce(p_delay_seconds,60),86400))),
    last_error_code=case when p_error_code ~ '^[a-z0-9_]{3,100}$' then p_error_code else last_error_code end
  where id=p_assignment_id and lease_token=p_lease_token;
end $$;

-- 8. Privileges ----------------------------------------------------------------------------------------------------------
alter table public.finance_marketplace_operations enable row level security;
alter table public.finance_merchant_model_history enable row level security;
revoke all on public.finance_marketplace_operations,public.finance_merchant_model_history
  from public,anon,authenticated,service_role;
grant select on public.finance_marketplace_operations,public.finance_merchant_model_history to service_role;

revoke all on function public.t154_key_sha256(text),public.finance_marketplace_split_for(bigint,integer,text),
  public.t154_submerchant_price_for(bigint,bigint,bigint),public.t154_merchant_model_at(timestamptz),
  public.t154_finance_work_in_progress(),public.t154_guard_merchant_model_change(),
  public.t154_guard_marketplace_operation(),public.t154_payout_runtime_ready(),
  public.t154_payout_open_issue(uuid,text,jsonb),public.t154_payout_block(uuid,text),
  public.t154_payout_approve_gate(uuid,text,bigint,bigint,integer),public.t154_payout_candidates(integer),
  public.t154_payout_claim_retrieve(uuid,uuid,uuid,text),
  public.t154_payout_finalize_retrieve(text,uuid,boolean,text,text,text,bigint,bigint,bigint,bigint,smallint,text),
  public.t154_payout_register_item(uuid,text),public.t154_payout_plan_assignment(uuid),
  public.t154_payout_claim_next(integer),
  public.t154_payout_claim_mutation(uuid,uuid,text,text,integer,text,bigint,bigint),
  public.t154_payout_finalize_mutation(text,uuid,text,text),public.t154_payout_release(uuid,uuid,integer,text)
  from public,anon,authenticated,service_role;
grant execute on function public.finance_marketplace_split_for(bigint,integer,text),
  public.t154_merchant_model_at(timestamptz),public.t154_finance_work_in_progress(),
  public.t154_payout_candidates(integer),public.t154_payout_claim_retrieve(uuid,uuid,uuid,text),
  public.t154_payout_finalize_retrieve(text,uuid,boolean,text,text,text,bigint,bigint,bigint,bigint,smallint,text),
  public.t154_payout_register_item(uuid,text),public.t154_payout_plan_assignment(uuid),
  public.t154_payout_claim_next(integer),
  public.t154_payout_claim_mutation(uuid,uuid,text,text,integer,text,bigint,bigint),
  public.t154_payout_finalize_mutation(text,uuid,text,text),public.t154_payout_release(uuid,uuid,integer,text)
  to service_role;

-- 9. Self-check ---------------------------------------------------------------------------------------------------------
do $$
begin
  if (select merchant_model from public.finance_runtime_config where id=1) is distinct from 'standard'
     or exists(select 1 from public.finance_marketplace_operations) or exists(select 1 from public.finance_merchant_model_history)
  then raise exception 'T154 A5 self-check: unexpected state'; end if;
  if (public.finance_marketplace_split_for(100,1,'service')->>'technicianMinor')::bigint<>70
     or (public.finance_marketplace_split_for(100,1,'additional')->>'technicianMinor')::bigint<>100
     or (public.finance_marketplace_split_for(100,1,'additional')->>'platformMinor')::bigint<>0
     or public.t154_submerchant_price_for(70,100,100)<>70 or public.t154_submerchant_price_for(42,100,60)<>70
     or public.t154_merchant_model_at(clock_timestamp())<>'standard' then
    raise exception 'T154 A5 self-check: arithmetic mismatch'; end if;
  if has_table_privilege('anon','public.finance_marketplace_operations','SELECT')
     or has_table_privilege('authenticated','public.finance_marketplace_operations','SELECT')
     or has_table_privilege('service_role','public.finance_marketplace_operations','INSERT')
     or has_function_privilege('anon','public.t154_payout_claim_next(integer)','EXECUTE')
     or has_function_privilege('authenticated','public.t154_payout_claim_mutation(uuid,uuid,text,text,integer,text,bigint,bigint)','EXECUTE')
     or has_function_privilege('service_role','public.t154_payout_approve_gate(uuid,text,bigint,bigint,integer)','EXECUTE')
  then raise exception 'T154 A5 self-check: privilege residue'; end if;
end $$;

commit;
