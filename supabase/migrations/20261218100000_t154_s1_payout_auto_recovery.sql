-- T154 S1 — automatic payout recovery and replanning (closes the T154 S1 §13.5 gap).
-- 1. A released item (latest assignment superseded/failed after an audited release) gets its next revision planned by
--    the payout tick; before this only the first registration ever called t154_payout_plan_assignment.
-- 2. A blocked assignment is released automatically ONLY when a signed item_retrieve proved that none of its item_update
--    attempts landed (every one 'not_applied' with resolution evidence), iyzico has not approved the item and no
--    mutation is unresolved. Bounded: at most 2 automatic releases per item, cooling down 15 min then 60 min after the
--    block; then the open issue stays for a human. Every other block code keeps needing a human (see §0 below).
-- 3. Every automatic step is recorded in an append-only table; failed replans back off and open
--    marketplace_replan_failed after 5 failures (the admin resolve_issue action restarts the count).
-- No provider call happens here. Amounts, target and the 24 h hold keep coming from server rows inside
-- t154_payout_plan_assignment and the A5 assignment guard (unchanged).
--
-- §0 Classification (documentation; enforced by t154_payout_recover):
--   automatic   : released items (admin release_for_replan / this function) -> replan;
--                 blocked marketplace_item_update_exhausted with signed not_applied proof for every update attempt.
--   transient   : item_retrieve unsigned / provider unknown -> existing A6 backoff (unchanged).
--   needs human : marketplace_payout_mismatch, marketplace_approve_refused_*, marketplace_refund_review,
--                 marketplace_item_approve_unresolved, *_declined (failed), any unresolved (in_flight/unknown/accepted)
--                 mutation, iyzico-approved items, items past the automatic release cap.
begin;

do $$ begin
  if to_regprocedure('public.t154_payout_plan_assignment(uuid)') is null
     or to_regclass('public.finance_payout_admin_actions') is null then
    raise exception 'T154 S1 recovery needs A6 (20261216100000)'; end if;
  if to_regclass('public.finance_payout_recovery_events') is not null then
    raise exception 'T154 S1 recovery is already applied'; end if;
end $$;

-- 1. Append-only recovery log -------------------------------------------------------------------------------------------
create table public.finance_payout_recovery_events(
  id                 uuid primary key default gen_random_uuid(),
  item_id            uuid not null references public.finance_payment_items(id) on delete no action,
  intent_id          uuid not null references public.finance_payment_intents(id) on delete no action,
  from_assignment_id uuid not null references public.finance_payout_assignments(id) on delete no action,
  to_assignment_id   uuid references public.finance_payout_assignments(id) on delete no action,
  kind               text not null check (kind in ('auto_release','replan')),
  outcome            text not null check (outcome in ('released','planned','failed')),
  code               text check (code is null or code ~ '^[a-z0-9_]{3,100}$'),
  created_at         timestamptz not null default clock_timestamp(),
  constraint finance_payout_recovery_shape_check check (
    (kind='auto_release' and outcome='released' and to_assignment_id is null)
    or (kind='replan' and outcome='planned' and to_assignment_id is not null and code is null)
    or (kind='replan' and outcome='failed' and to_assignment_id is null and code is not null))
);
create index finance_payout_recovery_item_idx on public.finance_payout_recovery_events(item_id,created_at desc);
create unique index finance_payout_recovery_one_release_uq on public.finance_payout_recovery_events(from_assignment_id)
  where kind='auto_release';
create unique index finance_payout_recovery_one_plan_uq on public.finance_payout_recovery_events(from_assignment_id)
  where outcome='planned';
create trigger finance_payout_recovery_events_append_only before update or delete on public.finance_payout_recovery_events
  for each row execute function public.finance_audit_rows_append_only();

-- 2. Planning: a new revision also after an automatic release (otherwise byte-for-byte the A6 function) ----------------
create or replace function public.t154_payout_plan_assignment(p_item_id uuid) returns uuid
language plpgsql security definer set search_path='' as $$
declare it public.finance_payment_items%rowtype; f public.t100_finalizations%rowtype; j public.service_jobs%rowtype;
  e jsonb; split jsonb; pv integer; existing uuid; id_out uuid; rev integer; tech bigint;
  latest public.finance_payout_assignments%rowtype;
