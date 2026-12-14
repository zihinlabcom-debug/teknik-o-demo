-- T154 G1 R2 / C06 (locked founder decision): once the customer has ACCEPTED an additional cost, the customer can no
-- longer cancel the order directly, whatever the payment outcome (pending, started, unknown, succeeded, failed,
-- three attempts exhausted, finance review). Not accepted / rejected: the existing cancellation policy applies.
-- The customer keeps the right to report a problem and ask for an admin review (policy action 'review' ->
-- t100_open_cancellation_review). Admin decisions, technician cancellation and H-12 guards are unchanged.
-- Two layers: (1) the policy every UI/API/mobile client reads, (2) a trigger that refuses any direct customer
-- cancellation row (old clients, stale policy versions, races). Both run after the service_requests row lock
-- that stage10_customer_decide_additional_cost also takes, so acceptance and cancellation are serialized.

alter function public.t100_cancellation_policy(uuid,uuid) set schema t100_private;
alter function t100_private.t100_cancellation_policy(uuid,uuid) rename to pre_t154_r2_cancellation_policy;
revoke all on function t100_private.pre_t154_r2_cancellation_policy(uuid,uuid) from public,anon,authenticated,service_role;

create function t100_private.t154_r2_additional_cost_accepted(p_request_id uuid) returns boolean
language sql stable security definer set search_path='' as $$
  select exists(select 1 from public.t142_additional_cost_cases c
                where c.service_request_id=p_request_id and c.decision='accepted');
$$;
revoke all on function t100_private.t154_r2_additional_cost_accepted(uuid) from public,anon,authenticated,service_role;

create function public.t100_cancellation_policy(p_request_id uuid,p_actor_id uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare base jsonb; core jsonb;
begin
  base:=t100_private.pre_t154_r2_cancellation_policy(p_request_id,p_actor_id); -- takes the request row lock first
  if base->>'actorRole'='customer' and base->>'action' in('cancel','review')
     and t100_private.t154_r2_additional_cost_accepted(p_request_id) then
    core:=(base-'version'-'serverNow')||jsonb_build_object('action','review','feeMinor',0,'cancelLock','additional_cost_accepted');
    return core||jsonb_build_object('version',md5(core::text),'serverNow',base->'serverNow');
  end if;
  return base;
end $$;
revoke all on function public.t100_cancellation_policy(uuid,uuid) from public,anon,authenticated;
grant execute on function public.t100_cancellation_policy(uuid,uuid) to service_role;

create function t100_private.t154_r2_customer_cancel_lock() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if new.source='customer_cancel' then
    perform 1 from public.service_requests where id=new.service_request_id for update;
    if t100_private.t154_r2_additional_cost_accepted(new.service_request_id) then
      raise exception 'T154 additional cost accepted; direct customer cancellation closed';
    end if;
  end if;
  return new;
end $$;
revoke all on function t100_private.t154_r2_customer_cancel_lock() from public,anon,authenticated,service_role;
create trigger t154_r2_customer_cancel_lock before insert on public.t100_finalizations
  for each row execute function t100_private.t154_r2_customer_cancel_lock();
