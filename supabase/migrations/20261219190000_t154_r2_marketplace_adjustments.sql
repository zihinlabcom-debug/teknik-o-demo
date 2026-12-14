-- Corrections extend the immutable approval ledger. Amounts in TRY minor units.
create table public.t154_refund_decisions(
 id uuid primary key default gen_random_uuid(),
 complaint_id uuid unique not null references public.service_complaints,
 intent_id uuid not null references public.finance_payment_intents,
 assignment_id uuid not null references public.finance_payout_assignments,
 admin_id uuid not null references public.users,
 amount_minor bigint not null check(amount_minor>=0),
 prior_minor bigint not null, allocation jsonb not null,
 reason text not null check(length(btrim(reason)) between 10 and 1000),
 created_at timestamptz not null default clock_timestamp()
);
create table public.t154_marketplace_adjustments(
 id uuid primary key default gen_random_uuid(),
 intent_id uuid not null references public.finance_payment_intents,
 assignment_id uuid references public.finance_payout_assignments,
 decision_id uuid unique references public.t154_refund_decisions,
 technician_id uuid references public.users,
 original_entry bigint references public.finance_marketplace_ledger_entries,
 kind text not null check(kind in ('refund','cancel_fee','provider_cost')),
 evidence text unique not null check(length(evidence) between 8 and 128),
 technician_minor bigint not null check(technician_minor>=0),
 platform_minor bigint not null check(platform_minor>=0),
 total_minor bigint generated always as (technician_minor+platform_minor) stored,
 transfer_state text check(transfer_state in ('transferred','confirmed_unpaid','not_approved')),
 settlement_reference text,
 check((kind='refund')=(transfer_state is not null and settlement_reference is not null)),
 created_at timestamptz not null default clock_timestamp(),
 check(technician_minor+platform_minor>0 or kind='provider_cost'),
 check((kind='refund')=(decision_id is not null))
);
create unique index t154_one_adjustment on public.t154_marketplace_adjustments(intent_id,kind) where kind<>'refund';
-- A durable send fence. The approved decision is the queue, never a complaint.
create table public.t154_refund_claims(
 decision_id uuid primary key references public.t154_refund_decisions,
 created_at timestamptz not null default clock_timestamp()
);
-- Read model: both sides derive from the same immutable amount, including mixed full refunds.
create view public.t154_adjustment_lines with (security_invoker=true) as
 select a.id,a.intent_id,a.assignment_id,a.original_entry,a.evidence,l.* from public.t154_marketplace_adjustments a
 cross join lateral (values
 ('debit',case a.kind when 'cancel_fee' then 'marketplace_provider_receivable'
  when 'provider_cost' then 'iyzico_fee_expense' else 'technician_payable' end,
  case when a.kind='refund' then a.technician_minor else a.total_minor end),
 ('debit',case when a.transfer_state='transferred' then 'platform_refund_expense' else 'platform_commission_revenue' end,case when a.kind='refund' then a.platform_minor else 0 end),
 ('credit',case a.kind when 'cancel_fee' then 'cancellation_revenue'
  else 'marketplace_provider_receivable' end,a.total_minor)
 ) l(direction,account,amount_minor) where l.amount_minor>0;
create function t100_private.t154_immutable() returns trigger language plpgsql set search_path='' as $$
begin raise exception 'T154 immutable journal'; end $$;
do $$ declare n text; begin
 foreach n in array array['t154_refund_decisions','t154_marketplace_adjustments','t154_refund_claims'] loop
 execute format('alter table public.%I enable row level security',n);
 execute format('revoke all on public.%I from public,anon,authenticated,service_role',n);
 execute format('grant select on public.%I to service_role',n);
 execute format('create trigger immutable before update or delete on public.%I for each row execute function t100_private.t154_immutable()',n);
 end loop;
end $$;
revoke all on public.t154_adjustment_lines from public,anon,authenticated,service_role;
grant select on public.t154_adjustment_lines to service_role;

