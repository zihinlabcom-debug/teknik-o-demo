-- Lock the same request as the cancellation command before allowing a new assignment.
create function t100_private.g8_cancel_guard() returns trigger language plpgsql security definer set search_path='' as $$
declare req uuid;
begin
 if tg_table_name='service_dispatch_candidates' then
  select service_request_id into strict req from public.service_dispatches where id=new.dispatch_id;
 else req:=new.service_request_id; end if;
 perform 1 from public.service_requests where id=req for update;
 if exists(select from public.service_requests where id=req and status in ('cancelled','technician_unavailable'))
 or exists(select from public.t100_finalizations where service_request_id=req and action='cancel')
 or exists(select from public.finance_iyzico_operations where service_request_id=req and operation='cancel' and state in ('in_flight','unknown','succeeded'))
 then raise exception 'G8 cancellation fence';end if;
 if tg_table_name='service_dispatch_candidates' then
  if exists(select from t100_private.g8_scope g join public.finance_payment_intents i on g.intent_id=i.id where i.service_request_id=req)
   and (not exists(select from public.users where id=new.technician_id and is_test and is_active)
    or exists(select from public.service_jobs where service_request_id=req and technician_id=new.technician_id and status='cancelled'))
  then raise exception 'G8 candidate refused'; end if;
 end if;
 return new;
end $$;
revoke all on function t100_private.g8_cancel_guard from public,anon,authenticated,service_role;
create trigger g8_block_cancelled_jobs before insert or update of status on public.service_jobs
 for each row when (new.status='assigned') execute function t100_private.g8_cancel_guard();
create trigger g8_block_cancelled_rounds before insert or update of status on public.service_distribution_cycles
 for each row when (new.status='active') execute function t100_private.g8_cancel_guard();
create trigger g8_block_cancelled_offers before insert or update of status on public.service_dispatch_candidates
 for each row when (new.status='offered') execute function t100_private.g8_cancel_guard();

-- Retain the deployed three-round policy. Never sweep historical due cycles.
CREATE OR REPLACE FUNCTION t100_private.g8_round(req uuid)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_cycle public.service_distribution_cycles%rowtype;
  v_dispatch_id uuid;
  v_processed integer:=0;
begin
  for v_cycle in
    select c.*
    from public.service_distribution_cycles c join public.service_requests r on r.id=c.service_request_id
    where c.service_request_id=req and c.status='active'
      and next_round_at is not null
      and next_round_at<=now()
    order by next_round_at
    limit 100
    for update of r skip locked
  loop
    if exists(
      select 1
      from public.service_jobs
      where service_request_id=v_cycle.service_request_id
        and status in ('assigned','in_progress')
    ) then
      update public.service_distribution_cycles
      set
        status='accepted',
        next_round_at=null,
        closed_at=coalesce(closed_at,now())
      where id=v_cycle.id;

      v_processed:=v_processed+1;
      continue;
    end if;

    v_dispatch_id:=null;

    select id
      into v_dispatch_id
    from public.service_dispatches
    where distribution_cycle_id=v_cycle.id
      and status in ('pending','broadcasting')
    order by round_no desc
    limit 1
    for update;

    -- Close the old dispatch before locking technicians for the next round.
    -- This keeps lock order compatible with availability changes.
    if found then
      update public.service_dispatches
      set
        status='expired',
        closed_at=coalesce(closed_at,now())
      where id=v_dispatch_id;
    end if;

    if v_cycle.current_round>=3 then
      if v_dispatch_id is not null then
        update public.service_dispatch_candidates
        set
          status='expired',
          responded_at=coalesce(responded_at,now())
        where dispatch_id=v_dispatch_id
          and status='offered';
      end if;

      update public.service_distribution_cycles
      set
        status='exhausted',
        next_round_at=null,
        closed_at=coalesce(closed_at,now())
      where id=v_cycle.id;

      insert into public.operational_events(
        service_request_id,
        event_type,
        entity_type,
        entity_id,
        payload
      )
      values(
        v_cycle.service_request_id,
        'distribution.exhausted',
        'service_distribution_cycle',
        v_cycle.id,
        jsonb_build_object(
          'distribution_cycle_id',v_cycle.id,
          'rounds',3
        )
      );
    else
      perform public.open_service_distribution_round(v_cycle.id);

      if v_dispatch_id is not null then
        update public.service_dispatch_candidates
        set
          status='expired',
          responded_at=coalesce(responded_at,now())
        where dispatch_id=v_dispatch_id
          and status='offered';
      end if;
    end if;

    v_processed:=v_processed+1;
  end loop;

  return v_processed;
