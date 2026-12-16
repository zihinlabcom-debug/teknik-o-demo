create table t100_private.g8_extra (
 cost_id uuid primary key references public.service_additional_cost_requests,
 target bigint not null check(target between 1 and 96000000),
 sale bigint generated always as ((target*100+48)/96) stored
);
alter table t100_private.g8_extra enable row level security;
revoke all on t100_private.g8_extra from public,anon,authenticated,service_role;

create function public.t154_test_extra(p_job_id uuid,p_technician_id uuid,p_amount numeric,p_reason text,p_idempotency_key text,p_evidence jsonb)
returns uuid language plpgsql security definer set search_path='' as $$
declare t bigint:=p_amount*100; c uuid;
begin
 if not public.t154_payout_runtime_ready() or p_amount*100<>t or t not between 1 and 96000000 or not exists(
 select from public.service_jobs j join public.service_requests r on r.id=j.service_request_id
 join public.users u on u.id=r.customer_id and u.is_test and u.is_active
 join public.users v on v.id=j.technician_id and v.is_test and v.is_active
 where j.id=p_job_id and j.technician_id=p_technician_id and r.issue_title like 'T154 G8 %')
 then raise exception 'G8 test scope'; end if;
 perform pg_advisory_xact_lock(hashtextextended(p_technician_id::text||p_idempotency_key,0));
 if exists(select from public.service_additional_cost_requests x where x.technician_id=p_technician_id and x.idempotency_key=p_idempotency_key
 and not exists(select from t100_private.g8_extra e where e.cost_id=x.id and e.target=t and x.job_id=p_job_id and x.reason=p_reason))
 then raise exception 'G8 quote conflict'; end if;
 c:=public.stage10_create_additional_cost(p_job_id,p_technician_id,((t*100+48)/96)/100.0,p_reason,p_idempotency_key,p_evidence);
 insert into t100_private.g8_extra(cost_id,target) values(c,t) on conflict do nothing;
 if not exists(select from t100_private.g8_extra e join public.service_additional_cost_requests x on x.id=e.cost_id
 where e.cost_id=c and e.target=t and e.sale=x.requested_amount*100 and x.job_id=p_job_id and x.status='pending_admin')
 then raise exception 'G8 inconsistent quote'; end if;
 return c;
end $$;
revoke all on function public.t154_test_extra from public,anon,authenticated;
grant execute on function public.t154_test_extra to service_role;

create function t100_private.g8_split(total bigint,pv integer,it public.finance_payment_items)
returns jsonb language plpgsql stable set search_path='' as $$
declare e t100_private.g8_extra; s jsonb:=public.finance_marketplace_split_for(total,pv,it.purpose);
begin
 select a.* into e from public.finance_payment_intents i join t100_private.g8_extra a on a.cost_id=i.additional_cost_id where i.id=it.intent_id;
 if not found then return s; end if;
 if it.purpose<>'additional' or e.sale<>total then raise exception 'G8 amount mismatch';end if;
 return s||jsonb_build_object('technicianBps',9600,'technicianMinor',e.target,'platformMinor',total-e.target);
end $$;
revoke all on function t100_private.g8_split from public,anon,authenticated,service_role;
do $patch$
declare body text; before_text text; after_text text;
begin
 select pg_get_functiondef(oid) into strict body from pg_proc where pronamespace='public'::regnamespace and proname='t154_guard_payout_assignment';
 before_text:=$old$public.finance_marketplace_split_for(new.paid_minor,new.policy_version,it.purpose)$old$;
 after_text:=$new$t100_private.g8_split(new.paid_minor,new.policy_version,it)$new$;
 if array_length(string_to_array(body,before_text),1) is distinct from 2 then raise exception 'Unexpected t154_guard_payout_assignment definition'; end if;
 body:=replace(body,before_text,after_text);
 execute body;
 select pg_get_functiondef(oid) into strict body from pg_proc where pronamespace='public'::regnamespace and proname='t154_payout_plan_assignment';
 before_text:=$old$public.finance_marketplace_split_for(it.paid_price_minor,pv,it.purpose)$old$;
 after_text:=$new$t100_private.g8_split(it.paid_price_minor,pv,it)$new$;
 if array_length(string_to_array(body,before_text),1) is distinct from 2 then raise exception 'Unexpected t154_payout_plan_assignment definition'; end if;
 body:=replace(body,before_text,after_text);
 execute body;
 select pg_get_functiondef(oid) into strict body from pg_proc where pronamespace='public'::regnamespace and proname='t154_payout_claim_mutation';
 before_text:=$old$
  if p_operation='item_update' then$old$;
 after_text:=$new$
  if p_operation='item_update' then
    if exists(select from public.finance_marketplace_operations o where o.item_id=a.item_id
      and o.operation='item_update' and o.error_code='5224'
      and o.target_key_sha256=p_target_key_sha256 and o.submerchant_price_minor=p_submerchant_price_minor)
    then
      perform public.t154_payout_block(a.id,'marketplace_item_update_exhausted');
      return jsonb_build_object('kind','refused','code','marketplace_item_update_exhausted','blocked',true);
    end if;$new$;
 if array_length(string_to_array(body,before_text),1) is distinct from 2 then raise exception 'Unexpected t154_payout_claim_mutation definition'; end if;
 body:=replace(body,before_text,after_text);
 execute body;
end $patch$;