begin
  if not public.t154_payout_runtime_ready() then raise exception 'T154 marketplace disabled'; end if;
  select * into it from public.finance_payment_items where id=p_item_id for update;
  if it.id is null then raise exception 'T154 payout item missing'; end if;
  select id into existing from public.finance_payout_assignments where item_id=it.id and state not in ('superseded','failed');
  if existing is not null then return existing; end if;
  select * into latest from public.finance_payout_assignments where item_id=it.id order by assignment_revision desc limit 1;
  if latest.id is not null and (it.provider_transaction_status=2
     or not (exists(select 1 from public.finance_payout_admin_actions x where x.assignment_id=latest.id and x.action='release_for_replan')
             or exists(select 1 from public.finance_payout_recovery_events r where r.from_assignment_id=latest.id
                       and r.kind='auto_release'))
     or exists(select 1 from public.finance_marketplace_operations o where o.assignment_id=latest.id
               and o.operation<>'item_retrieve' and o.state in ('in_flight','unknown','accepted')))
  then raise exception 'T154 payout item needs manual review before a new assignment'; end if;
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
  rev:=coalesce(latest.assignment_revision,0)+1;
  insert into public.finance_payout_assignments(item_id,finalization_id,job_id,technician_id,target_submerchant_id,
    policy_version,paid_minor,technician_minor,platform_minor,submerchant_price_minor,state,assignment_revision)
  values(it.id,f.id,j.id,j.technician_id,(e->>'submerchantId')::uuid,pv,it.paid_price_minor,tech,
    (split->>'platformMinor')::bigint,public.t154_submerchant_price_for(tech,it.item_price_minor,it.paid_price_minor),
    'planned',rev) returning id into id_out;
  return id_out;
end $$;

-- 3. The recovery step of the payout tick --------------------------------------------------------------------------------
-- Returns counts only: {released, planned, failed, held}. Rows locked by another worker are skipped; every item is
-- handled in its own subtransaction so one failure never blocks the others.
create function public.t154_payout_recover(p_limit integer) returns jsonb
language plpgsql volatile security definer set search_path='' as $$
declare lim integer:=greatest(1,least(coalesce(p_limit,10),50)); now_ts timestamptz:=clock_timestamp();
  a public.finance_payout_assignments%rowtype; it public.finance_payment_items%rowtype; r record;
  n_released integer:=0; n_planned integer:=0; n_failed integer:=0; n_held integer:=0;
  prior integer; new_id uuid; v_code text; fails integer; reopened timestamptz;
