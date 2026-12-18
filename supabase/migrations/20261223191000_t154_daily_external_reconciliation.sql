-- TEST: complete prior Istanbul-day reporting snapshot and visible local differences.
-- This is observational: no money movement, no provider retry, no settlement claim.
create table t100_private.g13_daily_report_evidence(
 run_day date primary key,
 pages integer not null check(pages between 1 and 100),
 digest text not null check(digest ~ '^[a-f0-9]{64}$'),
 rows jsonb not null check(jsonb_typeof(rows)='array'),
 recorded_at timestamptz not null default clock_timestamp()
);
alter table t100_private.g13_daily_report_evidence enable row level security;
revoke all on t100_private.g13_daily_report_evidence from public,anon,authenticated,service_role;

create function public.t154_daily_external_reconciliation(p_day date,p_pages integer,p_digest text,p_rows jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare row_data jsonb; v_type text; v_id text; v_payment text; v_basket text;
 v_conversation text; v_currency text; v_minor bigint; v_item text; v_phase text;
 v_intent uuid; v_request uuid; v_match boolean; findings jsonb:='[]'::jsonb;
 prior t100_private.g13_daily_report_evidence%rowtype; summary jsonb; opened integer:=0; n integer;
begin
 if not exists(select 1 from public.finance_runtime_config where id=1 and provider='iyzico'
  and environment='sandbox' and gate_mode='test_only' and iyzico_sandbox_enabled)
 then raise exception 'T154 Sandbox disabled'; end if;
 if p_day is null or p_day>=(clock_timestamp() at time zone 'Europe/Istanbul')::date
  or p_pages not between 1 and 100 or p_digest !~ '^[a-f0-9]{64}$'
  or jsonb_typeof(p_rows) is distinct from 'array' or jsonb_array_length(p_rows)>5000
 then raise exception 'T154 daily report scope'; end if;
 select * into prior from t100_private.g13_daily_report_evidence where run_day=p_day for update;
 if prior.run_day is not null then
  if prior.digest is distinct from p_digest or prior.pages<>p_pages or prior.rows<>p_rows
  then raise exception 'T154 daily report changed'; end if;
  return (select r.summary from public.finance_reconciliation_runs r where r.run_day=p_day);
 end if;
 if exists(select 1 from jsonb_array_elements(p_rows) x
  group by x->>'type',x->>'transactionId' having count(*)>1)
 then raise exception 'T154 duplicate daily transaction'; end if;
 for row_data in select value from jsonb_array_elements(p_rows) loop
  v_type:=row_data->>'type';v_id:=row_data->>'transactionId';
  v_payment:=row_data->>'paymentId';v_item:=row_data->>'paymentTxId';
  v_conversation:=row_data->>'conversationId';v_basket:=row_data->>'basketId';
  v_currency:=row_data->>'currency';v_phase:=row_data->>'phase';
  if v_type not in ('PAYMENT','CANCEL','REFUND') or v_id !~ '^[0-9]{1,24}$'
   or v_payment !~ '^[0-9]{1,24}$' or v_item !~ '^[0-9]{1,24}$'
   or v_conversation is null or length(v_conversation) not between 1 and 128
   or v_basket is null or length(v_basket) not between 1 and 128
   or v_currency !~ '^[A-Z]{3}$' or v_phase is null or length(v_phase)>24
   or row_data->>'amountMinor' !~ '^[0-9]{1,15}$'
   or row_data->>'transactionDate' !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2} [0-9]{2}:[0-9]{2}:[0-9]{2}$'
   or left(row_data->>'transactionDate',10)<>p_day::text
  then raise exception 'T154 daily report row'; end if;
  v_minor:=(row_data->>'amountMinor')::bigint;
  select i.id,i.service_request_id into v_intent,v_request
   from public.finance_payment_intents i where i.service_request_id::text=v_basket
    and exists(select 1 from public.finance_iyzico_operations o where o.intent_id=i.id and o.payment_id=v_payment)
   order by i.created_at limit 1;
  v_match:=false;
  if v_intent is not null then
   if v_type='PAYMENT' then
    select exists(select 1 from public.finance_iyzico_operations o
     where o.intent_id=v_intent and o.payment_id=v_payment and o.payment_transaction_id=v_item
      and o.currency=v_currency and round(o.amount*100)::bigint=v_minor
      and o.state='succeeded' and o.signature_verified
      and ((o.operation='authorize' and o.conversation_id=v_conversation and v_phase in ('PRE_AUTH','POST_AUTH'))
       or (o.operation='direct_charge' and o.conversation_id=v_conversation and v_phase='AUTH')))
    into v_match;
   elsif v_type='CANCEL' then
    select exists(select 1 from public.finance_iyzico_operations o
     where o.intent_id=v_intent and o.payment_id=v_payment and o.conversation_id=v_conversation
      and o.currency=v_currency and round(o.amount*100)::bigint=v_minor and o.operation='cancel'
      and (o.state='succeeded' and o.signature_verified or o.state='report_verified'
       and exists(select 1 from t100_private.t154_cancel_report_evidence e
        where e.operation_id=o.operation_id and e.refund_id=v_id)))
    into v_match;
   else
    select exists(select 1 from public.finance_iyzico_operations o
     where o.intent_id=v_intent and o.payment_id=v_payment and o.payment_transaction_id=v_item
      and o.conversation_id=v_conversation and o.currency=v_currency
      and round(o.amount*100)::bigint=v_minor and o.operation='refund'
      and (o.state='succeeded' and o.signature_verified or o.state='report_verified'
       and exists(select 1 from t100_private.g13_refund_dual_evidence e
        where e.operation_id=o.operation_id and e.refund_tx_id=v_id)))
    into v_match;
   end if;
  end if;
  if not v_match then
   findings:=findings||jsonb_build_array(jsonb_build_object('code','g13_provider_without_matching_local',
    'type',v_type,'transactionId',v_id,'paymentId',v_payment,'requestId',v_basket,
    'amountMinor',v_minor,'currency',v_currency,'intentId',v_intent));
   if v_intent is not null then
    insert into public.finance_reconciliation_issues(service_request_id,intent_id,code,detail)
    values(v_request,v_intent,'g13_provider_without_matching_local',
     jsonb_build_object('day',p_day,'type',v_type,'transactionId',v_id,'paymentId',v_payment,
      'amountMinor',v_minor,'currency',v_currency))
    on conflict (intent_id,code) where status='open' do nothing;
    get diagnostics n=row_count;opened:=opened+n;
   end if;
  end if;
 end loop;
 insert into t100_private.g13_daily_report_evidence(run_day,pages,digest,rows)
 values(p_day,p_pages,p_digest,p_rows);
 summary:=jsonb_build_object('day',p_day,'providerPages',p_pages,'providerRows',jsonb_array_length(p_rows),
  'findings',jsonb_array_length(findings),'issuesOpened',opened,'items',findings,
  'providerReportSupplied',true,'evidenceLevel','provider_report_unsigned',
  'settlementFinal',false,'moneyMoved',false,'digest',p_digest);
 insert into public.finance_reconciliation_runs(run_day,provider_report_supplied,summary)
 values(p_day,true,summary)
 on conflict(run_day) do update set provider_report_supplied=true,summary=excluded.summary,
  updated_at=clock_timestamp();
 return summary;
end $$;
revoke all on function public.t154_daily_external_reconciliation(date,integer,text,jsonb) from public,anon,authenticated;
grant execute on function public.t154_daily_external_reconciliation(date,integer,text,jsonb) to service_role;
