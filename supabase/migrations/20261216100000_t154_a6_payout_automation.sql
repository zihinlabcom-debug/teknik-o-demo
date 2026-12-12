-- T154 A6 — marketplace payout automation: queue hardening (B1, B2, B9), tick run log and scheduler readiness (B3, B5,
-- B10), iyzico fee observation and a balanced marketplace ledger (B6, B7), admin read model and audited admin actions
-- (B8).
--
-- Binding decisions kept unchanged: main service 70 % technician / 30 % HizmetPey (half_up_technician); approved
-- additional cost 100 % technician; iyzico fees are borne by HizmetPey and are never deducted from the technician
-- share (the approval gate still requires iyzico's signed sub-merchant payout to equal technician_minor); approval no
-- earlier than 24 h after the verified completion (database clock); an unsigned or uncertain provider result never
-- becomes a success or a failure without signed evidence. "Approved" means iyzico released the item for payout; the
-- actual bank transfer is iyzico's settlement and is not recorded here.
--
-- Design notes:
-- * A5 tables keep every existing column and constraint. Additions: finance_marketplace_operations gets the nullable
--   observed_merchant_payout_minor, observed_iyzi_commission_minor, observed_iyzi_fee_minor,
--   observed_blockage_merchant_minor, observed_blockage_submerchant_minor; three new tables (tick runs, marketplace
--   ledger, admin actions).
-- * Replaced A5 functions (rollback restores the A5 text verbatim): t154_payout_candidates (now VOLATILE: it expires
--   stale reads and opens the registration-stuck issue), t154_payout_claim_retrieve, t154_payout_claim_next,
--   t154_payout_plan_assignment; t154_payout_finalize_retrieve gains five trailing DEFAULT NULL amounts (merchant payout,
--   iyzico commission amount, iyzico fixed fee, merchant blockage, sub-merchant blockage).
-- * The scheduler is NOT installed by this migration. t154_install_payout_cron() is postgres-only and needs Vault
--   entries and a separate operator approval. The enqueue function does nothing while the marketplace is off.
-- * The marketplace ledger is a separate append-only table; the standard finance_ledger_entries, its CHECK and the
--   T145 fence are not touched. Account names are listed in the A6 report as decision D7 (confirm before TEST).
-- * No batch payout, no cross-payment dispute link (out of scope).
-- NOT applied to any hosted database by this change; Hosted TEST apply needs its own approval.
begin;

do $$ begin
  if to_regprocedure('public.t154_payout_claim_next(integer)') is null
     or to_regprocedure('public.t154_payout_finalize_retrieve(text,uuid,boolean,text,text,text,bigint,bigint,bigint,bigint,smallint,text)') is null
     or to_regclass('public.finance_marketplace_operations') is null
     or to_regprocedure('t100_private.assert_actor(uuid,text)') is null
     or to_regprocedure('public.finance_audit_rows_append_only()') is null
     or to_regprocedure('public.stage10_reject_immutable_mutation()') is null
  then raise exception 'T154 A6 requires T154 A5'; end if;
  if to_regclass('public.finance_payout_tick_runs') is not null or to_regclass('public.finance_marketplace_ledger_entries') is not null
     or to_regclass('public.finance_payout_admin_actions') is not null
  then raise exception 'T154 A6 objects already exist'; end if;
  if (select merchant_model from public.finance_runtime_config where id=1) is distinct from 'standard'
     or exists(select 1 from public.finance_marketplace_operations) or exists(select 1 from public.finance_payout_assignments)
  then raise exception 'T154 A6 needs merchant_model=standard and empty A5 payout tables'; end if;
end $$;

-- 1. Additive columns and tables -----------------------------------------------------------------------------------
-- Per-item figures from a signed item_retrieve (iyzico docs, itemTransactions):
--   merchantPayoutAmount      amount paid to the merchant AFTER fees/commissions AND blockages (informational only;
--                             never used to derive the fee, because it also nets the blockage)
--   iyziCommissionRateAmount  iyzico processing commission distributed to the item
--   iyziCommissionFee         iyzico processing (fixed) fee distributed to the item
--   blockageRateAmountMerchant / blockageRateAmountSubMerchant   risk blockage held back (NOT a fee; released later)
-- The iyzico fee is iyziCommissionRateAmount + iyziCommissionFee, both explicit in the signed answer, or unknown.
alter table public.finance_marketplace_operations
  add column observed_merchant_payout_minor bigint check (observed_merchant_payout_minor>=0),
  add column observed_iyzi_commission_minor bigint check (observed_iyzi_commission_minor>=0),
  add column observed_iyzi_fee_minor bigint check (observed_iyzi_fee_minor>=0),
  add column observed_blockage_merchant_minor bigint check (observed_blockage_merchant_minor>=0),
  add column observed_blockage_submerchant_minor bigint check (observed_blockage_submerchant_minor>=0);

-- B10: the payout worker's own run log (separate from t142_cron_runs; the T100 job is not touched).
create table public.finance_payout_tick_runs(
  id            bigint generated always as identity primary key,
  kind          text not null check (kind in ('scheduler','worker')),
  state         text not null check (state in ('started','enqueued','delivered','succeeded','skipped','failed')),
  request_id    bigint,
  failure_class text check (failure_class in ('transient','permanent')),
  code          text check (code is null or code ~ '^[a-z0-9_]{3,100}$'),
  counts        jsonb not null default '{}'::jsonb check (jsonb_typeof(counts)='object' and octet_length(counts::text)<=2048),
  started_at    timestamptz not null default clock_timestamp(),
  finished_at   timestamptz,
  constraint finance_payout_tick_runs_finished_check check ((state in ('started','enqueued'))=(finished_at is null))
);
create index finance_payout_tick_runs_kind_started_idx on public.finance_payout_tick_runs(kind,started_at desc);

create function public.t154_guard_payout_tick_run() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if tg_op='DELETE' then raise exception 'T154 payout tick runs are never deleted'; end if;
  if new.id<>old.id or new.kind<>old.kind or new.started_at<>old.started_at then
    raise exception 'T154 payout tick run identity is immutable'; end if;
  if old.state not in ('started','enqueued') then raise exception 'T154 payout tick run % is final',old.state; end if;
  if not ((old.state='started' and new.state in ('started','succeeded','failed','enqueued'))
       or (old.state='enqueued' and new.state in ('enqueued','delivered','failed')))
  then raise exception 'T154 payout tick run transition % -> % refused',old.state,new.state; end if;
  return new;
end $$;
create trigger finance_payout_tick_runs_guard before update or delete on public.finance_payout_tick_runs
  for each row execute function public.t154_guard_payout_tick_run();

-- B7: balanced marketplace ledger, one approval group per approved assignment. Debits = credits per assignment.
-- Accounts (D7): marketplace_provider_receivable (money held by iyzico for this item), technician_payable (owed to the
-- technician, settled by iyzico), platform_commission_revenue (HizmetPey share), iyzico_fee_expense (borne by HizmetPey).
create table public.finance_marketplace_ledger_entries(
  id                    bigint generated always as identity primary key,
  assignment_id         uuid not null references public.finance_payout_assignments(id) on delete no action,
  intent_id             uuid not null references public.finance_payment_intents(id) on delete no action,
  entry_group           text not null check (entry_group='approval'),
  account               text not null check (account in ('marketplace_provider_receivable','technician_payable',
                          'platform_commission_revenue','iyzico_fee_expense')),
  direction             text not null check (direction in ('debit','credit')),
  line                  smallint not null check (line between 1 and 5),
  amount_minor          bigint not null check (amount_minor>0),
  currency              text not null check (currency='TRY'),
  evidence_operation_id text not null check (evidence_operation_id ~ '^[A-Za-z0-9:_-]{8,128}$'),
  created_at            timestamptz not null default clock_timestamp(),
  constraint finance_marketplace_ledger_line_uq unique (assignment_id,entry_group,line)
);
create index finance_marketplace_ledger_intent_idx on public.finance_marketplace_ledger_entries(intent_id);
create trigger finance_marketplace_ledger_append_only before update or delete on public.finance_marketplace_ledger_entries
  for each row execute function public.finance_audit_rows_append_only();

create function public.t154_check_marketplace_ledger_balance() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if (select coalesce(sum(case when direction='debit' then amount_minor else -amount_minor end),0)
      from public.finance_marketplace_ledger_entries where assignment_id=new.assignment_id and entry_group=new.entry_group)<>0
  then raise exception 'T154 marketplace ledger group is not balanced'; end if;
  return null;
end $$;
create constraint trigger finance_marketplace_ledger_balance after insert on public.finance_marketplace_ledger_entries
  deferrable initially deferred for each row execute function public.t154_check_marketplace_ledger_balance();

-- B8: audited admin interventions. Immutable; one row per (admin, idempotency key).
create table public.finance_payout_admin_actions(
  id              uuid primary key default gen_random_uuid(),
  admin_id        uuid not null references public.users(id) on delete no action,
  action          text not null check (action in ('retry_now','resolve_issue','release_for_replan')),
  assignment_id   uuid references public.finance_payout_assignments(id) on delete no action,
  issue_id        uuid references public.finance_reconciliation_issues(id) on delete no action,
  intent_id       uuid not null references public.finance_payment_intents(id) on delete no action,
  reason          text not null check (length(btrim(reason)) between 20 and 2000),
  idempotency_key text not null check (length(idempotency_key) between 8 and 128),
  fingerprint     text not null check (fingerprint ~ '^[0-9a-f]{32}$'),
  result          jsonb not null check (jsonb_typeof(result)='object'),
  created_at      timestamptz not null default clock_timestamp(),
  constraint finance_payout_admin_actions_idem_uq unique (admin_id,idempotency_key),
  constraint finance_payout_admin_actions_target_check check (
    (action='resolve_issue' and issue_id is not null) or (action<>'resolve_issue' and assignment_id is not null))
);
create index finance_payout_admin_actions_assignment_idx on public.finance_payout_admin_actions(assignment_id,created_at desc);
create trigger finance_payout_admin_actions_immutable before update or delete on public.finance_payout_admin_actions
  for each row execute function public.stage10_reject_immutable_mutation();

-- 2. Queue hardening -----------------------------------------------------------------------------------------------
-- B2: any provider read or mutation whose claim expired becomes unknown (only a signed retrieve resolves it). Covers
-- registration reads (assignment_id is null), which A5's claim_next never reached.
create function public.t154_payout_expire_stale_operations() returns integer
language plpgsql security definer set search_path='' as $$
declare n integer;
begin
  update public.finance_marketplace_operations set state='unknown',claim_token=null,error_code='interrupted_before_confirmation'
    where state='in_flight' and lease_expires_at<clock_timestamp();
  get diagnostics n=row_count;
  return n;
end $$;

-- Registration backoff (B1): bounded exponential delay per intent (1 min .. 1 h) counted from the last read; after 5
-- unsuccessful reads the intent leaves the list and a marketplace_registration_stuck issue is opened. Resolving that
-- issue (admin, audited) restarts the count. An open issue also keeps the approval gate closed for the intent.
create function public.t154_payout_registration_attempts(p_intent_id uuid) returns jsonb
language sql stable security definer set search_path='' as $$
  select jsonb_build_object('attempts',count(*),'lastAt',max(o.created_at),
    'inFlight',coalesce(bool_or(o.state='in_flight'),false))
  from public.finance_marketplace_operations o
  where o.intent_id=p_intent_id and o.operation='item_retrieve' and o.assignment_id is null
    and o.created_at>coalesce((select max(r.resolved_at) from public.finance_reconciliation_issues r
      where r.intent_id=p_intent_id and r.code='marketplace_registration_stuck' and r.status='resolved'),'-infinity'::timestamptz)
$$;

-- Unregistered captured marketplace payments with their registration-read history (internal).
create function public.t154_payout_registration_scan()
returns table(intent_id uuid,purpose text,service_request_id uuid,payment_id text,basket_id text,authorized numeric,
  captured numeric,created_at timestamptz,attempts integer,last_at timestamptz,in_flight boolean,stuck_open boolean)
language sql stable security definer set search_path='' as $$
  select i.id,i.purpose,i.service_request_id,i.provider_reference,o.basket_id,i.authorized_amount,i.captured_amount,i.created_at,
    (ra->>'attempts')::integer,(ra->>'lastAt')::timestamptz,(ra->>'inFlight')::boolean,
    exists(select 1 from public.finance_reconciliation_issues x where x.intent_id=i.id
      and x.code='marketplace_registration_stuck' and x.status='open')
  from public.finance_payment_intents i
  join public.t100_finalizations f on f.service_request_id=i.service_request_id and f.action='distribute' and f.state='verified'
  join lateral (select o.basket_id from public.finance_iyzico_operations o where o.intent_id=i.id and o.state='succeeded'
    and o.signature_verified and o.operation=(case when i.purpose='initial' then 'capture' else 'direct_charge' end)
    order by o.created_at desc limit 1) o on true
  cross join lateral (select public.t154_payout_registration_attempts(i.id) ra) a
  where i.provider='iyzico' and i.environment='sandbox' and i.status='captured' and i.provider_reference is not null
    and public.t154_merchant_model_at(i.created_at)='marketplace'
    and not exists(select 1 from public.finance_payment_items it where it.intent_id=i.id)
$$;

create or replace function public.t154_payout_candidates(p_limit integer) returns jsonb
language plpgsql volatile security definer set search_path='' as $$
declare r record;
begin
  if not public.t154_payout_runtime_ready() then return '[]'::jsonb; end if;
  perform public.t154_payout_expire_stale_operations();
  for r in select * from public.t154_payout_registration_scan() c where c.attempts>=5 and not c.stuck_open and not c.in_flight loop
    perform public.t154_payout_open_issue(r.intent_id,'marketplace_registration_stuck',
      jsonb_build_object('attempts',r.attempts,'lastAttemptAt',r.last_at));
  end loop;
  return coalesce((select jsonb_agg(q.x order by q.ord_attempts,q.ord_created) from (
    select jsonb_build_object('intentId',c.intent_id,'purpose',case when c.purpose='initial' then 'service' else 'additional' end,
      'serviceRequestId',c.service_request_id,'paymentId',c.payment_id,'basketId',c.basket_id,
      'authorizationAmount',to_char(c.authorized,'FM999999999990.00'),
      'capturedAmount',to_char(c.captured,'FM999999999990.00')) as x,c.attempts as ord_attempts,c.created_at as ord_created
    from public.t154_payout_registration_scan() c
    where c.attempts<5 and not c.in_flight and not c.stuck_open
      and (c.attempts=0 or c.last_at+make_interval(secs=>least(60*power(2,c.attempts-1),3600)::integer)<=clock_timestamp())
    order by c.attempts,c.created_at limit greatest(1,least(coalesce(p_limit,10),50))) q),'[]'::jsonb);
end $$;

-- Claims an item_retrieve (read-only provider call). Before registration only the intent is known; a second
-- concurrent registration read of the same intent is refused (B1/B2).
create or replace function public.t154_payout_claim_retrieve(p_intent_id uuid,p_assignment_id uuid,p_lease_token uuid,
  p_fingerprint text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare a public.finance_payout_assignments%rowtype; it public.finance_payment_items%rowtype; n integer;
  op public.finance_marketplace_operations%rowtype; scope text;
begin
  if not public.t154_payout_runtime_ready() then raise exception 'T154 marketplace disabled'; end if;
  if p_assignment_id is not null then
    select * into a from public.finance_payout_assignments where id=p_assignment_id for update;
    select * into it from public.finance_payment_items where id=a.item_id;
    if a.id is null or it.intent_id<>p_intent_id or a.lease_token is distinct from p_lease_token
       or a.lease_expires_at<clock_timestamp() then raise exception 'T154 payout lease lost'; end if;
    scope:=a.id::text;
  else
    perform 1 from public.finance_payment_intents where id=p_intent_id for update;
    if not found then raise exception 'T154 payout intent missing'; end if;
    if exists(select 1 from public.finance_payment_items where intent_id=p_intent_id) then
      raise exception 'T154 payout item already registered'; end if;
    perform public.t154_payout_expire_stale_operations();
    if exists(select 1 from public.finance_marketplace_operations where intent_id=p_intent_id and assignment_id is null
              and operation='item_retrieve' and state='in_flight') then
      raise exception 'T154 payout registration in flight'; end if;
    scope:=p_intent_id::text;
  end if;
  select count(*)+1 into n from public.finance_marketplace_operations where intent_id=p_intent_id
    and operation='item_retrieve' and assignment_id is not distinct from p_assignment_id;
  insert into public.finance_marketplace_operations(intent_id,item_id,assignment_id,environment,operation,operation_id,
    business_operation_key,conversation_id,fingerprint,assignment_revision,attempt,state,claim_token,lease_expires_at)
  values(p_intent_id,it.id,a.id,'sandbox','item_retrieve','t154r-'||scope||'-'||n,'t154:item_retrieve:'||scope||':'||n,
    't154cr-'||scope||'-'||n,p_fingerprint,a.assignment_revision,n,'in_flight',gen_random_uuid(),clock_timestamp()+interval '2 minutes')
  returning * into op;
  return jsonb_build_object('operationId',op.operation_id,'businessOperationKey',op.business_operation_key,
    'conversationId',op.conversation_id,'claimToken',op.claim_token,'attempt',op.attempt);
end $$;

-- Durable queue: leases the next due assignment (database clock). Verified rows wait for the 24 h hold. A6: expires
-- every stale claim first (B2) and returns attemptCount for the worker's backoff (B9).
create or replace function public.t154_payout_claim_next(p_lease_seconds integer) returns jsonb
language plpgsql security definer set search_path='' as $$
declare a public.finance_payout_assignments%rowtype; it public.finance_payment_items%rowtype;
  i public.finance_payment_intents%rowtype; s public.finance_submerchants%rowtype; basket text;
  now_ts timestamptz:=clock_timestamp(); lease integer:=greatest(30,least(coalesce(p_lease_seconds,120),600));
begin
  if not public.t154_payout_runtime_ready() then return null; end if;
  perform public.t154_payout_expire_stale_operations();
  select * into a from public.finance_payout_assignments x
    where x.state in ('planned','updating','updated','verified','approving') and x.next_attempt_at<=now_ts
      and (x.lease_expires_at is null or x.lease_expires_at<now_ts)
      and (x.state<>'verified' or x.approve_not_before<=now_ts)
    order by x.next_attempt_at, x.id limit 1 for update skip locked;
  if a.id is null then return null; end if;
  update public.finance_marketplace_operations set state='unknown',claim_token=null,error_code='interrupted_before_confirmation'
    where assignment_id=a.id and state='in_flight' and lease_expires_at<now_ts;
  update public.finance_payout_assignments set lease_token=gen_random_uuid(),lease_expires_at=now_ts+make_interval(secs=>lease)
    where id=a.id returning * into a;
  select * into it from public.finance_payment_items where id=a.item_id;
  select * into i from public.finance_payment_intents where id=it.intent_id;
  select * into s from public.finance_submerchants where id=a.target_submerchant_id;
  select o.basket_id into basket from public.finance_iyzico_operations o where o.intent_id=i.id and o.state='succeeded'
    and o.operation in ('capture','direct_charge','authorize') and o.basket_id is not null order by o.created_at desc limit 1;
  return jsonb_build_object('assignmentId',a.id,'leaseToken',a.lease_token,'state',a.state,'purpose',it.purpose,
    'assignmentRevision',a.assignment_revision,'intentId',i.id,'itemId',it.id,'paymentId',it.payment_id,
    'paymentTransactionId',it.payment_transaction_id,'basketId',basket,
    'itemPriceMinor',it.item_price_minor,'paidMinor',it.paid_price_minor,'technicianMinor',a.technician_minor,
    'submerchantPriceMinor',a.submerchant_price_minor,'targetSubmerchantKey',s.submerchant_key,
    'serviceCompletedAt',a.service_completed_at,'approveNotBefore',a.approve_not_before,'databaseNow',now_ts,
    'unresolvedOperations',(select count(*) from public.finance_marketplace_operations o where o.assignment_id=a.id
      and o.operation<>'item_retrieve' and o.state in ('unknown','accepted')),
    'updateAttempts',(select count(*) from public.finance_marketplace_operations o where o.assignment_id=a.id and o.operation='item_update'),
    'approveAttempts',(select count(*) from public.finance_marketplace_operations o where o.assignment_id=a.id and o.operation='item_approve'),
    'attemptCount',a.attempt_count);
end $$;

-- 3. Fee observation and ledger posting ------------------------------------------------------------------------------
-- Posts the balanced approval group of an approved assignment from its signed approval evidence (idempotent).
--   Dr marketplace_provider_receivable  paid
--   Cr technician_payable               technician_minor (70 % service / 100 % additional)
--   Cr platform_commission_revenue      platform_minor (when > 0)
--   Dr iyzico_fee_expense / Cr marketplace_provider_receivable   fee (when > 0)
-- fee = signed iyziCommissionRateAmount + signed iyziCommissionFee of the item. Never derived from the 70/30 split or
-- from merchantPayoutAmount (which also nets blockages). Either figure absent: no fee line, marketplace_fee_unobserved
-- issue (never guessed). Fee above the paid amount: no fee line, marketplace_fee_anomaly issue. Blockage amounts are
-- recorded on the evidence row only; they are held back by iyzico, not a cost, and never posted as a fee.
create function public.t154_payout_post_ledger(p_assignment_id uuid,p_evidence_operation_id text) returns text
language plpgsql security definer set search_path='' as $$
declare a public.finance_payout_assignments%rowtype; it public.finance_payment_items%rowtype;
  ev public.finance_marketplace_operations%rowtype; fee bigint; status text; line smallint:=0;
begin
  select * into a from public.finance_payout_assignments where id=p_assignment_id;
  if a.id is null or a.state<>'approved' then raise exception 'T154 ledger needs an approved assignment'; end if;
  if exists(select 1 from public.finance_marketplace_ledger_entries where assignment_id=a.id and entry_group='approval') then
    return 'already_posted'; end if;
  select * into it from public.finance_payment_items where id=a.item_id;
  select * into ev from public.finance_marketplace_operations where environment='sandbox' and operation_id=p_evidence_operation_id;
  if ev.id is null or ev.assignment_id<>a.id or ev.operation<>'item_retrieve' or ev.state<>'succeeded' or not ev.signature_verified
     or ev.observed_transaction_status<>2 or ev.observed_payout_minor<>a.technician_minor or ev.observed_paid_minor<>a.paid_minor
  then raise exception 'T154 ledger evidence invalid'; end if;
  fee:=case when ev.observed_iyzi_commission_minor is null or ev.observed_iyzi_fee_minor is null then null
    else ev.observed_iyzi_commission_minor+ev.observed_iyzi_fee_minor end;
  line:=line+1; insert into public.finance_marketplace_ledger_entries(assignment_id,intent_id,entry_group,account,direction,line,
    amount_minor,currency,evidence_operation_id) values(a.id,it.intent_id,'approval','marketplace_provider_receivable','debit',line,
    a.paid_minor,'TRY',ev.operation_id);
  if a.technician_minor>0 then line:=line+1; insert into public.finance_marketplace_ledger_entries(assignment_id,intent_id,
    entry_group,account,direction,line,amount_minor,currency,evidence_operation_id) values(a.id,it.intent_id,'approval',
    'technician_payable','credit',line,a.technician_minor,'TRY',ev.operation_id); end if;
  if a.platform_minor>0 then line:=line+1; insert into public.finance_marketplace_ledger_entries(assignment_id,intent_id,
    entry_group,account,direction,line,amount_minor,currency,evidence_operation_id) values(a.id,it.intent_id,'approval',
    'platform_commission_revenue','credit',line,a.platform_minor,'TRY',ev.operation_id); end if;
  if fee is null then
    status:='fee_unobserved';
    perform public.t154_payout_open_issue(it.intent_id,'marketplace_fee_unobserved',
      jsonb_build_object('assignmentId',a.id,'evidenceOperationId',ev.operation_id));
  elsif fee>a.paid_minor then
    status:='fee_anomaly';
    perform public.t154_payout_open_issue(it.intent_id,'marketplace_fee_anomaly',
      jsonb_build_object('assignmentId',a.id,'evidenceOperationId',ev.operation_id,'feeMinor',fee));
  elsif fee=0 then status:='fee_zero';
  else
    status:='fee_posted';
    line:=line+1; insert into public.finance_marketplace_ledger_entries(assignment_id,intent_id,entry_group,account,direction,
      line,amount_minor,currency,evidence_operation_id) values(a.id,it.intent_id,'approval','iyzico_fee_expense','debit',line,
      fee,'TRY',ev.operation_id);
    line:=line+1; insert into public.finance_marketplace_ledger_entries(assignment_id,intent_id,entry_group,account,direction,
      line,amount_minor,currency,evidence_operation_id) values(a.id,it.intent_id,'approval','marketplace_provider_receivable',
      'credit',line,fee,'TRY',ev.operation_id);
  end if;
  return status;
end $$;

drop function public.t154_payout_finalize_retrieve(text,uuid,boolean,text,text,text,bigint,bigint,bigint,bigint,smallint,text);
-- Records a signed item_retrieve (or its failure) and applies its effect to the assignment. A6: stores iyzico's signed
-- merchant payout and posts the ledger group on approval.
create function public.t154_payout_finalize_retrieve(p_operation_id text,p_claim_token uuid,p_signed boolean,
  p_error_code text,p_payment_transaction_id text,p_key_sha256 text,p_price_minor bigint,p_paid_minor bigint,
  p_submerchant_price_minor bigint,p_payout_minor bigint,p_transaction_status smallint,p_phase text,
  p_merchant_payout_minor bigint default null,p_iyzi_commission_minor bigint default null,p_iyzi_fee_minor bigint default null,
  p_blockage_merchant_minor bigint default null,p_blockage_submerchant_minor bigint default null) returns jsonb
language plpgsql security definer set search_path='' as $$
declare op public.finance_marketplace_operations%rowtype; a public.finance_payout_assignments%rowtype;
  it public.finance_payment_items%rowtype; s public.finance_submerchants%rowtype; m public.finance_marketplace_operations%rowtype;
  match boolean; attempts integer; fee_status text;
begin
  select * into op from public.finance_marketplace_operations where environment='sandbox' and operation_id=p_operation_id for update;
  if op.id is null or op.operation<>'item_retrieve' or op.state<>'in_flight' or op.claim_token is distinct from p_claim_token
  then raise exception 'T154 marketplace operation not claimed'; end if;
  if p_signed is not true then
    update public.finance_marketplace_operations set state='unknown',claim_token=null,
      error_code=coalesce(p_error_code,'item_retrieve_unverified') where id=op.id;
    return jsonb_build_object('state','unknown');
  end if;
  if coalesce(p_merchant_payout_minor,0)<0 or coalesce(p_iyzi_commission_minor,0)<0 or coalesce(p_iyzi_fee_minor,0)<0
     or coalesce(p_blockage_merchant_minor,0)<0 or coalesce(p_blockage_submerchant_minor,0)<0 then
    raise exception 'T154 merchant payout invalid'; end if;
  update public.finance_marketplace_operations set state='succeeded',claim_token=null,signature_verified=true,
    observed_payment_transaction_id=p_payment_transaction_id,observed_key_sha256=p_key_sha256,
    observed_price_minor=p_price_minor,observed_paid_minor=p_paid_minor,
    observed_submerchant_price_minor=p_submerchant_price_minor,observed_payout_minor=p_payout_minor,
    observed_merchant_payout_minor=p_merchant_payout_minor,observed_iyzi_commission_minor=p_iyzi_commission_minor,
    observed_iyzi_fee_minor=p_iyzi_fee_minor,observed_blockage_merchant_minor=p_blockage_merchant_minor,
    observed_blockage_submerchant_minor=p_blockage_submerchant_minor,
    observed_transaction_status=p_transaction_status,observed_phase=p_phase where id=op.id returning * into op;
  if op.assignment_id is null then return jsonb_build_object('state','evidence'); end if;

  select * into a from public.finance_payout_assignments where id=op.assignment_id for update;
  select * into it from public.finance_payment_items where id=a.item_id;
  select * into s from public.finance_submerchants where id=a.target_submerchant_id;
  if p_payment_transaction_id is distinct from it.payment_transaction_id or p_price_minor is distinct from it.item_price_minor
     or p_paid_minor is distinct from it.paid_price_minor then
    perform public.t154_payout_block(a.id,'marketplace_payout_mismatch');
    return jsonb_build_object('state','blocked','code','marketplace_payout_mismatch');
  end if;
  match:=p_key_sha256=public.t154_key_sha256(s.submerchant_key) and p_submerchant_price_minor=a.submerchant_price_minor
    and p_payout_minor=a.technician_minor;
  if p_transaction_status is not null and it.provider_transaction_status is distinct from 2 then
    update public.finance_payment_items set provider_transaction_status=p_transaction_status,
      approved_at=case when p_transaction_status=2 then clock_timestamp() else null end where id=it.id;
  end if;

  if a.state in ('planned','updating','updated','verified') then
    if match and p_transaction_status=1 then
      update public.finance_marketplace_operations set state='succeeded',resolution_evidence_operation_id=op.operation_id
        where assignment_id=a.id and operation='item_update' and state in ('accepted','unknown');
      if a.state in ('planned','updating') then update public.finance_payout_assignments set state='updated' where id=a.id; end if;
      update public.finance_payout_assignments set state='verified',verified_evidence_operation_id=op.operation_id,
        verified_at=clock_timestamp(),last_error_code=null where id=a.id;
      return jsonb_build_object('state','verified');
    end if;
    if a.state='planned' and p_transaction_status=1 and p_key_sha256 is not distinct from
       (select public.t154_key_sha256(x.submerchant_key) from public.finance_submerchants x where x.id=it.initial_submerchant_id)
       and p_submerchant_price_minor=it.initial_submerchant_price_minor then
      return jsonb_build_object('state','planned');
    end if;
    if a.state='updating' and p_transaction_status=1 then
      update public.finance_marketplace_operations set state='not_applied',resolution_evidence_operation_id=op.operation_id
        where assignment_id=a.id and operation='item_update' and state in ('accepted','unknown');
      select count(*) into attempts from public.finance_marketplace_operations where assignment_id=a.id and operation='item_update';
      if attempts>=3 then
        perform public.t154_payout_block(a.id,'marketplace_item_update_exhausted');
        return jsonb_build_object('state','blocked','code','marketplace_item_update_exhausted');
      end if;
      return jsonb_build_object('state','updating');
    end if;
    perform public.t154_payout_block(a.id,'marketplace_payout_mismatch');
    return jsonb_build_object('state','blocked','code','marketplace_payout_mismatch');
  end if;

  if a.state='approving' then
    select * into m from public.finance_marketplace_operations where assignment_id=a.id and operation='item_approve'
      order by created_at desc, id desc limit 1;
    if match and p_transaction_status=2 then
      update public.finance_marketplace_operations set state='succeeded',resolution_evidence_operation_id=op.operation_id
        where assignment_id=a.id and operation='item_approve' and state in ('accepted','unknown');
      update public.finance_payout_assignments set state='approved',approved_at=clock_timestamp(),lease_token=null,
        lease_expires_at=null,last_error_code=null where id=a.id;
      fee_status:=public.t154_payout_post_ledger(a.id,op.operation_id);
      return jsonb_build_object('state','approved','code',fee_status);
    end if;
    if match and p_transaction_status=1 and m.state in ('accepted','unknown') then
      update public.finance_marketplace_operations set state='not_applied',resolution_evidence_operation_id=op.operation_id
        where id=m.id;
      update public.finance_payout_assignments set verified_evidence_operation_id=op.operation_id,verified_at=clock_timestamp()
        where id=a.id;
      select count(*) into attempts from public.finance_marketplace_operations where assignment_id=a.id and operation='item_approve';
      if attempts>=2 then
        perform public.t154_payout_block(a.id,'marketplace_item_approve_unresolved');
        return jsonb_build_object('state','blocked','code','marketplace_item_approve_unresolved');
      end if;
      return jsonb_build_object('state','approving');
    end if;
    perform public.t154_payout_block(a.id,'marketplace_payout_mismatch');
    return jsonb_build_object('state','blocked','code','marketplace_payout_mismatch');
  end if;
  return jsonb_build_object('state',a.state);
end $$;

-- Plans the live assignment of an item from server rows only (idempotent). A6: a new revision is allowed only after an
-- audited admin release_for_replan of the latest assignment, never for an item iyzico already approved, and never
-- while a mutation of that assignment is unresolved.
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
     or not exists(select 1 from public.finance_payout_admin_actions x where x.assignment_id=latest.id and x.action='release_for_replan')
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

-- 4. Tick run log and scheduler readiness (B3, B5, B10) ----------------------------------------------------------------
-- Worker run start: one worker at a time (a run younger than 90 s blocks a new one); runs older than 10 min that never
-- finished are closed as abandoned. Returns {runId} or {runId:null,reason}.
create function public.t154_payout_tick_begin() returns jsonb
language plpgsql security definer set search_path='' as $$
declare v bigint;
begin
  perform pg_advisory_xact_lock(hashtextextended('t154:payout:tick',0));
  update public.finance_payout_tick_runs set state='failed',failure_class='transient',code='tick_abandoned',finished_at=clock_timestamp()
    where kind='worker' and state='started' and started_at<clock_timestamp()-interval '10 minutes';
  if not public.t154_payout_runtime_ready() then return jsonb_build_object('runId',null,'reason','marketplace_disabled'); end if;
  if exists(select 1 from public.finance_payout_tick_runs where kind='worker' and state='started'
            and started_at>clock_timestamp()-interval '90 seconds') then
    insert into public.finance_payout_tick_runs(kind,state,code,finished_at) values('worker','skipped','tick_overlap',clock_timestamp());
    return jsonb_build_object('runId',null,'reason','tick_overlap');
  end if;
  insert into public.finance_payout_tick_runs(kind,state) values('worker','started') returning id into v;
  return jsonb_build_object('runId',v);
end $$;

create function public.t154_payout_tick_finish(p_run_id bigint,p_state text,p_code text,p_counts jsonb) returns void
language plpgsql security definer set search_path='' as $$
begin
  if p_state not in ('succeeded','failed') or (p_code is not null and p_code !~ '^[a-z0-9_]{3,100}$')
     or p_counts is null or jsonb_typeof(p_counts)<>'object' or octet_length(p_counts::text)>2048
     or exists(select 1 from jsonb_each(p_counts) e where e.key !~ '^[A-Za-z]{1,40}$' or jsonb_typeof(e.value)<>'number'
               or (e.value)::text !~ '^[0-9]{1,6}$')
  then raise exception 'T154 payout tick summary invalid'; end if;
  update public.finance_payout_tick_runs set state=p_state,code=p_code,counts=p_counts,finished_at=clock_timestamp(),
    failure_class=case when p_state='failed' then 'transient' else null end
  where id=p_run_id and kind='worker' and state='started';
end $$;

create function public.t154_sweep_payout_tick_responses() returns integer
language plpgsql security definer set search_path='' as $$
declare v integer;
begin
  update public.finance_payout_tick_runs r set
    state=case when h.status_code between 200 and 299 then 'delivered' else 'failed' end,
    failure_class=case when h.status_code between 200 and 299 then null
      when h.timed_out or h.error_msg is not null or h.status_code>=500 then 'transient' else 'permanent' end,
    code=case when h.status_code between 200 and 299 then 'transport_http_2xx'
      when h.timed_out then 'transport_timeout' when h.status_code is not null then 'transport_http_'||h.status_code::text
      else 'transport_error' end,
    finished_at=clock_timestamp()
  from net._http_response h
  where r.kind='scheduler' and r.state='enqueued' and r.request_id=h.id;
  get diagnostics v=row_count; return v;
end $$;

-- pg_cron -> pg_net -> customer Preview route. Fails closed without Vault entries or with an unapproved URL; does
-- nothing while the marketplace is off. Never installed by this migration.
create function public.t154_enqueue_payout_tick() returns bigint
language plpgsql security definer set search_path='' as $$
declare v_url text; v_secret text; v_request bigint; v_log bigint;
begin
  if not public.t154_payout_runtime_ready() then return null; end if;
  perform public.t154_sweep_payout_tick_responses();
  insert into public.finance_payout_tick_runs(kind,state) values('scheduler','started') returning id into v_log;
  begin
    select decrypted_secret into v_url from vault.decrypted_secrets where name='hizmetpey_t154_payout_tick_url';
    select decrypted_secret into v_secret from vault.decrypted_secrets where name='hizmetpey_t154_cron_secret';
    if v_url is null or v_secret is null then raise exception 'T154 payout cron Vault prerequisites missing'; end if;
    if v_url !~ '^https://teknik-o-customer-git-[a-z0-9-]+-teknik-o[.]vercel[.]app/api/internal/t154/payout-tick$'
    then raise exception 'T154 payout cron URL is not an approved customer Preview endpoint'; end if;
    select net.http_post(url:=v_url,headers:=jsonb_build_object('Authorization','Bearer '||v_secret,'Content-Type','application/json'),
      body:='{}'::jsonb,timeout_milliseconds:=65000) into v_request;
    update public.finance_payout_tick_runs set state='enqueued',request_id=v_request where id=v_log;
    return v_request;
  exception when others then
    update public.finance_payout_tick_runs set state='failed',
      failure_class=case when sqlstate like '08%' or sqlstate in ('57014','57P01','58000','58030') then 'transient' else 'permanent' end,
      code=case when sqlerrm like '%Vault prerequisites%' then 'vault_missing' when sqlerrm like '%approved customer Preview%'
        then 'url_not_approved' else 'enqueue_failed' end,finished_at=clock_timestamp() where id=v_log;
    return null;
  end;
end $$;

-- Operator-only (postgres); service_role cannot activate it. Separate approval required.
create function public.t154_install_payout_cron() returns jsonb
language plpgsql security definer set search_path='' as $$
declare v_job bigint; v_url text; v_secret text;
begin
  select decrypted_secret into v_url from vault.decrypted_secrets where name='hizmetpey_t154_payout_tick_url';
  select decrypted_secret into v_secret from vault.decrypted_secrets where name='hizmetpey_t154_cron_secret';
  if v_url is null or v_secret is null then raise exception 'T154 payout cron Vault prerequisites missing'; end if;
  if v_url !~ '^https://teknik-o-customer-git-[a-z0-9-]+-teknik-o[.]vercel[.]app/api/internal/t154/payout-tick$'
  then raise exception 'T154 unapproved payout tick endpoint'; end if;
  perform cron.unschedule(jobid) from cron.job where jobname='hizmetpey-t154-payout-tick';
  select cron.schedule('hizmetpey-t154-payout-tick','* * * * *','select public.t154_enqueue_payout_tick();') into v_job;
  return jsonb_build_object('payoutJobId',v_job);
end $$;

-- Alert thresholds (A6 report §3.6): overdue > 15 min, attempt_count >= 10, a claim in flight > 2 min, open marketplace
-- issues, failed or stale runs.
create function public.t154_payout_health() returns jsonb
language sql stable security definer set search_path='' as $$
  select jsonb_build_object(
    'overdue',(select count(*) from public.finance_payout_assignments where state in ('planned','updating','updated','verified','approving')
      and next_attempt_at<clock_timestamp()-interval '15 minutes' and (state<>'verified' or approve_not_before<clock_timestamp()-interval '15 minutes')),
    'highAttempts',(select count(*) from public.finance_payout_assignments where attempt_count>=10
      and state in ('planned','updating','updated','verified','approving')),
    'staleInFlight',(select count(*) from public.finance_marketplace_operations where state='in_flight'
      and created_at<clock_timestamp()-interval '2 minutes'),
    'unresolvedMutations',(select count(*) from public.finance_marketplace_operations where operation<>'item_retrieve'
      and state in ('unknown','accepted')),
    'blocked',(select count(*) from public.finance_payout_assignments where state='blocked'),
    'failed',(select count(*) from public.finance_payout_assignments where state='failed'),
    'openMarketplaceIssues',(select count(*) from public.finance_reconciliation_issues where status='open' and code like 'marketplace\_%'),
    'registrationStuck',(select count(*) from public.finance_reconciliation_issues where status='open' and code='marketplace_registration_stuck'),
    'failedRunsLastHour',(select count(*) from public.finance_payout_tick_runs where state='failed' and started_at>clock_timestamp()-interval '1 hour'),
    'staleEnqueued',(select count(*) from public.finance_payout_tick_runs where state='enqueued' and started_at<clock_timestamp()-interval '10 minutes'),
    'lastWorkerRunAt',(select max(started_at) from public.finance_payout_tick_runs where kind='worker' and state in ('succeeded','failed')),
    'cronInstalled',exists(select 1 from pg_catalog.pg_namespace n where n.nspname='cron')
      and coalesce((select count(*)>0 from cron.job where jobname='hizmetpey-t154-payout-tick'),false),
    'runtimeReady',public.t154_payout_runtime_ready())
$$;

-- 5. Admin read model and audited actions (B8) -------------------------------------------------------------------------
-- Admin-only (t100_private.assert_actor). Never returns raw sub-merchant keys, claim tokens or lease tokens; key
-- digests are cut to 12 hex characters.
create function public.t154_admin_payout_overview(p_admin_id uuid,p_limit integer) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare lim integer:=greatest(1,least(coalesce(p_limit,50),200));
begin
  perform t100_private.assert_actor(p_admin_id,'admin');
  return jsonb_build_object(
    'health',public.t154_payout_health(),
    'assignments',coalesce((select jsonb_agg(x order by sort_at desc) from (
      select jsonb_build_object('id',a.id,'state',a.state,'purpose',it.purpose,'serviceRequestId',it.service_request_id,
        'revision',a.assignment_revision,'technicianId',a.technician_id,'technicianName',u.name,
        'paidMinor',a.paid_minor,'technicianMinor',a.technician_minor,'platformMinor',a.platform_minor,
        'feeMinor',(select sum(l.amount_minor) from public.finance_marketplace_ledger_entries l where l.assignment_id=a.id
          and l.account='iyzico_fee_expense'),
        'ledgerPosted',exists(select 1 from public.finance_marketplace_ledger_entries l where l.assignment_id=a.id),
        'serviceCompletedAt',a.service_completed_at,'approveNotBefore',a.approve_not_before,'approvedAt',a.approved_at,
        'nextAttemptAt',a.next_attempt_at,'attemptCount',a.attempt_count,'lastErrorCode',a.last_error_code,
        'blockCode',a.block_code,'leased',a.lease_expires_at is not null and a.lease_expires_at>clock_timestamp(),
        'itemProviderStatus',it.provider_transaction_status,
        'unresolvedMutations',(select count(*) from public.finance_marketplace_operations o where o.assignment_id=a.id
          and o.operation<>'item_retrieve' and o.state in ('in_flight','unknown','accepted')),
        'attention',(a.state in ('blocked','failed') or a.attempt_count>=10
          or (a.state in ('planned','updating','updated','approving') and a.next_attempt_at<clock_timestamp()-interval '15 minutes'))
      ) as x, a.updated_at as sort_at
      from public.finance_payout_assignments a
      join public.finance_payment_items it on it.id=a.item_id
      left join public.users u on u.id=a.technician_id
      order by (a.state in ('blocked','failed')) desc, a.updated_at desc limit lim) q),'[]'::jsonb),
    'operations',coalesce((select jsonb_agg(x order by sort_at desc) from (
      select jsonb_build_object('operationId',o.operation_id,'operation',o.operation,'state',o.state,'assignmentId',o.assignment_id,
        'intentId',o.intent_id,'attempt',o.attempt,'signed',o.signature_verified,'errorCode',o.error_code,
        'observedStatus',o.observed_transaction_status,'observedKeyPrefix',left(o.observed_key_sha256,12),
        'targetKeyPrefix',left(o.target_key_sha256,12),'observedPayoutMinor',o.observed_payout_minor,
        'observedMerchantPayoutMinor',o.observed_merchant_payout_minor,
        'observedIyziCommissionMinor',o.observed_iyzi_commission_minor,'observedIyziFeeMinor',o.observed_iyzi_fee_minor,
        'observedBlockageMerchantMinor',o.observed_blockage_merchant_minor,
        'observedBlockageSubmerchantMinor',o.observed_blockage_submerchant_minor,'createdAt',o.created_at) as x, o.created_at as sort_at
      from public.finance_marketplace_operations o order by o.created_at desc limit lim) q),'[]'::jsonb),
    'issues',coalesce((select jsonb_agg(jsonb_build_object('id',r.id,'code',r.code,'intentId',r.intent_id,
        'serviceRequestId',r.service_request_id,'createdAt',r.created_at,'assignmentId',r.detail->>'assignmentId') order by r.created_at desc)
      from public.finance_reconciliation_issues r where r.status='open' and r.code like 'marketplace\_%'),'[]'::jsonb),
    'runs',coalesce((select jsonb_agg(x order by sort_at desc) from (
      select jsonb_build_object('id',t.id,'kind',t.kind,'state',t.state,'code',t.code,'counts',t.counts,'startedAt',t.started_at,
        'finishedAt',t.finished_at) as x, t.started_at as sort_at
      from public.finance_payout_tick_runs t order by t.started_at desc limit 20) q),'[]'::jsonb),
    'ledger',jsonb_build_object(
      'technicianPayableMinor',(select coalesce(sum(amount_minor),0) from public.finance_marketplace_ledger_entries where account='technician_payable'),
      'platformCommissionMinor',(select coalesce(sum(amount_minor),0) from public.finance_marketplace_ledger_entries where account='platform_commission_revenue'),
      'iyzicoFeeMinor',(select coalesce(sum(amount_minor),0) from public.finance_marketplace_ledger_entries where account='iyzico_fee_expense'),
      'postedAssignments',(select count(distinct assignment_id) from public.finance_marketplace_ledger_entries)),
    'actions',coalesce((select jsonb_agg(x order by sort_at desc) from (
      select jsonb_build_object('id',x.id,'action',x.action,'adminId',x.admin_id,'assignmentId',x.assignment_id,'issueId',x.issue_id,
        'reason',x.reason,'createdAt',x.created_at) as x, x.created_at as sort_at
      from public.finance_payout_admin_actions x order by x.created_at desc limit 50) q),'[]'::jsonb));
end $$;

-- Allowed interventions only. None of them can approve, shorten the 24 h hold, change an amount or a target, or bypass
-- the approval gate (claim_next and t154_payout_approve_gate still decide everything afterwards).
--   retry_now           live assignment, not leased -> due now (verified rows still wait for their hold)
--   resolve_issue       open marketplace_* issue -> resolved (marketplace codes only; never standard iyzico issues)
--   release_for_replan  blocked/failed assignment, no unresolved mutation, item not approved at iyzico -> blocked rows
--                       become superseded; plan_assignment may then create the next revision from server rows
create function public.t154_admin_payout_action(p_admin_id uuid,p_action text,p_assignment_id uuid,p_issue_id uuid,
  p_reason text,p_idempotency_key text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare a public.finance_payout_assignments%rowtype; it public.finance_payment_items%rowtype;
  r public.finance_reconciliation_issues%rowtype; x public.finance_payout_admin_actions%rowtype;
  fp text; result jsonb; v_intent uuid;
begin
  perform t100_private.assert_actor(p_admin_id,'admin');
  if p_action is null or p_action not in ('retry_now','resolve_issue','release_for_replan')
     or p_reason is null or length(btrim(p_reason)) not between 20 and 2000
     or p_idempotency_key is null or length(p_idempotency_key) not between 8 and 128
     or (p_action='resolve_issue' and (p_issue_id is null or p_assignment_id is not null))
     or (p_action<>'resolve_issue' and (p_assignment_id is null or p_issue_id is not null))
  then raise exception 'T154 admin action reason and target required'; end if;
  perform pg_advisory_xact_lock(hashtextextended('t154:admin:'||p_admin_id::text||':'||p_idempotency_key,0));
  fp:=md5(jsonb_build_object('action',p_action,'assignment',p_assignment_id,'issue',p_issue_id,'reason',btrim(p_reason))::text);
  select * into x from public.finance_payout_admin_actions where admin_id=p_admin_id and idempotency_key=p_idempotency_key;
  if found then
    if x.fingerprint<>fp then raise exception 'T154 admin action idempotency conflict'; end if;
    return x.result||jsonb_build_object('actionId',x.id,'replayed',true);
  end if;
  if p_action='resolve_issue' then
    select * into r from public.finance_reconciliation_issues where id=p_issue_id for update;
    if r.id is null then raise exception 'T154 admin issue not found'; end if;
    if r.status<>'open' or r.code not like 'marketplace\_%' then raise exception 'T154 admin action conflict: issue not resolvable'; end if;
    v_intent:=r.intent_id;
    update public.finance_reconciliation_issues set status='resolved',resolved_at=clock_timestamp(),
      detail=detail||jsonb_build_object('resolvedBy','t154_admin','adminId',p_admin_id) where id=r.id;
    result:=jsonb_build_object('issueId',r.id,'code',r.code,'status','resolved');
  else
    select * into a from public.finance_payout_assignments where id=p_assignment_id for update;
    if a.id is null then raise exception 'T154 admin assignment not found'; end if;
    select * into it from public.finance_payment_items where id=a.item_id;
    v_intent:=it.intent_id;
    if p_action='retry_now' then
      if a.state not in ('planned','updating','updated','verified','approving')
         or (a.lease_expires_at is not null and a.lease_expires_at>=clock_timestamp())
      then raise exception 'T154 admin action conflict: assignment not retryable'; end if;
      update public.finance_payout_assignments set next_attempt_at=clock_timestamp() where id=a.id;
      result:=jsonb_build_object('assignmentId',a.id,'state',a.state,'due',
        case when a.state='verified' and a.approve_not_before>clock_timestamp() then a.approve_not_before else clock_timestamp() end);
    else
      if a.state not in ('blocked','failed') or it.provider_transaction_status=2
         or exists(select 1 from public.finance_marketplace_operations o where o.assignment_id=a.id
                   and o.operation<>'item_retrieve' and o.state in ('in_flight','unknown','accepted'))
      then raise exception 'T154 admin action conflict: assignment not releasable'; end if;
      if a.state='blocked' then
        update public.finance_payout_assignments set state='superseded',block_code=null,lease_token=null,lease_expires_at=null
          where id=a.id;
      end if;
      result:=jsonb_build_object('assignmentId',a.id,'previousState',a.state,'previousCode',a.block_code,
        'state',case when a.state='blocked' then 'superseded' else a.state end);
    end if;
  end if;
  insert into public.finance_payout_admin_actions(admin_id,action,assignment_id,issue_id,intent_id,reason,idempotency_key,
    fingerprint,result) values(p_admin_id,p_action,p_assignment_id,p_issue_id,v_intent,btrim(p_reason),p_idempotency_key,fp,result)
  returning * into x;
  insert into public.operational_events(service_request_id,actor_user_id,event_type,entity_type,entity_id,payload)
  select i.service_request_id,p_admin_id,'admin.payout_action_recorded','finance_payout_admin_action',x.id,
    jsonb_build_object('action',p_action,'assignmentId',p_assignment_id,'issueId',p_issue_id)
  from public.finance_payment_intents i where i.id=v_intent;
  return result||jsonb_build_object('actionId',x.id,'replayed',false);
end $$;

-- 6. Privileges --------------------------------------------------------------------------------------------------------
alter table public.finance_payout_tick_runs enable row level security;
alter table public.finance_marketplace_ledger_entries enable row level security;
alter table public.finance_payout_admin_actions enable row level security;
revoke all on public.finance_payout_tick_runs,public.finance_marketplace_ledger_entries,public.finance_payout_admin_actions
  from public,anon,authenticated,service_role;
grant select on public.finance_payout_tick_runs,public.finance_marketplace_ledger_entries,public.finance_payout_admin_actions
  to service_role;

revoke all on function public.t154_guard_payout_tick_run(),public.t154_check_marketplace_ledger_balance(),
  public.t154_payout_expire_stale_operations(),public.t154_payout_registration_attempts(uuid),
  public.t154_payout_registration_scan(),
  public.t154_payout_candidates(integer),public.t154_payout_claim_retrieve(uuid,uuid,uuid,text),
  public.t154_payout_claim_next(integer),public.t154_payout_post_ledger(uuid,text),
  public.t154_payout_finalize_retrieve(text,uuid,boolean,text,text,text,bigint,bigint,bigint,bigint,smallint,text,bigint,bigint,bigint,bigint,bigint),
  public.t154_payout_plan_assignment(uuid),public.t154_payout_tick_begin(),public.t154_payout_tick_finish(bigint,text,text,jsonb),
  public.t154_sweep_payout_tick_responses(),public.t154_enqueue_payout_tick(),public.t154_install_payout_cron(),
  public.t154_payout_health(),public.t154_admin_payout_overview(uuid,integer),
  public.t154_admin_payout_action(uuid,text,uuid,uuid,text,text)
  from public,anon,authenticated,service_role;
grant execute on function public.t154_payout_candidates(integer),public.t154_payout_claim_retrieve(uuid,uuid,uuid,text),
  public.t154_payout_claim_next(integer),
  public.t154_payout_finalize_retrieve(text,uuid,boolean,text,text,text,bigint,bigint,bigint,bigint,smallint,text,bigint,bigint,bigint,bigint,bigint),
  public.t154_payout_plan_assignment(uuid),public.t154_payout_tick_begin(),public.t154_payout_tick_finish(bigint,text,text,jsonb),
  public.t154_sweep_payout_tick_responses(),public.t154_enqueue_payout_tick(),public.t154_payout_health(),
  public.t154_admin_payout_overview(uuid,integer),public.t154_admin_payout_action(uuid,text,uuid,uuid,text,text)
  to service_role;

-- 7. Self-check --------------------------------------------------------------------------------------------------------
do $$
begin
  if (select merchant_model from public.finance_runtime_config where id=1) is distinct from 'standard'
     or exists(select 1 from public.finance_payout_tick_runs) or exists(select 1 from public.finance_marketplace_ledger_entries)
     or exists(select 1 from public.finance_payout_admin_actions)
  then raise exception 'T154 A6 self-check: unexpected state'; end if;
  if to_regprocedure('public.t154_payout_finalize_retrieve(text,uuid,boolean,text,text,text,bigint,bigint,bigint,bigint,smallint,text)') is not null
  then raise exception 'T154 A6 self-check: old finalize signature still present'; end if;
  if (select provolatile from pg_proc where oid='public.t154_payout_candidates(integer)'::regprocedure)<>'v'
  then raise exception 'T154 A6 self-check: candidates must be volatile'; end if;
  if exists(select 1 from pg_catalog.pg_namespace where nspname='cron')
     and exists(select 1 from cron.job where jobname='hizmetpey-t154-payout-tick')
  then raise exception 'T154 A6 self-check: payout cron must not be installed by the migration'; end if;
  if has_table_privilege('anon','public.finance_marketplace_ledger_entries','SELECT')
     or has_table_privilege('authenticated','public.finance_payout_admin_actions','SELECT')
     or has_table_privilege('service_role','public.finance_marketplace_ledger_entries','INSERT')
     or has_table_privilege('service_role','public.finance_payout_tick_runs','UPDATE')
     or has_function_privilege('anon','public.t154_admin_payout_action(uuid,text,uuid,uuid,text,text)','EXECUTE')
     or has_function_privilege('authenticated','public.t154_admin_payout_overview(uuid,integer)','EXECUTE')
     or has_function_privilege('service_role','public.t154_install_payout_cron()','EXECUTE')
     or has_function_privilege('service_role','public.t154_payout_post_ledger(uuid,text)','EXECUTE')
     or has_function_privilege('service_role','public.t154_payout_expire_stale_operations()','EXECUTE')
  then raise exception 'T154 A6 self-check: privilege residue'; end if;
end $$;

commit;
