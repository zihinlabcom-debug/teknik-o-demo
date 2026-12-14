-- T154 G1 / A14 rollback for 20261219100000_t154_g1_a14_technician_payment_eligibility.sql.
-- NEVER automatic; needs its own explicit approval. Runs as postgres in one transaction. No data is changed: the
-- migration only adds guards and a read function, so removing them loses no rows. find_eligible_technicians is
-- restored byte-for-byte from the 20261218100000 catalog state.
begin;
drop trigger if exists t154_g1_availability_payment_gate on public.technician_profiles;
drop trigger if exists t154_g1_job_technician_payment_gate on public.service_jobs;
drop trigger if exists t154_g1_dispatch_candidate_payment_gate on public.service_dispatch_candidates;
create or replace function public.find_eligible_technicians(p_service_request_id uuid)
 RETURNS uuid[]
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
    and exists (
      select 1
      from public.technician_service_areas tsa
      where tsa.technician_id = u.id
        and tsa.city_id = v_city_id
        and (tsa.district_id is null or tsa.district_id = v_district_id)
    );

  return v_technician_ids;
end
$function$

;
drop function if exists public.t154_g1_technician_payment_gate(uuid);
drop function if exists t100_private.t154_g1_guard_availability();
drop function if exists t100_private.t154_g1_guard_job_technician();
drop function if exists t100_private.t154_g1_guard_dispatch_candidate();
drop function if exists t100_private.t154_g1_technician_payment_eligible(uuid);
commit;
