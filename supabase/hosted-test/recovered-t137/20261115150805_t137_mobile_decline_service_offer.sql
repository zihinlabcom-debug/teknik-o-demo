-- REVIEW CANDIDATE ONLY. No database or fixture execution approval yet.
-- Preserves the existing decline -> per-request exclusion trigger/redispatch rule.
begin;
create function public.mobile_decline_service_offer(p_actor_id uuid,p_dispatch_id uuid)
returns uuid language plpgsql security invoker set search_path='' set lock_timeout='2s' as $$
declare d public.service_dispatches%rowtype;c public.service_dispatch_candidates%rowtype;cycle_id uuid;
begin
 if p_dispatch_id is null or not exists(select 1 from public.users where id=p_actor_id and role='technician' and is_active and is_test) then raise exception 'Mobile actor denied';end if;
 -- Reject foreign offers before acquiring parent locks.
 if not exists(select 1 from public.service_dispatch_candidates where dispatch_id=p_dispatch_id and technician_id=p_actor_id and status in ('offered','declined')) then raise exception 'Own offered candidate required';end if;
 select distribution_cycle_id into cycle_id from public.service_dispatches where id=p_dispatch_id;
 if not found then raise exception 'Offer unavailable';end if;
 -- Same cycle -> dispatch -> candidate ordering as canonical acceptance.
 if cycle_id is not null then
  perform 1 from public.service_distribution_cycles where id=cycle_id for update;
  if not found then raise exception 'Offer cycle unavailable';end if;
 end if;
 select * into d from public.service_dispatches where id=p_dispatch_id for update;
 if not found then raise exception 'Offer unavailable';end if;
 select * into c from public.service_dispatch_candidates where dispatch_id=p_dispatch_id and technician_id=p_actor_id for update;
 if not found then raise exception 'Own offered candidate required';end if;
 if c.status<>'declined' then
  if c.status<>'offered' or d.status not in ('pending','broadcasting') then raise exception 'Offer closed';end if;
  if d.expires_at is not null and d.expires_at<=clock_timestamp() then raise exception 'Offer expired';end if;
  update public.service_dispatch_candidates set status='declined',responded_at=clock_timestamp() where id=c.id;
 end if;
 if not exists(select 1 from public.service_request_technician_exclusions where service_request_id=d.service_request_id and technician_id=p_actor_id) then raise exception 'Canonical decline exclusion not recorded';end if;
 return c.id;
end $$;
revoke all on function public.mobile_decline_service_offer(uuid,uuid) from public,anon,authenticated;
grant execute on function public.mobile_decline_service_offer(uuid,uuid) to service_role;
commit;
;
