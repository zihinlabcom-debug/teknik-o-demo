-- T154 A3 — sub-merchant writers, status-transition guard and payout-target eligibility guard.
-- Additive only. It does NOT alter any existing table, column, constraint, function, trigger or grant, and it does
-- not touch the A1 guard functions. It adds:
--   * two extra triggers (status transitions on finance_submerchants; target eligibility on finance_payout_assignments),
--   * service_role-only SECURITY DEFINER writer/reader RPCs for finance_submerchants.
-- Raw TCKN/IBAN/VKN never reach the database (A1 keeps only *_last4). merchant_model stays 'standard'.
-- NOT applied to any hosted database by this change; Hosted TEST apply needs its own approval.
begin;

do $$ begin
  if to_regclass('public.finance_submerchants') is null or to_regclass('public.finance_payout_assignments') is null
     or to_regprocedure('public.t154_guard_submerchant()') is null
     or to_regprocedure('public.stage10_active_role(uuid,text)') is null
     or not exists(select 1 from information_schema.columns where table_schema='public'
                   and table_name='finance_runtime_config' and column_name='merchant_model')
  then raise exception 'T154 A3 requires the T154 A1 foundation'; end if;
  if to_regprocedure('public.t154_submerchant_reserve(text,text,uuid,text)') is not null
     or to_regprocedure('public.t154_guard_submerchant_status()') is not null
  then raise exception 'T154 A3 objects already exist'; end if;
end $$;

-- 1. Status transitions (UPDATE only; the A1 guard keeps identity/key immutability) -----------------------------
--   draft -> submitted -> active | rejected | needs_update ; active -> needs_update | disabled ;
--   rejected | disabled -> needs_update -> submitted ; submitted -> draft only while no provider key exists (release
--   after a refusal that never left the server). Same-state updates: key recording while submitted,
--   re-verification of an active row. *_last4 change only when (re)submitting.
create function public.t154_guard_submerchant_status() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if old.status<>new.status and (old.status,new.status) not in (
       ('draft','submitted'),('submitted','active'),('submitted','rejected'),('submitted','needs_update'),
       ('active','needs_update'),('active','disabled'),('rejected','needs_update'),('disabled','needs_update'),
       ('needs_update','submitted'),('submitted','draft'))
  then raise exception 'T154 sub-merchant transition % -> % refused',old.status,new.status; end if;
  if old.status='submitted' and new.status='draft' and (old.submerchant_key is not null or new.submerchant_key is not null)
  then raise exception 'T154 sub-merchant with a provider key cannot be released'; end if;
  if (new.iban_last4 is distinct from old.iban_last4 or new.identity_last4 is distinct from old.identity_last4)
     and not (new.status='submitted' and old.status in ('draft','needs_update'))
  then raise exception 'T154 sub-merchant last4 changes only on (re)submission'; end if;
  if new.submerchant_key is distinct from old.submerchant_key and old.status<>'submitted'
  then raise exception 'T154 sub-merchant key is recorded only while submitted'; end if;
  if new.last_verified_at is distinct from old.last_verified_at and new.status<>'active'
  then raise exception 'T154 sub-merchant verification belongs to an active row'; end if;
  return new;
end $$;
create trigger finance_submerchants_status_guard before update
  on public.finance_submerchants for each row execute function public.t154_guard_submerchant_status();

-- 2. Payout-target eligibility (contract for A5) ------------------------------------------------------------------
-- A payout assignment can be created, and can move to updating/approving, only towards an active, verified
-- technician sub-merchant whose user is still an active technician.
create function public.t154_guard_payout_target_eligible() returns trigger
language plpgsql security definer set search_path='' as $$
declare s public.finance_submerchants%rowtype;
begin
  if tg_op='UPDATE' and (new.state=old.state or new.state not in ('updating','approving')) then return new; end if;
  select * into s from public.finance_submerchants where id=new.target_submerchant_id;
  if s.id is null or s.role<>'technician' or s.status<>'active' or s.submerchant_key is null
     or s.last_verified_at is null or not public.stage10_active_role(s.user_id,'technician')
  then raise exception 'T154 payout target sub-merchant is not eligible'; end if;
  return new;
end $$;
create trigger finance_payout_assignments_target_eligible before insert or update
  on public.finance_payout_assignments for each row execute function public.t154_guard_payout_target_eligible();

-- 3. Server-side view of a row (service_role only; callers strip the key before any client response) -----------
create function public.t154_submerchant_json(s public.finance_submerchants) returns jsonb
language sql stable security definer set search_path='' as $$
  select jsonb_build_object('id',s.id,'environment',s.environment,'role',s.role,'userId',s.user_id,
    'externalId',s.external_id,'submerchantType',s.submerchant_type,'submerchantKey',s.submerchant_key,
    'status',s.status,'ibanLast4',s.iban_last4,'identityLast4',s.identity_last4,
    'lastVerifiedAt',s.last_verified_at,'revision',s.revision)
