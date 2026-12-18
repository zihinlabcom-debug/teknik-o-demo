-- TEST Sandbox only. The existing three-round dispatcher owns the request lock.
-- Reserve a zero-fee financial finalization when the last round expires.
alter table public.t100_finalizations drop constraint t100_finalizations_source_check;
alter table public.t100_finalizations add constraint t100_finalizations_source_check
 check (source in ('customer_yes','timeout','admin_distribute','admin_refund','customer_cancel','technician_unavailable'));
alter table public.t100_finalizations drop constraint t100_finalizations_check1;
alter table public.t100_finalizations add constraint t100_finalizations_check1
 check ((source='admin_refund' and action='refund') or
        (source in ('customer_cancel','technician_unavailable') and action='cancel') or
        (source in ('customer_yes','timeout','admin_distribute') and action='distribute'));

-- An unavailable request closes operationally as soon as the free decision is reserved.
-- The finalization remains pending/unknown until the provider result is verified.
do $patch$
declare body text; previous text;
begin
 select pg_get_functiondef('t100_private.guard_terminal_request_resolution()'::regprocedure) into strict body;
 previous:=body;
 body:=replace(body,
  $old$then raise exception 'T100 financial resolution reserved'; end if;$old$,
  $new$and not (new.status='cancelled' and exists(
    select 1 from public.t100_finalizations f where f.service_request_id=new.id
    and f.source='technician_unavailable' and f.action='cancel' and f.amount=0))
  then raise exception 'T100 financial resolution reserved'; end if;$new$);
 if body=previous
 then raise exception 'Terminal guard patch failed'; end if;
 execute body;
end $patch$;

create function t100_private.t154_unavailable_cancel(p_request uuid,p_intent uuid) returns uuid
language plpgsql security definer set search_path='' as $$
declare v_id uuid;
begin
 perform 1 from public.service_requests where id=p_request for update;
 if not exists(select 1 from public.service_distribution_cycles c where c.service_request_id=p_request
   and c.status='exhausted' and c.current_round=3)
 or exists(select 1 from public.service_distribution_cycles c where c.service_request_id=p_request and c.status='active')
 or exists(select 1 from public.service_jobs j where j.service_request_id=p_request
   and j.status in ('assigned','in_progress','completed'))
 then return null; end if;
 if not exists(select 1 from public.finance_payment_intents i join t100_private.g8_scope g on g.intent_id=i.id
   join public.service_requests r on r.id=i.service_request_id
   join public.users u on u.id=r.customer_id and u.is_test and u.is_active
   where i.id=p_intent and i.service_request_id=p_request and i.purpose='initial'
   and i.environment='sandbox' and i.provider='iyzico' and i.status='authorized'
   and g.enrolled_by='g10_auto' and r.status not in ('cancelled','completed','technician_unavailable'))
 then return null; end if;
 if exists(select 1 from public.t100_finalizations where service_request_id=p_request)
 or exists(select 1 from public.finance_iyzico_operations where service_request_id=p_request
    and state in ('in_flight','unknown'))
 then return null; end if;
 insert into public.t100_finalizations(service_request_id,source,action,amount,intent_id)
 values(p_request,'technician_unavailable','cancel',0,p_intent) returning id into v_id;
 update public.service_requests set status='cancelled' where id=p_request;
 insert into public.operational_events(service_request_id,event_type,entity_type,entity_id,payload)
 values(p_request,'cancellation.technician_unavailable_pending','t100_finalization',v_id,
   jsonb_build_object('feeMinor',0,'financialState','pending'));
 return v_id;
end $$;
revoke all on function t100_private.t154_unavailable_cancel(uuid,uuid) from public,anon,authenticated,service_role;

-- A throttled, read-only provider check for the same unknown cancel. Signed PRE_AUTH
-- proves the hold is still visible; it does not prove cancellation or close finance.
create table t100_private.t154_cancel_observations(
 finalization_id uuid primary key references public.t100_finalizations(id),
 checked_at timestamptz not null,
 probe_operation_id text,
 outcome text,
 provider_phase text,
 signature_verified boolean,
 error_code text
);
revoke all on t100_private.t154_cancel_observations from public,anon,authenticated,service_role;

