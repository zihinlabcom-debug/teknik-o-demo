-- T154 G1 / E13 — daily automatic financial reconciliation (closed-test minimum, LOCAL ONLY until approved).
-- Detects; never moves money and never retries an uncertain provider operation. Findings become open
-- finance_reconciliation_issues (one open issue per intent+code, existing unique index) and one daily run report.
-- Provider side: iyzico offers no documented settlement-report endpoint this project uses, so the provider list is an
-- optional input (p_provider_report, built by the caller from signed per-payment retrieve answers). When it is null
-- only local consistency is checked and the report says so. No scheduler is installed by this migration.
create table public.finance_reconciliation_runs(
  id uuid primary key default gen_random_uuid(),
  run_day date not null unique,
  provider_report_supplied boolean not null,
  summary jsonb not null check (jsonb_typeof(summary)='object'),
  created_at timestamptz not null default clock_timestamp(),
  updated_at timestamptz not null default clock_timestamp()
);
alter table public.finance_reconciliation_runs enable row level security;
revoke all on table public.finance_reconciliation_runs from public,anon,authenticated,service_role;
grant select on table public.finance_reconciliation_runs to service_role;

create function public.t154_daily_reconciliation(p_day date,p_provider_report jsonb default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare d0 timestamptz; d1 timestamptz; f jsonb:='[]'::jsonb; r record; opened int:=0; s jsonb; n int;
begin
  if p_day is null or p_day>current_date then raise exception 'T154 reconciliation day invalid'; end if;
  if p_provider_report is not null and jsonb_typeof(p_provider_report)<>'array' then raise exception 'T154 provider report invalid'; end if;
  d0:=p_day::timestamptz; d1:=(p_day+1)::timestamptz;

  -- R1 intent totals vs succeeded transactions (capture / refund)
  for r in
    select i.id intent_id,i.service_request_id,i.captured_amount,i.refunded_amount,
      coalesce((select sum(amount) from public.finance_transactions t where t.intent_id=i.id and t.operation='capture' and t.status='succeeded'),0) cap,
      coalesce((select sum(amount) from public.finance_transactions t where t.intent_id=i.id and t.operation='refund' and t.status='succeeded'),0) ref
    from public.finance_payment_intents i
    where i.updated_at<d1 and (i.updated_at>=d0 or exists(select 1 from public.finance_transactions t where t.intent_id=i.id and t.created_at>=d0 and t.created_at<d1))
  loop
    if r.cap<>r.captured_amount or r.ref<>r.refunded_amount then
      f:=f||jsonb_build_array(jsonb_build_object('code','e13_intent_total_mismatch','intentId',r.intent_id,'requestId',r.service_request_id,
        'intentCaptured',r.captured_amount,'txCaptured',r.cap,'intentRefunded',r.refunded_amount,'txRefunded',r.ref));
    end if;
  end loop;

  -- R2 succeeded money transaction without balanced ledger lines
  for r in
    select t.id,t.intent_id,t.service_request_id,t.operation,t.amount,
      coalesce((select sum(amount) from public.finance_ledger_entries l where l.transaction_id=t.id and l.direction='debit'),0) dr
    from public.finance_transactions t
    where t.status='succeeded' and t.operation in ('capture','refund') and t.created_at>=d0 and t.created_at<d1
  loop
    if r.dr<>r.amount then
      f:=f||jsonb_build_array(jsonb_build_object('code','e13_ledger_missing','intentId',r.intent_id,'requestId',r.service_request_id,
        'transactionId',r.id,'operation',r.operation,'amount',r.amount,'ledgerDebit',r.dr));
    end if;
  end loop;

  -- R3 provider operations still uncertain after one hour (never retried here)
  for r in
    select o.intent_id,o.service_request_id,o.operation,o.operation_id,o.created_at from public.finance_iyzico_operations o
    where o.state in ('unknown','in_flight') and o.created_at<d1 and o.created_at<clock_timestamp()-interval '1 hour'
  loop
    f:=f||jsonb_build_array(jsonb_build_object('code','e13_provider_uncertain','intentId',r.intent_id,'requestId',r.service_request_id,
      'operation',r.operation,'operationId',r.operation_id,'since',r.created_at));
  end loop;
  for r in
    select o.intent_id,i.service_request_id,o.operation,o.operation_id,o.created_at from public.finance_marketplace_operations o
    join public.finance_payment_intents i on i.id=o.intent_id
    where o.state in ('unknown','in_flight','accepted') and o.created_at<d1 and o.created_at<clock_timestamp()-interval '1 hour'
  loop
    f:=f||jsonb_build_array(jsonb_build_object('code','e13_marketplace_uncertain','intentId',r.intent_id,'requestId',r.service_request_id,
      'operation',r.operation,'operationId',r.operation_id,'since',r.created_at));
  end loop;

  -- R4 approved payout without its approval ledger group (technician payable / commission / fee)
  for r in
    select a.id,it.intent_id,it.service_request_id,a.technician_minor,a.platform_minor,
      coalesce((select sum(amount_minor) from public.finance_marketplace_ledger_entries e where e.assignment_id=a.id and e.account='technician_payable' and e.direction='credit'),0) tp
    from public.finance_payout_assignments a join public.finance_payment_items it on it.id=a.item_id
    where a.state='approved' and a.approved_at>=d0 and a.approved_at<d1
  loop
    if r.tp<>r.technician_minor then
      f:=f||jsonb_build_array(jsonb_build_object('code','e13_payout_ledger_mismatch','intentId',r.intent_id,'requestId',r.service_request_id,
        'assignmentId',r.id,'technicianMinor',r.technician_minor,'ledgerTechnicianMinor',r.tp));
    end if;
  end loop;

  -- R5 provider report comparison (optional input): [{paymentId, operation, amountMinor}]
  if p_provider_report is not null then
    for r in
      select p->>'paymentId' payment_id,p->>'operation' operation,(p->>'amountMinor')::bigint amount_minor,
        (select o.intent_id from public.finance_iyzico_operations o where o.payment_id=p->>'paymentId' order by o.created_at limit 1) intent_id,
        (select o.service_request_id from public.finance_iyzico_operations o where o.payment_id=p->>'paymentId' order by o.created_at limit 1) request_id,
        (select coalesce(sum(round(o.amount*100)),0)::bigint from public.finance_iyzico_operations o
          where o.payment_id=p->>'paymentId' and o.operation=p->>'operation' and o.state='succeeded') local_minor
      from jsonb_array_elements(p_provider_report) p
    loop
      if r.payment_id is null or r.operation is null or r.amount_minor is null then raise exception 'T154 provider report row invalid'; end if;
      if r.intent_id is null then
        f:=f||jsonb_build_array(jsonb_build_object('code','e13_provider_record_unknown_locally','paymentId',r.payment_id,'operation',r.operation,'amountMinor',r.amount_minor));
      elsif r.local_minor<>r.amount_minor then
        f:=f||jsonb_build_array(jsonb_build_object('code','e13_provider_amount_mismatch','intentId',r.intent_id,'requestId',r.request_id,
          'paymentId',r.payment_id,'operation',r.operation,'providerMinor',r.amount_minor,'localMinor',r.local_minor));
      end if;
    end loop;
    for r in
      select o.intent_id,o.service_request_id,o.payment_id,o.operation,round(o.amount*100)::bigint amount_minor from public.finance_iyzico_operations o
      where o.state='succeeded' and o.operation in ('authorize','capture','refund','cancel','direct_charge') and o.updated_at>=d0 and o.updated_at<d1
        and not exists(select 1 from jsonb_array_elements(p_provider_report) p where p->>'paymentId'=o.payment_id and p->>'operation'=o.operation)
    loop
      f:=f||jsonb_build_array(jsonb_build_object('code','e13_local_record_missing_at_provider','intentId',r.intent_id,'requestId',r.service_request_id,
        'paymentId',r.payment_id,'operation',r.operation,'amountMinor',r.amount_minor));
    end loop;
  end if;

  -- open one issue per intent+code (existing partial unique index keeps it idempotent); unknown-intent rows stay in the report
  for r in select x from jsonb_array_elements(f) x where x ? 'intentId' loop
    insert into public.finance_reconciliation_issues(service_request_id,intent_id,code,detail)
    values((r.x->>'requestId')::uuid,(r.x->>'intentId')::uuid,r.x->>'code',(r.x-'code')||jsonb_build_object('day',p_day))
    on conflict (intent_id,code) where status='open' do nothing;
    get diagnostics n=row_count; opened:=opened+n;
  end loop;

  s:=jsonb_build_object('day',p_day,'findings',jsonb_array_length(f),'issuesOpened',opened,
    'providerReportSupplied',p_provider_report is not null,'moneyMoved',false,
    'byCode',coalesce((select jsonb_object_agg(c,k) from (select x->>'code' c,count(*) k from jsonb_array_elements(f) x group by 1) z),'{}'::jsonb),
    'items',f);
  insert into public.finance_reconciliation_runs(run_day,provider_report_supplied,summary) values(p_day,p_provider_report is not null,s)
  on conflict (run_day) do update set provider_report_supplied=excluded.provider_report_supplied,summary=excluded.summary,updated_at=clock_timestamp();
  return s;
end $$;
revoke all on function public.t154_daily_reconciliation(date,jsonb) from public,anon,authenticated;
grant execute on function public.t154_daily_reconciliation(date,jsonb) to service_role;