$$;

create function public.t154_submerchant_runtime_check(p_environment text) returns void
language plpgsql stable security definer set search_path='' as $$
declare c public.finance_runtime_config%rowtype;
begin
  select * into c from public.finance_runtime_config where id=1;
  if c.id is null or c.provider<>'iyzico' or c.environment<>p_environment then
    raise exception 'T154 sub-merchant environment does not match the iyzico runtime'; end if;
end $$;

-- 4. Writers ------------------------------------------------------------------------------------------------------
-- reserve: idempotent. One row per (environment, technician) and one platform row per environment; the
-- provider external id is deterministic and immutable (hp-tech-<user uuid> / hp-platform-<environment>).
create function public.t154_submerchant_reserve(p_environment text,p_role text,p_user_id uuid,p_type text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare s public.finance_submerchants%rowtype; ext text;
begin
  perform public.t154_submerchant_runtime_check(p_environment);
  if p_role='technician' then
    if p_user_id is null then raise exception 'T154 technician sub-merchant needs a user'; end if;
    ext:='hp-tech-'||p_user_id::text;
  elsif p_role='platform' then
    if p_user_id is not null then raise exception 'T154 platform sub-merchant has no user'; end if;
    ext:='hp-platform-'||p_environment;
  else raise exception 'T154 sub-merchant role invalid'; end if;
  insert into public.finance_submerchants(environment,role,user_id,external_id,submerchant_type)
    values(p_environment,p_role,p_user_id,ext,p_type) on conflict do nothing;
  select * into s from public.finance_submerchants where environment=p_environment and external_id=ext;
  if s.id is null then raise exception 'T154 sub-merchant reservation conflict'; end if;
  if s.submerchant_type<>p_type then raise exception 'T154 sub-merchant type is immutable'; end if;
  return public.t154_submerchant_json(s);
end $$;

create function public.t154_submerchant_mark_submitted(p_id uuid,p_revision integer,p_iban_last4 text,p_identity_last4 text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare s public.finance_submerchants%rowtype;
begin
  update public.finance_submerchants set status='submitted',iban_last4=p_iban_last4,identity_last4=p_identity_last4
    where id=p_id and revision=p_revision and status in ('draft','needs_update') returning * into s;
  if s.id is null then raise exception 'T154 sub-merchant revision conflict'; end if;
  return public.t154_submerchant_json(s);
end $$;

create function public.t154_submerchant_record_key(p_id uuid,p_revision integer,p_key text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare s public.finance_submerchants%rowtype;
begin
  update public.finance_submerchants set submerchant_key=p_key
    where id=p_id and revision=p_revision and status='submitted'
      and (submerchant_key is null or submerchant_key=p_key) returning * into s;
  if s.id is null then raise exception 'T154 sub-merchant revision conflict'; end if;
  return public.t154_submerchant_json(s);
end $$;

-- release: the service calls it only when the provider call was refused locally (nothing was sent).
create function public.t154_submerchant_release(p_id uuid,p_revision integer)
returns jsonb language plpgsql security definer set search_path='' as $$
declare s public.finance_submerchants%rowtype;
begin
  update public.finance_submerchants set status='draft'
    where id=p_id and revision=p_revision and status='submitted' and submerchant_key is null returning * into s;
  if s.id is null then raise exception 'T154 sub-merchant revision conflict'; end if;
  return public.t154_submerchant_json(s);
end $$;

-- activate: only after a provider detail read matched key, type and external id (checked by the service).
create function public.t154_submerchant_activate(p_id uuid,p_revision integer,p_key text,p_operation_id text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare s public.finance_submerchants%rowtype;
begin
  select * into s from public.finance_submerchants where id=p_id;
  if s.id is null then raise exception 'T154 sub-merchant not found'; end if;
  perform public.t154_submerchant_runtime_check(s.environment);
  if s.role='technician' and not public.stage10_active_role(s.user_id,'technician') then
    raise exception 'T154 sub-merchant user must be an active technician'; end if;
  update public.finance_submerchants set status='active',submerchant_key=coalesce(submerchant_key,p_key),
      last_verified_at=clock_timestamp(),verified_evidence_operation_id=p_operation_id
    where id=p_id and revision=p_revision and status in ('submitted','active')
      and (submerchant_key is null or submerchant_key=p_key) returning * into s;
  if s.id is null then raise exception 'T154 sub-merchant revision conflict'; end if;
  return public.t154_submerchant_json(s);
end $$;

-- review outcomes (admin/operator): rejected, needs_update, disabled. Never deletes, never changes identity.
create function public.t154_submerchant_set_status(p_id uuid,p_revision integer,p_status text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare s public.finance_submerchants%rowtype;
begin
  if p_status not in ('rejected','needs_update','disabled') then
    raise exception 'T154 sub-merchant review status invalid'; end if;
  update public.finance_submerchants set status=p_status where id=p_id and revision=p_revision returning * into s;
  if s.id is null then raise exception 'T154 sub-merchant revision conflict'; end if;
  return public.t154_submerchant_json(s);
end $$;

-- 5. Readers ------------------------------------------------------------------------------------------------------
create function public.t154_submerchant_get(p_environment text,p_role text,p_user_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare s public.finance_submerchants%rowtype;
begin
  if p_role='technician' then
    select * into s from public.finance_submerchants where environment=p_environment and role='technician' and user_id=p_user_id;
  elsif p_role='platform' then
    select * into s from public.finance_submerchants where environment=p_environment and external_id='hp-platform-'||p_environment;
  else raise exception 'T154 sub-merchant role invalid'; end if;
  return case when s.id is null then null else public.t154_submerchant_json(s) end;
end $$;

-- eligibility: the single source used by the service, the distribution gate and A5.
create function public.t154_submerchant_eligibility(p_environment text,p_user_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare s public.finance_submerchants%rowtype; c public.finance_runtime_config%rowtype; reason text;
begin
  select * into c from public.finance_runtime_config where id=1;
  select * into s from public.finance_submerchants where environment=p_environment and role='technician' and user_id=p_user_id;
  reason:=case
    when c.id is null or c.provider<>'iyzico' or c.environment<>p_environment then 'runtime_mismatch'
    when not public.stage10_active_role(p_user_id,'technician') then 'technician_inactive'
    when s.id is null then 'not_registered'
    when s.status<>'active' then 'status_'||s.status
    when s.submerchant_key is null or s.last_verified_at is null then 'unverified'
    else null end;
  return jsonb_build_object('eligible',reason is null,'reason',reason,'submerchantId',s.id,
    'lastVerifiedAt',s.last_verified_at);
end $$;

create function public.t154_platform_submerchant_ready(p_environment text)
returns boolean language sql stable security definer set search_path='' as $$
  select exists(select 1 from public.finance_submerchants where environment=p_environment and role='platform'
    and status='active' and submerchant_key is not null and last_verified_at is not null)
$$;

-- 6. Privileges ---------------------------------------------------------------------------------------------------
revoke all on function public.t154_guard_submerchant_status(),public.t154_guard_payout_target_eligible(),
  public.t154_submerchant_json(public.finance_submerchants),public.t154_submerchant_runtime_check(text)
  from public,anon,authenticated,service_role;
revoke all on function public.t154_submerchant_reserve(text,text,uuid,text),
  public.t154_submerchant_mark_submitted(uuid,integer,text,text),public.t154_submerchant_record_key(uuid,integer,text),
  public.t154_submerchant_release(uuid,integer),public.t154_submerchant_activate(uuid,integer,text,text),public.t154_submerchant_set_status(uuid,integer,text),
  public.t154_submerchant_get(text,text,uuid),public.t154_submerchant_eligibility(text,uuid),
  public.t154_platform_submerchant_ready(text)
  from public,anon,authenticated;
grant execute on function public.t154_submerchant_reserve(text,text,uuid,text),
  public.t154_submerchant_mark_submitted(uuid,integer,text,text),public.t154_submerchant_record_key(uuid,integer,text),
  public.t154_submerchant_release(uuid,integer),public.t154_submerchant_activate(uuid,integer,text,text),public.t154_submerchant_set_status(uuid,integer,text),
  public.t154_submerchant_get(text,text,uuid),public.t154_submerchant_eligibility(text,uuid),
  public.t154_platform_submerchant_ready(text)
  to service_role;

-- 7. Self-check ---------------------------------------------------------------------------------------------------
do $$ begin
  if (select merchant_model from public.finance_runtime_config where id=1) is distinct from 'standard' then
    raise exception 'T154 A3 self-check: runtime must stay standard'; end if;
  if has_table_privilege('service_role','public.finance_submerchants','INSERT')
     or has_table_privilege('service_role','public.finance_submerchants','UPDATE')
     or has_function_privilege('anon','public.t154_submerchant_reserve(text,text,uuid,text)','EXECUTE')
     or has_function_privilege('authenticated','public.t154_submerchant_reserve(text,text,uuid,text)','EXECUTE')
  then raise exception 'T154 A3 self-check: privilege drift'; end if;
end $$;

commit;