end;
$function$
;
revoke all on function t100_private.g8_round from public,anon,authenticated,service_role;
create function t100_private.g8_dispatch() returns void language plpgsql set search_path='' as $$
declare v record; job uuid;
begin
 for v in select r.id req,i.id payment from t100_private.g8_scope g
 join public.finance_payment_intents i on i.id=g.intent_id and i.environment='sandbox' and i.status='authorized' and i.purpose='initial'
 join public.service_requests r on r.id=i.service_request_id and r.issue_title like 'T154 G8 %'
 join public.users u on r.customer_id=u.id and u.is_test and u.is_active
 where not exists(select from public.t100_finalizations where service_request_id=r.id)
 and not exists(select from public.finance_iyzico_operations where service_request_id=r.id and state in ('unknown','in_flight'))
 and not exists(select from public.service_additional_cost_requests where service_request_id=r.id and status='customer_accepted')
 and (exists(select from public.service_distribution_cycles where service_request_id=r.id and status='active' and next_round_at<=now())
 or exists(select from public.service_jobs where service_request_id=r.id and status='assigned' and assigned_at+interval '1 hour'<now()))
 order by r.created_at limit 10 for update of r skip locked
 loop
  select j.id into job from public.service_jobs j join public.users t on t.id=j.technician_id and t.is_test
  where j.service_request_id=v.req and j.status='assigned' and j.assignment_source<>'admin_manual'
  and j.assigned_at+interval '1 hour'<now() and not exists(select from public.service_appointments a where a.job_id=j.id and a.status in ('scheduled','confirmed'))
  limit 1;
  if job is not null then perform public.timeout_service_job_for_missing_appointment(job);end if;
  perform t100_private.g8_round(v.req);
  if exists(select from public.service_distribution_cycles where service_request_id=v.req and status='exhausted')
    and not exists(select from public.service_distribution_cycles where service_request_id=v.req and status='active')
    and not exists(select from public.service_jobs where service_request_id=v.req and status in ('assigned','in_progress','completed'))
  then
   insert into public.finance_reconciliation_issues(service_request_id,intent_id,code)
    values(v.req,v.payment,'g8_free_cancellation_review') on conflict do nothing;
  end if;
 end loop;
end $$;
revoke all on function t100_private.g8_dispatch from public,anon,authenticated,service_role;
do $patch$
declare body text; before_text text; after_text text;
begin
 select pg_get_functiondef(oid) into strict body from pg_proc where pronamespace='public'::regnamespace and proname='t154_test_watch';
 before_text:=$old$ perform t100_private.g8_daily(stamp);$old$;
 after_text:=$new$ perform t100_private.g8_daily(stamp);
 perform t100_private.g8_dispatch();$new$;
 if array_length(string_to_array(body,before_text),1) is distinct from 2 then raise exception 'Unexpected t154_test_watch definition'; end if;
 body:=replace(body,before_text,after_text);
 execute body;
 select pg_get_functiondef(oid) into strict body from pg_proc where pronamespace='public'::regnamespace and proname='accept_service_dispatch';
 before_text:=$old$  select distribution_cycle_id$old$;
 after_text:=$new$  perform 1 from public.service_requests r join public.service_dispatches d on d.service_request_id=r.id
    where d.id=p_dispatch_id for update of r;
  select distribution_cycle_id$new$;
 if array_length(string_to_array(body,before_text),1) is distinct from 2 then raise exception 'Unexpected accept_service_dispatch definition'; end if;
 body:=replace(body,before_text,after_text);
 execute body;
end $patch$;