create function public.t154_decide_refund(p_admin_id uuid,p_complaint_id uuid,p_intent_id uuid,p_minor bigint,p_reason text)
returns uuid language plpgsql security definer set search_path='' as $$
declare i public.finance_payment_intents; a public.finance_payout_assignments; d public.t154_refund_decisions;
 alloc jsonb:='{}'; prior bigint; cap bigint;
begin
 if not public.stage10_active_role(p_admin_id,'admin') then raise exception 'T154 forbidden'; end if;
 select * into strict i from public.finance_payment_intents where id=p_intent_id for update;
 perform 1 from public.service_complaints where id=p_complaint_id and service_request_id=i.service_request_id
   and applicant_user_id=i.customer_id and applicant_role='customer' for update;
 if not found then raise exception 'T154 unrelated complaint'; end if;
 select * into d from public.t154_refund_decisions where complaint_id=p_complaint_id;
 if found then
  if d.intent_id=i.id and d.admin_id=p_admin_id and d.amount_minor=p_minor and d.reason=btrim(p_reason) then return d.id; end if;
  raise exception 'T154 decision exists';
 end if;
 select pa.* into strict a from public.finance_payout_assignments pa join public.finance_payment_items pi on pi.id=pa.item_id
 where pi.intent_id=i.id and pa.state<>'superseded' for update of pa;
 cap:=round(i.captured_amount*100);
 select coalesce(sum(total_minor),0) into prior from public.t154_marketplace_adjustments where intent_id=i.id and kind='refund';
 if p_minor>0 then
  if a.state in ('approving','updating') or cap<=0 or a.paid_minor<>cap or prior<>round(i.refunded_amount*100)
   or exists(select from public.finance_chargeback_cases where service_request_id=i.service_request_id and status in ('open','lost','evidence_submitted'))
   or exists(select from public.finance_marketplace_operations where intent_id=i.id and state in ('unknown','in_flight','accepted') and operation<>'item_retrieve' and a.state<>'approved')
   or exists(select from public.finance_iyzico_operations where intent_id=i.id and state in ('unknown','in_flight'))
   or exists(select from public.t154_refund_decisions r where r.intent_id=i.id and r.amount_minor>0 and not exists(select from public.t154_marketplace_adjustments j where j.decision_id=r.id))
  then raise exception 'T154 financial hold'; end if;
  if i.purpose='additional' then
   -- A standalone additional item is 100% technician. The service splitter
   -- deliberately rejects a zero service amount.
   if prior+p_minor>cap then raise exception 'T154 refund exceeds captured amount'; end if;
   alloc:=jsonb_build_object('decision',case when prior+p_minor=cap then 'full_refund' else 'deduct_technician' end,
    'technicianMinor',cap-prior-p_minor,'platformMinor',0,'refundedTotalMinor',prior+p_minor,
    'customerRefundMinor',p_minor,'technicianBeforeMinor',cap,'platformBeforeMinor',0);
  else
   alloc:=public.t154_refund_share_allocation(cap,0,prior,p_minor);
  end if;
  if (alloc->>'technicianBeforeMinor')::bigint<>a.technician_minor then raise exception 'T154 allocation requires review'; end if;
 end if;
 insert into public.t154_refund_decisions(complaint_id,intent_id,assignment_id,admin_id,amount_minor,prior_minor,allocation,reason)
 values(p_complaint_id,i.id,a.id,p_admin_id,p_minor,prior,alloc,btrim(p_reason)) returning * into d;
 return d.id;
end $$;
revoke all on function public.t154_decide_refund(uuid,uuid,uuid,bigint,text) from public,anon,authenticated;
grant execute on function public.t154_decide_refund(uuid,uuid,uuid,bigint,text) to service_role;

-- Match stage12IyzicoOperationKeys(intent, 'refund', decision.id).
create function t100_private.t154_refund_key(i uuid,d uuid) returns text language sql immutable strict set search_path='' as $$
 select 'hp-refund-'||left(encode(sha256(convert_to(i::text||'|refund|'||d::text,'UTF8')),'hex'),32)