create function public.t154_claim_unknown_cancels(p_limit integer default 2) returns jsonb
language plpgsql security definer set search_path='' as $$
declare result jsonb;
begin
 if p_limit not between 1 and 5 then raise exception 'Invalid cancel probe limit'; end if;
 if not exists(select from public.finance_runtime_config where id=1 and provider='iyzico'
   and environment='sandbox' and gate_mode='test_only' and iyzico_sandbox_enabled)
 then return '[]'::jsonb; end if;
 with eligible as (
  select f.id,f.intent_id,i.customer_id,f.provider_operation_id
  from public.t100_finalizations f join public.finance_payment_intents i on i.id=f.intent_id
  left join t100_private.t154_cancel_observations o on o.finalization_id=f.id
  where f.source='technician_unavailable' and f.action='cancel' and f.amount=0
   and f.state='unknown' and f.provider_operation_id is not null
   and i.provider='iyzico' and i.environment='sandbox'
   and (o.checked_at is null or o.checked_at<clock_timestamp()-interval '15 minutes')
  order by f.created_at limit p_limit for update of f skip locked
 ), claimed as (
  insert into t100_private.t154_cancel_observations(finalization_id,checked_at)
  select id,clock_timestamp() from eligible
  on conflict(finalization_id) do update set checked_at=excluded.checked_at
  returning finalization_id
 )
 select coalesce(jsonb_agg(jsonb_build_object('id',e.id,'intentId',e.intent_id,
   'customerId',e.customer_id,'operationId',e.provider_operation_id)),'[]'::jsonb)
 into result from eligible e join claimed c on c.finalization_id=e.id;
 return result;
end $$;
revoke all on function public.t154_claim_unknown_cancels(integer) from public,anon,authenticated;
grant execute on function public.t154_claim_unknown_cancels(integer) to service_role;

create function public.t154_record_cancel_observation(p_id uuid,p_probe text,p_outcome text,
 p_phase text,p_signed boolean,p_error text) returns void
language plpgsql security definer set search_path='' as $$
begin
 if not exists(select 1 from public.t100_finalizations f join public.finance_iyzico_operations x
   on x.intent_id=f.intent_id and x.operation_id=p_probe and x.operation='retrieve'
   where f.id=p_id and f.source='technician_unavailable' and f.action='cancel'
   and f.state='unknown') then raise exception 'Cancel probe mismatch'; end if;
 update t100_private.t154_cancel_observations
 set probe_operation_id=p_probe,outcome=p_outcome,provider_phase=p_phase,
   signature_verified=p_signed,error_code=left(p_error,120)
 where finalization_id=p_id;
end $$;
revoke all on function public.t154_record_cancel_observation(uuid,text,text,text,boolean,text)
 from public,anon,authenticated;
grant execute on function public.t154_record_cancel_observation(uuid,text,text,text,boolean,text) to service_role;

do $patch$
declare body text; previous text;
begin
 select pg_get_functiondef('t100_private.g8_dispatch()'::regprocedure) into strict body;
 previous:=body;
 body:=replace(body,
  $old$and (r.issue_title like 'T154 G8 %' or exists(select from t100_private.g12_pilot p where p.service_request_id=r.id and 'dispatch'=any(p.features)))$old$,
  $new$and (g.enrolled_by='g10_auto' or r.issue_title like 'T154 G8 %' or exists(select from t100_private.g12_pilot p where p.service_request_id=r.id and 'dispatch'=any(p.features)))$new$);
 if body=previous then raise exception 'g8_dispatch scope patch failed'; end if;
 if strpos(body,'''g8_free_cancellation_review''')=0 then raise exception 'Unexpected g8_dispatch definition'; end if;
 previous:=body;
 body:=replace(body,
  $old$insert into public.finance_reconciliation_issues(service_request_id,intent_id,code)
    values(v.req,v.payment,'g8_free_cancellation_review') on conflict do nothing;$old$,
  $new$if t100_private.t154_unavailable_cancel(v.req,v.payment) is null then
    insert into public.finance_reconciliation_issues(service_request_id,intent_id,code)
    values(v.req,v.payment,'g8_free_cancellation_review') on conflict do nothing;
   end if;$new$);
 if body=previous then raise exception 'g8_dispatch patch failed'; end if;
 execute body;
end $patch$;
