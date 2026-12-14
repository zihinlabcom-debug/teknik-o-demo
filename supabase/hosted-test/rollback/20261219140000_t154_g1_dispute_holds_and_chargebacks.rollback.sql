-- Rollback of 20261219140000. Refuses while chargeback records exist (they are audit evidence; never dropped silently).
begin;
do $$ begin if exists(select 1 from public.finance_chargeback_cases) then
  raise exception 'T154 rollback refused: chargeback records exist'; end if; end $$;
drop trigger if exists t154_g1_refund_vs_chargeback on public.t100_finalizations;
drop function if exists t100_private.t154_g1_refund_vs_chargeback();
drop function if exists public.t154_chargeback_due(interval);
drop function if exists public.t154_chargeback_close(uuid,uuid,text,text);
drop function if exists public.t154_chargeback_record_evidence(uuid,uuid,text);
drop function if exists public.t154_chargeback_open(uuid,uuid,text,numeric,timestamptz,text);
drop table if exists public.finance_chargeback_cases;
CREATE OR REPLACE FUNCTION public.t154_payout_approve_gate(p_assignment_id uuid, p_target_key_sha256 text, p_submerchant_price_minor bigint, p_payout_minor bigint, p_assignment_revision integer)
 RETURNS text
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare a public.finance_payout_assignments%rowtype; it public.finance_payment_items%rowtype;
  i public.finance_payment_intents%rowtype; f public.t100_finalizations%rowtype; j public.service_jobs%rowtype;
  s public.finance_submerchants%rowtype; ev public.finance_marketplace_operations%rowtype; last_update timestamptz;
  now_ts timestamptz:=clock_timestamp();
begin
  select * into a from public.finance_payout_assignments where id=p_assignment_id;
  select * into it from public.finance_payment_items where id=a.item_id;
  select * into i from public.finance_payment_intents where id=it.intent_id;
  select * into f from public.t100_finalizations where id=a.finalization_id;
  select * into j from public.service_jobs where id=a.job_id;
  select * into s from public.finance_submerchants where id=a.target_submerchant_id;
  if not public.t154_payout_runtime_ready() then return 'marketplace_disabled'; end if;
  if a.id is null or a.state not in ('verified','approving') or a.assignment_revision<>p_assignment_revision
  then return 'assignment_not_verified'; end if;
  -- the target comes from the finalized job: finalization -> job -> technician -> active sub-merchant
  if f.id is null or f.action<>'distribute' or f.state<>'verified' or f.job_id is distinct from a.job_id
     or f.service_request_id<>it.service_request_id then return 'finalization_not_verified'; end if;
  if j.id is null or j.status<>'completed' or j.completed_at is null or j.technician_id is distinct from a.technician_id
     or exists(select 1 from public.service_jobs n where n.service_request_id=j.service_request_id and n.id<>j.id
               and n.status<>'cancelled' and n.created_at>j.created_at)
  then return 'wrong_technician'; end if;
  if s.id is null or s.role<>'technician' or s.status<>'active' or s.submerchant_key is null or s.last_verified_at is null
     or s.user_id is distinct from a.technician_id or s.environment<>it.environment
     or not public.stage10_active_role(s.user_id,'technician') then return 'target_not_eligible'; end if;
  if public.t154_key_sha256(s.submerchant_key) is distinct from p_target_key_sha256 then return 'wrong_technician'; end if;
  if exists(select 1 from public.finance_submerchants p where p.role='platform'
            and public.t154_key_sha256(p.submerchant_key)=p_target_key_sha256) then return 'platform_target_refused'; end if;
  if p_payout_minor is distinct from a.technician_minor or p_submerchant_price_minor is distinct from a.submerchant_price_minor
  then return 'wrong_amount'; end if;
  -- 24 h hold, database clock
  if now_ts<a.approve_not_before then return 'payout_hold_24h'; end if;
  -- payment financially settled under the marketplace model
  if i.id is null or i.provider<>'iyzico' or i.environment<>'sandbox'
     or public.t154_merchant_model_at(i.created_at)<>'marketplace' then return 'payment_not_marketplace'; end if;
  if i.status in ('partially_refunded','refunded')
     or exists(select 1 from public.finance_iyzico_operations o where o.intent_id=i.id and o.operation='refund')
  then return 'marketplace_refund_review'; end if;
  if i.status<>'captured' or i.captured_amount<=0 or not exists(select 1 from public.finance_iyzico_operations o
       where o.intent_id=i.id and o.state='succeeded' and o.signature_verified
         and o.operation=(case when it.purpose='service' then 'capture' else 'direct_charge' end))
  then return 'payment_not_captured'; end if;
  if exists(select 1 from public.finance_iyzico_operations o where o.intent_id=i.id and o.state in ('in_flight','unknown'))
  then return 'provider_operation_unresolved'; end if;
  if exists(select 1 from public.finance_reconciliation_issues r where r.intent_id=i.id and r.status='open')
  then return 'financial_dispute_open'; end if;
  if exists(select 1 from public.service_additional_cost_requests c where c.service_request_id=it.service_request_id
            and (c.status in ('pending_admin','pending_customer')
                 or (c.status='customer_accepted' and not exists(select 1 from public.finance_payment_intents x
                      where x.additional_cost_id=c.id and x.status='captured'))))
     or exists(select 1 from public.finance_payment_intents x where x.service_request_id=it.service_request_id
            and x.purpose='additional' and x.status in ('pending_authorization','authorized','capture_failed','requires_review'))
  then return 'additional_cost_undecided'; end if;
  if exists(select 1 from public.finance_marketplace_operations o where o.assignment_id=a.id
            and (o.state='in_flight' or (o.operation<>'item_retrieve' and o.state in ('unknown','accepted'))))
  then return 'marketplace_operation_unresolved'; end if;
  -- fresh signed evidence of this assignment, newer than its last item_update, matching target and amounts
  select max(created_at) into last_update from public.finance_marketplace_operations
    where assignment_id=a.id and operation='item_update';
  select * into ev from public.finance_marketplace_operations where assignment_id=a.id and operation='item_retrieve'
    and state='succeeded' order by created_at desc, id desc limit 1;
  if ev.id is null or not ev.signature_verified or ev.operation_id is distinct from a.verified_evidence_operation_id
  then return 'evidence_missing'; end if;
  if last_update is not null and ev.created_at<=last_update then return 'evidence_missing'; end if;
  if now_ts-ev.updated_at>interval '10 minutes' then return 'evidence_stale'; end if;
  if ev.observed_payment_transaction_id is distinct from it.payment_transaction_id
     or ev.observed_key_sha256 is distinct from p_target_key_sha256
     or ev.observed_submerchant_price_minor is distinct from a.submerchant_price_minor
     or ev.observed_payout_minor is distinct from a.technician_minor
     or ev.observed_transaction_status is distinct from 1
     or ev.observed_phase not in ('AUTH','POST_AUTH') then return 'evidence_mismatch'; end if;
  return null;
end $function$;
commit;