$$;
-- Only a manually selected admin decision may supply an offline refund instruction.
create function t100_private.t154_refund_instruction(p_admin uuid,p_id uuid)
returns jsonb language plpgsql set search_path='' as $$
declare d public.t154_refund_decisions; i public.finance_payment_intents; a public.finance_payout_assignments; item public.finance_payment_items;
begin
 select * into strict d from public.t154_refund_decisions where id=p_id and admin_id=p_admin and amount_minor>0;
 if not public.stage10_active_role(p_admin,'admin') then raise exception 'T154 forbidden'; end if;
 select * into strict i from public.finance_payment_intents where id=d.intent_id for update;
 select * into strict a from public.finance_payout_assignments where id=d.assignment_id for update;
 select * into strict item from public.finance_payment_items where id=a.item_id and intent_id=i.id;
 if a.state in ('superseded','approving','updating') or i.refunded_amount*100<>d.prior_minor
 or exists(select from public.finance_iyzico_operations where intent_id=i.id and (state in ('in_flight','unknown') or operation_id=t100_private.t154_refund_key(i.id,d.id)))
 or exists(select from public.finance_chargeback_cases where service_request_id=i.service_request_id and status in ('open','lost','evidence_submitted'))
 then raise exception 'T154 instruction blocked'; end if;
 insert into public.t154_refund_claims(decision_id) values(d.id);
 return jsonb_build_object('approved',a.state='approved','paymentId',item.payment_id,'priorMinor',d.prior_minor,
 'targetMinor',d.allocation->'technicianMinor','full',d.allocation->>'decision'='full_refund',
 'capturedMinor',round(i.captured_amount*100),'authorizedMinor',round(i.authorized_amount*100),
 'basketId',(select basket_id from public.finance_iyzico_operations where intent_id=i.id and operation in ('capture','direct_charge') and state='succeeded' and signature_verified limit 1),
 'targetKey',(select submerchant_key from public.finance_submerchants where id=a.target_submerchant_id and user_id=a.technician_id and status='active'),
 'intentId',i.id,'customerId',i.customer_id,'refundKey',d.id,'amountMinor',d.amount_minor,
 'paymentTransactionId',item.payment_transaction_id,'operationId',t100_private.t154_refund_key(i.id,d.id));
end $$;
revoke all on function t100_private.t154_refund_instruction(uuid,uuid),t100_private.t154_refund_key(uuid,uuid) from public,anon,authenticated,service_role;
-- Post-completion refund. Never reopen or overwrite the original T100 distribution.
create function t100_private.t154_claim_reviewed(p_admin uuid,p_decision uuid)
returns jsonb language plpgsql set search_path='' as $$
declare d public.t154_refund_decisions; i public.finance_payment_intents; a public.finance_payout_assignments;
 it public.finance_payment_items; op text;
begin
 select * into strict d from public.t154_refund_decisions where id=p_decision and admin_id=p_admin and amount_minor>0;
 select * into strict i from public.finance_payment_intents where id=d.intent_id for update;
 select * into strict a from public.finance_payout_assignments where id=d.assignment_id for update;
 select * into strict it from public.finance_payment_items where id=a.item_id and intent_id=i.id;
 if not public.stage10_active_role(p_admin,'admin') or a.state in ('approving','updating','superseded')
 or i.refunded_amount*100<>d.prior_minor or not exists(select from public.t154_refund_claims where decision_id=d.id)
 or exists(select from public.finance_iyzico_operations where intent_id=i.id and state in ('in_flight','unknown'))
 then raise exception 'T154 refund unavailable'; end if;
 op:=t100_private.t154_refund_key(i.id,d.id);
 return t100_private.t103_claim_core(i.id,i.service_request_id,i.customer_id,a.job_id,'refund',op,
  'refund:'||d.id::text,op,encode(sha256(convert_to(op||':'||d.amount_minor::text,'UTF8')),'hex'),
  d.amount_minor/100.0,'TRY',null,it.payment_id,it.payment_transaction_id,null);
