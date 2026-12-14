-- T154 G1 / A14 (locked decision): a technician whose payment account is not verified and payment-eligible may register,
-- edit the profile, upload documents and define a payment account, but cannot become available, cannot be offered
-- new work (dispatch and redistribution), cannot accept an offer and cannot be assigned a new job (manual assignment,
-- technician change). Existing active jobs and earned payouts are untouched: only transitions are guarded.
--
-- "Payment eligible" is the A3 definition already used for payout targets (t154_submerchant_eligibility /
-- t154_guard_payout_target_eligible): an iyzico sub-merchant row for the runtime environment with status 'active', a
-- provider key and a verified timestamp, and an active technician role. The mere existence of a row is not enough.
-- The gate applies to the marketplace merchant model, the only model with technician payment accounts; under the
-- standard model there is no technician payment account to verify and behaviour is unchanged.
-- One transaction; no data rewrite; rollback: 20261219100000_t154_g1_a14_technician_payment_eligibility.rollback.sql

create or replace function t100_private.t154_g1_technician_payment_eligible(p_user_id uuid)
returns boolean language sql stable security definer set search_path='' as $$
  select case
    when c.id is null or c.merchant_model is distinct from 'marketplace' then true
    when c.provider is distinct from 'iyzico' then false
    else exists(
      select 1 from public.finance_submerchants s
      where s.environment=c.environment and s.role='technician' and s.user_id=p_user_id
        and s.status='active' and s.submerchant_key is not null and s.last_verified_at is not null)
      and public.stage10_active_role(p_user_id,'technician')
  end
  from (select 1) one left join public.finance_runtime_config c on c.id=1
$$;
-- t100_private stays closed to every client role, service_role included (T144 ACL rule); callers are SECURITY DEFINER.
revoke all on function t100_private.t154_g1_technician_payment_eligible(uuid) from public,anon,authenticated,service_role;

-- Read model for the technician app: same rule, plus the A3 reason when blocked. Callers pass their own id; the API
-- layer authenticates the technician before calling it.
create or replace function public.t154_g1_technician_payment_gate(p_technician_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare c public.finance_runtime_config%rowtype; e jsonb;
begin
  select * into c from public.finance_runtime_config where id=1;
  if c.id is null or c.merchant_model is distinct from 'marketplace' then
    return jsonb_build_object('required',false,'eligible',true,'reason',null);
  end if;
  e:=public.t154_submerchant_eligibility(c.environment,p_technician_id);
  return jsonb_build_object('required',true,
    'eligible',t100_private.t154_g1_technician_payment_eligible(p_technician_id),
    'reason',e->>'reason');
end $$;
revoke all on function public.t154_g1_technician_payment_gate(uuid) from public,anon,authenticated;
grant execute on function public.t154_g1_technician_payment_gate(uuid) to service_role;

-- Availability: only the transition to available is refused; a technician who loses eligibility while available is
-- simply no longer offered work (dispatch filter below) and can still switch to unavailable.
create or replace function t100_private.t154_g1_guard_availability()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  if new.is_available is true and (tg_op='INSERT' or old.is_available is distinct from true)
     and not t100_private.t154_g1_technician_payment_eligible(new.user_id)
  then raise exception 'T154 payment account verification required before availability'; end if;
  return new;
end $$;
revoke all on function t100_private.t154_g1_guard_availability() from public,anon,authenticated,service_role;
drop trigger if exists t154_g1_availability_payment_gate on public.technician_profiles;
create trigger t154_g1_availability_payment_gate before insert or update of is_available on public.technician_profiles
for each row execute function t100_private.t154_g1_guard_availability();

-- New job ownership (accept_service_dispatch, admin_manual_assign_service_job, stage10_admin_change_technician and any
-- future path): a new row, or a change of technician, needs an eligible technician. Existing rows are not re-checked.
create or replace function t100_private.t154_g1_guard_job_technician()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  if new.technician_id is not null and (tg_op='INSERT' or new.technician_id is distinct from old.technician_id)
     and not t100_private.t154_g1_technician_payment_eligible(new.technician_id)
  then raise exception 'T154 technician payment account is not eligible for new work'; end if;
  return new;
end $$;
revoke all on function t100_private.t154_g1_guard_job_technician() from public,anon,authenticated,service_role;
drop trigger if exists t154_g1_job_technician_payment_gate on public.service_jobs;
create trigger t154_g1_job_technician_payment_gate before insert or update of technician_id on public.service_jobs
for each row execute function t100_private.t154_g1_guard_job_technician();

-- Offer accept: refuse before any dispatch state changes, with the same message, so an offer made before the
-- technician lost eligibility cannot be taken.
create or replace function t100_private.t154_g1_guard_dispatch_candidate()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  if new.status='accepted' and old.status is distinct from 'accepted'
     and not t100_private.t154_g1_technician_payment_eligible(new.technician_id)
  then raise exception 'T154 technician payment account is not eligible for new work'; end if;
  return new;
end $$;
revoke all on function t100_private.t154_g1_guard_dispatch_candidate() from public,anon,authenticated,service_role;
drop trigger if exists t154_g1_dispatch_candidate_payment_gate on public.service_dispatch_candidates;
create trigger t154_g1_dispatch_candidate_payment_gate before update of status on public.service_dispatch_candidates
for each row execute function t100_private.t154_g1_guard_dispatch_candidate();

-- Dispatch and redistribution: same body as the current find_eligible_technicians plus the payment gate.
create or replace function public.find_eligible_technicians(p_service_request_id uuid)
returns uuid[] language plpgsql security definer set search_path='' as $function$
declare
  v_category_id uuid;
  v_city_id bigint;
  v_district_id bigint;
  v_technician_ids uuid[];
begin
  if p_service_request_id is null then
    raise exception 'Service request is required';
  end if;

  select r.category_id, a.city_id, a.district_id
    into v_category_id, v_city_id, v_district_id
  from public.service_requests r
  join public.customer_addresses a
    on a.id = r.address_id
   and a.customer_id = r.customer_id
  where r.id = p_service_request_id;

  if not found then
    raise exception 'Service request or normalized address not found';
  end if;

  if v_category_id is null or v_city_id is null then
    raise exception 'Service request category and city are required';
  end if;

  select coalesce(array_agg(distinct u.id order by u.id), array[]::uuid[])
    into v_technician_ids
  from public.users u
  join public.technician_profiles tp
    on tp.user_id = u.id
  join public.technician_service_categories tsc
    on tsc.technician_id = u.id
   and tsc.category_id = v_category_id
  where u.role = 'technician'
    and u.is_active is true
    and tp.approval_status = 'approved'
    and tp.is_available is true
    and tsc.approval_status = 'approved'
    and t100_private.t154_g1_technician_payment_eligible(u.id)
    and exists (
      select 1
      from public.technician_service_areas tsa
      where tsa.technician_id = u.id
        and tsa.city_id = v_city_id
        and (tsa.district_id is null or tsa.district_id = v_district_id)
    );

  return v_technician_ids;
end
$function$;