begin
  if not public.t154_payout_runtime_ready() then
    return jsonb_build_object('released',0,'planned',0,'failed',0,'held',0); end if;

  -- 3a. automatic release of proven-not-applied update exhaustion
  for a in
    select x.* from public.finance_payout_assignments x
    where x.state='blocked' and x.block_code='marketplace_item_update_exhausted'
    order by x.updated_at, x.id limit lim for update skip locked
  loop
    select * into it from public.finance_payment_items where id=a.item_id;
    select count(*) into prior from public.finance_payout_recovery_events e
      where e.item_id=a.item_id and e.kind='auto_release';
    if it.provider_transaction_status=2
       or exists(select 1 from public.finance_marketplace_operations o where o.assignment_id=a.id
                 and o.operation<>'item_retrieve' and o.state in ('in_flight','unknown','accepted'))
       or exists(select 1 from public.finance_marketplace_operations o where o.assignment_id=a.id
                 and o.operation='item_approve')
       or not exists(select 1 from public.finance_marketplace_operations o where o.assignment_id=a.id
                     and o.operation='item_update')
       or exists(select 1 from public.finance_marketplace_operations o where o.assignment_id=a.id and o.operation='item_update'
                 and (o.state<>'not_applied' or o.resolution_evidence_operation_id is null))
       or prior>=2
    then n_held:=n_held+1; continue; end if;
    if a.updated_at+(case when prior=0 then interval '15 minutes' else interval '60 minutes' end)>now_ts then
      n_held:=n_held+1; continue; end if;
    update public.finance_payout_assignments set state='superseded',block_code=null,lease_token=null,lease_expires_at=null
      where id=a.id;
    insert into public.finance_payout_recovery_events(item_id,intent_id,from_assignment_id,kind,outcome,code)
      values(a.item_id,it.intent_id,a.id,'auto_release','released','marketplace_item_update_exhausted');
    update public.finance_reconciliation_issues set status='resolved',resolved_at=clock_timestamp(),
      detail=detail||jsonb_build_object('resolvedBy','t154_auto_recovery','assignmentId',a.id)
      where intent_id=it.intent_id and code='marketplace_item_update_exhausted' and status='open';
    n_released:=n_released+1;
  end loop;

  -- 3b. replan released items: no live assignment, latest released by an admin or by 3a, no planned successor yet
  for r in
    select i.id as item_id, i.intent_id, l.id as latest_id
    from public.finance_payment_items i
    join lateral (select x.* from public.finance_payout_assignments x where x.item_id=i.id
                  order by x.assignment_revision desc limit 1) l on true
    where l.state in ('superseded','failed')
      and (exists(select 1 from public.finance_payout_admin_actions x where x.assignment_id=l.id and x.action='release_for_replan')
           or exists(select 1 from public.finance_payout_recovery_events e where e.from_assignment_id=l.id and e.kind='auto_release'))
      and not exists(select 1 from public.finance_reconciliation_issues q where q.intent_id=i.intent_id
                     and q.code='marketplace_replan_failed' and q.status='open')
    order by l.updated_at, i.id limit lim
    for update of i skip locked
  loop
    select max(q.resolved_at) into reopened from public.finance_reconciliation_issues q
      where q.intent_id=r.intent_id and q.code='marketplace_replan_failed' and q.status='resolved';
    select count(*) into fails from public.finance_payout_recovery_events e
      where e.from_assignment_id=r.latest_id and e.outcome='failed' and (reopened is null or e.created_at>reopened);
    if fails>0 and (select max(e.created_at) from public.finance_payout_recovery_events e
                    where e.from_assignment_id=r.latest_id and e.outcome='failed')
                   +make_interval(secs=>least(300*power(2,fails-1),3600)::integer)>now_ts
    then n_held:=n_held+1; continue; end if;
    begin
      new_id:=public.t154_payout_plan_assignment(r.item_id);
      insert into public.finance_payout_recovery_events(item_id,intent_id,from_assignment_id,to_assignment_id,kind,outcome)
        values(r.item_id,r.intent_id,r.latest_id,new_id,'replan','planned');
      n_planned:=n_planned+1;
    exception when others then
      v_code:=case
        when sqlerrm ~* 'marketplace disabled' then 'replan_marketplace_disabled'
        when sqlerrm ~* 'manual review' then 'replan_needs_review'
        when sqlerrm ~* 'not eligible' then 'replan_target_not_eligible'
        when sqlerrm ~* 'finalization not verified' then 'replan_finalization_unverified'
        when sqlerrm ~* 'job is not completed' then 'replan_job_not_completed'
        else 'replan_failed' end;
      insert into public.finance_payout_recovery_events(item_id,intent_id,from_assignment_id,kind,outcome,code)
        values(r.item_id,r.intent_id,r.latest_id,'replan','failed',v_code);
      if fails+1>=5 then
        perform public.t154_payout_open_issue(r.intent_id,'marketplace_replan_failed',
          jsonb_build_object('assignmentId',r.latest_id,'failures',fails+1,'lastCode',v_code));
      end if;
      n_failed:=n_failed+1;
    end;
  end loop;
  return jsonb_build_object('released',n_released,'planned',n_planned,'failed',n_failed,'held',n_held);
end $$;

-- 4. Privileges ---------------------------------------------------------------------------------------------------------
alter table public.finance_payout_recovery_events enable row level security;
revoke all on public.finance_payout_recovery_events from public,anon,authenticated,service_role;
grant select on public.finance_payout_recovery_events to service_role;
revoke all on function public.t154_payout_recover(integer),public.t154_payout_plan_assignment(uuid)
  from public,anon,authenticated,service_role;
grant execute on function public.t154_payout_recover(integer),public.t154_payout_plan_assignment(uuid) to service_role;

-- 5. Self-check ---------------------------------------------------------------------------------------------------------
do $$ begin
  if exists(select 1 from public.finance_payout_recovery_events) then
    raise exception 'T154 S1 recovery self-check: unexpected recovery rows'; end if;
  if has_function_privilege('anon','public.t154_payout_recover(integer)','EXECUTE')
     or has_function_privilege('authenticated','public.t154_payout_recover(integer)','EXECUTE')
     or has_function_privilege('authenticated','public.t154_payout_plan_assignment(uuid)','EXECUTE')
     or not has_function_privilege('service_role','public.t154_payout_recover(integer)','EXECUTE')
     or has_table_privilege('service_role','public.finance_payout_recovery_events','INSERT')
     or has_table_privilege('authenticated','public.finance_payout_recovery_events','SELECT')
  then raise exception 'T154 S1 recovery self-check: privilege residue'; end if;
end $$;

commit;