end $$;
create function t100_private.t154_apply_reviewed(p_decision uuid,p_token uuid,p_operation text,p_proof jsonb)
returns jsonb language plpgsql set search_path='' as $$
declare d public.t154_refund_decisions; o public.finance_iyzico_operations;
begin
 select * into strict d from public.t154_refund_decisions where id=p_decision;
 perform 1 from public.finance_payment_intents where id=d.intent_id for update;
 select * into strict o from public.finance_iyzico_operations where intent_id=d.intent_id
 and operation_id=p_operation and operation_id=t100_private.t154_refund_key(d.intent_id,d.id)
 and claim_token=p_token and state='in_flight' and operation='refund' and amount*100=d.amount_minor for update;
 if (p_proof @> jsonb_build_object('provider','iyzico','operation','refund','operationId',p_operation,
  'signatureVerified',true,'outcome','succeeded','paymentId',o.payment_id,'paymentTransactionId',o.payment_transaction_id,
  'money',jsonb_build_object('currency','TRY','amount',o.amount::text))) is not true
 then raise exception 'T154 proof mismatch'; end if;
 perform public.finance_iyzico_finalize_operation(o.operation_id,p_token,p_proof->>'outcome',o.payment_id,
   o.payment_transaction_id,null,null,(p_proof->>'signatureVerified')::boolean,false,null);
 return t100_private.legacy_apply_iyzico(d.intent_id,o.operation_id);
end $$;
revoke all on function t100_private.t154_claim_reviewed(uuid,uuid),t100_private.t154_apply_reviewed(uuid,uuid,text,jsonb)
 from public,anon,authenticated,service_role;
-- Approval and dispute writers take the same intent lock as the decision.
create function t100_private.t154_pending_guard() returns trigger language plpgsql security definer set search_path='' as $$
declare k uuid;
begin
 if new.operation not in ('item_approve','item_update') then return new; end if;
 k:=new.intent_id;
 perform 1 from public.finance_payment_intents where id=k for update;
 if exists(select from public.finance_chargeback_cases where intent_id=k and status in ('open','evidence_submitted','lost'))
 then raise exception 'T154 chargeback hold'; end if;
 if exists(select from public.t154_refund_decisions r where r.intent_id=k and r.amount_minor>0
    and not exists(select from public.t154_marketplace_adjustments j where j.decision_id=r.id))
 then raise exception 'T154 refund pending'; end if;
 return new;
end $$;
create trigger pending_refund before insert on public.finance_marketplace_operations for each row execute function t100_private.t154_pending_guard();
create function t100_private.t154_guard_refund_claim() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.operation='refund' then
  perform 1 from public.finance_payment_intents where id=new.intent_id for update;
  if exists(select from public.finance_payment_items where intent_id=new.intent_id)
  and not exists(select from public.t154_refund_decisions d join public.finance_payout_assignments a on a.id=d.assignment_id
    join public.finance_payment_items it on it.id=a.item_id join public.finance_payment_intents i on i.id=d.intent_id
    where d.intent_id=new.intent_id and d.amount_minor=new.amount*100 and d.prior_minor=i.refunded_amount*100
      and exists(select from public.t154_refund_claims where decision_id=d.id)
      and a.state not in ('approving','updating','superseded') and it.payment_transaction_id=new.payment_transaction_id
      and it.payment_id=new.payment_id and new.operation_id=t100_private.t154_refund_key(d.intent_id,d.id))
  then raise exception 'T154 no matching marketplace refund decision'; end if;
  -- now() is transaction start. Stamp a newly claimed marketplace refund at its
  -- actual insertion so it cannot predate a decision accepted in this transaction.
  if exists(select from public.finance_payment_items where intent_id=new.intent_id) then
   new.created_at:=clock_timestamp();
  end if;
  if exists(select from public.finance_chargeback_cases where service_request_id=new.service_request_id and status in ('open','evidence_submitted','lost'))
   or exists(select from public.finance_marketplace_operations where intent_id=new.intent_id and operation='item_approve' and state in ('in_flight','unknown','accepted'))
  then raise exception 'T154 dispute or approval hold'; end if;
 end if;
 return new;
