-- T154 (kalan işler §3, O1): a second partial refund decision recorded before the single-partial rule
-- (founder decision 18.12.2026) can never be continued. When it was never sent to iyzico, an admin closes it
-- through this function. No provider call, no money movement, no ledger row, no deleted history.
--
-- Closing requires all of these, checked in the database:
--  * the decision is a partial refund and an earlier partial refund of the same order is in force (rule violation);
--  * the refund was written ahead and never dispatched (g10_refund_progress.dispatched_at is null), its refund
--    operation (if any) is still the unsigned write-ahead row in_flight, and no marketplace adjustment exists for it;
--  * a signed item_retrieve of the order's payout assignment, newer than the last attempt of this decision, shows the
--    technician share still equal to the share before the decision (so the second deduction was never applied).
-- The never-sent refund operation moves to the terminal state 'not_sent' (only through this function), the decision is
-- marked declined with the share restored (nothing to restore: proven unchanged), and an audit row keeps the evidence.
-- g8_effective nets the payout only by refunds that really happened: a closed, never-sent decision is left out.

create table t100_private.g13_unsent_closure(
 decision_id uuid primary key references public.t154_refund_decisions(id),
 intent_id uuid not null references public.finance_payment_intents(id),
 refund_operation_id text unique,
 evidence_operation_id text not null,
 share_minor bigint not null check (share_minor>=0),
 admin_id uuid not null,
 reason text not null check (length(btrim(reason)) between 20 and 1000),
 closed_at timestamptz not null default clock_timestamp());
revoke all on t100_private.g13_unsent_closure from public,anon,authenticated,service_role;

alter table public.finance_iyzico_operations drop constraint finance_iyzico_operations_state_check;
alter table public.finance_iyzico_operations add constraint finance_iyzico_operations_state_check check (
 ((state='in_flight') and (claim_token is not null) and (error_code is null))
 or ((state='unknown') and (claim_token is null))
 or ((state=any(array['succeeded','declined'])) and (claim_token is null) and signature_verified)
 or ((state='report_verified') and (operation=any(array['cancel','refund'])) and (claim_token is null) and (not signature_verified))
 or ((state='report_declined') and (operation='direct_charge') and (claim_token is null) and (not signature_verified)
     and (error_code='10051') and (payment_id is null))
 or ((state='not_sent') and (operation='refund') and (claim_token is null) and (not signature_verified)
     and (error_code='g13_unsent_policy_closed')));

-- 'not_sent' is terminal and exists only for a refund closed through t154_close_unsent_second_partial.
create function t100_private.g13_guard_not_sent() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if old.state='not_sent' and new.state is distinct from 'not_sent' then raise exception 'T154 not_sent is terminal'; end if;
 if new.state='not_sent' and old.state is distinct from 'not_sent' and (old.state<>'in_flight' or old.signature_verified
    or not exists(select from t100_private.g13_unsent_closure c where c.refund_operation_id=new.operation_id))
 then raise exception 'T154 not_sent requires a recorded closure'; end if;
 return new;
end $$;
revoke all on function t100_private.g13_guard_not_sent() from public,anon,authenticated,service_role;
create trigger guard_not_sent before update of state on public.finance_iyzico_operations
 for each row execute function t100_private.g13_guard_not_sent();