end $$;
create trigger guard_refund_claim before insert on public.finance_iyzico_operations for each row execute function t100_private.t154_guard_refund_claim();

-- Private settlement boundary. Only a trusted reconciliation worker may supply a verified
-- transfer classification. No grants to API roles, no automatic transfer or refund initiation.
create function t100_private.t154_book_refund(p_decision uuid,p_operation text,p_transfer text,p_seller_deduction bigint,p_reference text,p_remaining_share bigint)
returns uuid language plpgsql set search_path='' as $$
declare d public.t154_refund_decisions; i public.finance_payment_intents; a public.finance_payout_assignments;
 original bigint; tech bigint; result uuid;
begin
 select * into strict d from public.t154_refund_decisions where id=p_decision;
 select * into strict i from public.finance_payment_intents where id=d.intent_id for update;
 select id into result from public.t154_marketplace_adjustments where decision_id=d.id and evidence=p_operation;
 if found then return result; end if;
 select * into strict a from public.finance_payout_assignments where id=d.assignment_id for update;
 if d.amount_minor<=0 or p_operation is distinct from t100_private.t154_refund_key(i.id,d.id) or round(i.refunded_amount*100)<>d.prior_minor+d.amount_minor or
 not exists(select from public.finance_iyzico_operations where intent_id=i.id and operation='refund' and operation_id=p_operation
   and state='succeeded' and signature_verified and amount*100=d.amount_minor and created_at>=d.created_at
   and (payment_id,payment_transaction_id) in (select payment_id,payment_transaction_id from public.finance_payment_items where id=a.item_id))
 or exists(select from public.finance_chargeback_cases where service_request_id=i.service_request_id and status in ('open','lost','evidence_submitted'))
 then raise exception 'T154 refund not verified'; end if;
 if p_transfer is null or (a.state='approved' and p_transfer not in ('transferred','confirmed_unpaid'))
   or (a.state<>'approved' and p_transfer<>'not_approved') or a.state in ('superseded','approving','updating')
 then raise exception 'T154 transfer unresolved'; end if;
 if a.state='approved' then
  select id into strict original from public.finance_marketplace_ledger_entries where assignment_id=a.id and account='technician_payable' and direction='credit';
 end if;
 if p_reference is null or length(btrim(p_reference)) not between 8 and 128 or p_seller_deduction is distinct from 0
    or not exists(select from public.t154_refund_claims where decision_id=d.id)
 then raise exception 'T154 provider deduction unresolved'; end if;
 if p_transfer='transferred' then
  -- Previously settled technician revenue is never reversed.
  tech:=0;
 else
  if d.allocation->>'decision'='admin_decision_required' or p_remaining_share is null
    or p_remaining_share is distinct from (d.allocation->>'technicianMinor')::bigint
    or exists(select from public.t154_marketplace_adjustments where intent_id=i.id and transfer_state='transferred')
  then raise exception 'T154 provider allocation unresolved'; end if;
  tech:=a.technician_minor-d.prior_minor-p_remaining_share;
 end if;
 insert into public.t154_marketplace_adjustments(intent_id,assignment_id,technician_id,decision_id,original_entry,kind,evidence,technician_minor,platform_minor,transfer_state,settlement_reference)
 values(i.id,a.id,a.technician_id,d.id,original,'refund',p_operation,tech,d.amount_minor-tech,p_transfer,p_reference) returning id into result;
 return result;
end $$;
revoke all on function t100_private.t154_book_refund(uuid,text,text,bigint,text,bigint) from public,anon,authenticated,service_role;

-- Backfill gross cancellation revenue only from a successful signed capture.
-- An unknown fee stays NULL and opens a reconciliation issue, never zero by default.
create function t100_private.t154_cancel_cost(p_intent uuid,p_cost bigint,p_reference text)
returns void language plpgsql set search_path='' as $$
declare i public.finance_payment_intents; op text; gross bigint;
begin
 select * into strict i from public.finance_payment_intents where id=p_intent for update;
 select o.operation_id,round(o.amount*100) into strict op,gross from public.finance_iyzico_operations o
 join public.t100_finalizations f on f.service_request_id=i.service_request_id and f.action='cancel'
 where o.intent_id=i.id and o.operation='capture' and o.state='succeeded' and o.signature_verified
 and o.amount=i.captured_amount and o.amount<=100 and o.amount<=f.amount and o.amount<=i.authorized_amount;
 insert into public.t154_marketplace_adjustments(intent_id,kind,evidence,technician_minor,platform_minor)
 values(i.id,'cancel_fee',op,0,gross) on conflict (intent_id,kind) where kind<>'refund' do nothing;
 if p_cost is null then
  if not exists(select from public.t154_marketplace_adjustments where intent_id=i.id and kind='provider_cost') then
   insert into public.finance_reconciliation_issues(service_request_id,intent_id,code,detail)
   values(i.service_request_id,i.id,'e13_cancel_cost_unverified',jsonb_build_object('grossMinor',gross)) on conflict do nothing;
  end if;
  return;
 end if;
 if p_cost<0 or p_reference is null then raise exception 'T154 cost invalid'; end if;
 if exists(select from public.t154_marketplace_adjustments where intent_id=i.id and kind='provider_cost' and evidence=p_reference and total_minor=p_cost) then return; end if;
 insert into public.t154_marketplace_adjustments(intent_id,kind,evidence,technician_minor,platform_minor)
 values(i.id,'provider_cost',p_reference,0,p_cost);
 update public.finance_reconciliation_issues set status='resolved',resolved_at=clock_timestamp()
 where intent_id=i.id and code='e13_cancel_cost_unverified' and status='open';
end $$;
revoke all on function t100_private.t154_cancel_cost(uuid,bigint,text) from public,anon,authenticated,service_role;

-- Trusted offline import, denied to every API role. Never initiates a provider operation.
create function t100_private.t154_import_day(p_day date,p_rows jsonb,p_diffs jsonb)
returns jsonb language plpgsql set search_path='' as $$
declare r record; s jsonb; mismatches jsonb; fees bigint; ref text;
begin
 if p_rows is null or jsonb_typeof(p_rows)<>'array' or p_diffs is null or jsonb_typeof(p_diffs)<>'array'
 then raise exception 'T154 incomplete report'; end if;
 perform pg_advisory_xact_lock(hashtextextended(p_day::text,154));
 perform set_config('TimeZone','UTC',true);
 s:=public.t154_daily_reconciliation(p_day,null);
 for r in select o.intent_id,o.payment_id,o.amount from public.finance_iyzico_operations o
 join public.t100_finalizations f on f.service_request_id=o.service_request_id and f.action='cancel' and f.state='verified'
 where o.operation='capture' and o.state='succeeded' and o.signature_verified and o.updated_at::date=p_day loop
  select case when count(*)=1 then max((x->>'feeMinor')::bigint) end,max(x->>'reference') into fees,ref
  from jsonb_array_elements(p_rows) x where x->>'paymentId'=r.payment_id and x->>'operation'='capture'
    and (x->>'amountMinor')::bigint=r.amount*100;
  perform t100_private.t154_cancel_cost(r.intent_id,fees,ref);
 end loop;
 mismatches:=s->'items'||p_diffs;
 s:=s||jsonb_build_object('providerReportSupplied',true,'items',mismatches,'findings',jsonb_array_length(mismatches),
 'byCode',coalesce((select jsonb_object_agg(code,n) from (select x->>'code' code,count(*) n from jsonb_array_elements(mismatches) x group by 1) q),'{}'));
 update public.finance_reconciliation_runs set provider_report_supplied=true,summary=s where run_day=p_day;
 return s;
end $$;
revoke all on function t100_private.t154_import_day(date,jsonb,jsonb) from public,anon,authenticated,service_role;
revoke all on function t100_private.t154_immutable(),t100_private.t154_pending_guard(),t100_private.t154_guard_refund_claim()
 from public,anon,authenticated,service_role;