create function public.t154_close_unsent_second_partial(p_admin uuid,p_decision uuid,p_reason text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare d public.t154_refund_decisions; g t100_private.g10_refund_progress; o public.finance_iyzico_operations;
 i public.finance_payment_intents; it public.finance_payment_items; ev public.finance_marketplace_operations;
 booked bigint; key text; after timestamptz;
begin
 if not public.stage10_active_role(p_admin,'admin') or not exists(select from public.users where id=p_admin and is_test and is_active)
 then raise exception 'T154 forbidden'; end if;
 if p_reason is null or length(btrim(p_reason)) not between 20 and 1000 then raise exception 'T154 reason required'; end if;
 select * into d from public.t154_refund_decisions where id=p_decision for update;
 if d.id is null then raise exception 'T154 decision not found'; end if;
 if exists(select from t100_private.g13_unsent_closure where decision_id=d.id) then
  return jsonb_build_object('closed',true,'replayed',true);
 end if;
 select * into i from public.finance_payment_intents where id=d.intent_id for update;
 select * into g from t100_private.g10_refund_progress where decision_id=d.id for update;
 -- only a second partial refund refused by the single-partial rule
 if d.amount_minor<=0 or coalesce(d.g7_full,d.allocation->>'decision'='full_refund',false)
    or not t100_private.g10_partial_used(i.service_request_id,d.created_at,d.id)
 then raise exception 'T154 not a blocked second partial refund'; end if;
 -- written ahead, never dispatched, never applied
 if g.decision_id is null or not g.write_ahead or g.dispatched_at is not null
    or g.stage in ('dispatching','provider_answered','applied','declined','booked')
    or exists(select from public.t154_marketplace_adjustments j where j.decision_id=d.id)
 then raise exception 'T154 refund may have been sent'; end if;
 key:=t100_private.t154_refund_key(d.intent_id,d.id);
 select * into o from public.finance_iyzico_operations where operation_id=key for update;
 if o.id is not null and (o.operation<>'refund' or o.state<>'in_flight' or o.signature_verified) then
  raise exception 'T154 refund operation not a write-ahead row'; end if;
 -- the order's own booked refunds are the only refunds at the provider side of this intent
 select coalesce(sum(total_minor),0) into booked from public.t154_marketplace_adjustments where intent_id=i.id and kind='refund';
 if booked<>round(i.refunded_amount*100) or exists(select from public.finance_iyzico_operations x
    where x.intent_id=i.id and x.operation='refund' and x.operation_id<>key and x.state<>'succeeded')
 then raise exception 'T154 other refund unresolved'; end if;
 -- fresh signed provider evidence: the share was never reduced by this decision
 after:=greatest(d.created_at,g.updated_at,coalesce(g.last_checked_at,d.created_at));
 select * into it from public.finance_payment_items t where t.intent_id=i.id and t.purpose='service' limit 1;
 select * into ev from public.finance_marketplace_operations m where m.assignment_id=d.assignment_id
  and m.operation='item_retrieve' and m.state='succeeded' and m.signature_verified and m.created_at>after
  order by m.created_at desc, m.id desc limit 1;
 if ev.id is null or g.share_before is null or ev.observed_submerchant_price_minor is distinct from g.share_before
    or ev.observed_payout_minor is distinct from g.share_before
    or ev.observed_payment_transaction_id is distinct from it.payment_transaction_id
 then raise exception 'T154 signed share evidence missing'; end if;
 insert into t100_private.g13_unsent_closure(decision_id,intent_id,refund_operation_id,evidence_operation_id,share_minor,admin_id,reason)
 values(d.id,i.id,case when o.id is null then null else key end,ev.operation_id,g.share_before,p_admin,btrim(p_reason));
 if o.id is not null then
  update public.finance_iyzico_operations set state='not_sent',claim_token=null,error_code='g13_unsent_policy_closed'
   where id=o.id;
 end if;
 update t100_private.g10_refund_progress set stage='declined',provider_outcome='not_sent',share_after=share_before,
  share_restored=true,provider_state='share_original',lock_reason='g13_policy_second_partial_closed',next_check_at=null
  where decision_id=d.id;
 perform t100_private.g10_audit(d.id,'admin',p_admin,'policy_close',jsonb_build_object('evidence',ev.operation_id,
  'shareMinor',g.share_before,'refundOperation',case when o.id is null then null else key end,'reason',btrim(p_reason)));
 insert into public.operational_events(service_request_id,actor_user_id,event_type,entity_type,entity_id,payload)
 values(i.service_request_id,p_admin,'finance.second_partial_closed_unsent','t154_refund_decision',d.id,
  jsonb_build_object('decisionId',d.id,'amountMinor',d.amount_minor,'evidence',ev.operation_id,'shareMinor',g.share_before));
 return jsonb_build_object('closed',true,'replayed',false,'shareMinor',g.share_before,'evidence',ev.operation_id);
end $$;
revoke all on function public.t154_close_unsent_second_partial(uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.t154_close_unsent_second_partial(uuid,uuid,text) to service_role;
do $own$ begin
 execute format('alter table t100_private.g13_unsent_closure owner to %I',(select proowner::regrole::text from pg_proc where oid='public.t154_refund_recovery_recheck(uuid,uuid)'::regprocedure));
 execute format('alter function t100_private.g13_guard_not_sent() owner to %I',(select proowner::regrole::text from pg_proc where oid='public.t154_refund_recovery_recheck(uuid,uuid)'::regprocedure));
 execute format('alter function public.t154_close_unsent_second_partial(uuid,uuid,text) owner to %I',(select proowner::regrole::text from pg_proc where oid='public.t154_refund_recovery_recheck(uuid,uuid)'::regprocedure));
end $own$;

-- Net payout: only refunds that really happened. A decision closed as never sent is excluded from the decision total,
-- and its terminal not_sent operation is not an unresolved refund. Everything else is unchanged.
create or replace function t100_private.g8_effective(a public.finance_payout_assignments)
 returns public.finance_payout_assignments language plpgsql stable set search_path='' as $function$
declare i public.finance_payment_intents; n bigint;
begin
 select x.* into i from public.finance_payment_items t
 join public.finance_payment_intents x on x.id=t.intent_id
 join t100_private.g8_scope g on g.intent_id=x.id and g.deduction_checked
 where t.id=a.item_id and x.environment='sandbox' and x.status='partially_refunded'
 and x.captured_amount*100=a.paid_minor and x.refunded_amount*100 between 1 and a.technician_minor-1;
 if not found then return a; end if;
 select sum(j.total_minor) into n from public.t154_marketplace_adjustments j
 join public.t154_refund_decisions d on d.id=j.decision_id and d.intent_id=i.id
 and d.assignment_id=a.id and d.g7_full=false and d.amount_minor=j.total_minor
 join public.finance_iyzico_operations o on o.intent_id=i.id and o.operation='refund'
 and o.operation_id=j.evidence and o.operation_id=t100_private.t154_refund_key(i.id,d.id)
 and o.signature_verified and o.state='succeeded' and o.amount*100=d.amount_minor
 where j.intent_id=i.id and j.assignment_id=a.id and j.transfer_state='not_approved'
 and j.kind='refund' and j.original_entry is null and j.platform_minor=0;
 if n is distinct from i.refunded_amount*100
 or n is distinct from (select sum(r.amount_minor) from public.t154_refund_decisions r where r.intent_id=i.id
   and not exists(select from t100_private.g13_unsent_closure c where c.decision_id=r.id))
 or n is distinct from (select sum(total_minor) from public.t154_marketplace_adjustments where intent_id=i.id and kind='refund')
 or exists(select from public.finance_iyzico_operations o where o.intent_id=i.id and o.operation='refund'
 and not (o.state='not_sent' and exists(select from t100_private.g13_unsent_closure c where c.refund_operation_id=o.operation_id))
 and (o.state<>'succeeded' or not exists(select from public.t154_marketplace_adjustments j where j.intent_id=i.id and j.evidence=o.operation_id)))
 then return a; end if;
 a.technician_minor:=a.technician_minor-n;
 a.submerchant_price_minor:=a.technician_minor;
 return a;
end $function$;
