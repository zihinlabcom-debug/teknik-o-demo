-- The financial transaction is authoritative. A provider claim timestamp is
-- only a provisional fallback for rows which have no linked event.
create function t100_private.g8_day(o public.finance_iyzico_operations) returns date language sql stable set search_path='' as $$
 select (coalesce((select min(t.occurred_at) from public.finance_transactions t where t.intent_id=o.intent_id
 and t.status='succeeded' and t.metadata->>'providerOperationId'=o.operation_id),o.created_at) at time zone 'Europe/Istanbul')::date;
$$;
revoke all on function t100_private.g8_day from public,anon,authenticated,service_role;

create table t100_private.g8_fees(
 observation uuid primary key references public.finance_marketplace_operations,
 intent_id uuid not null references public.finance_payment_intents,
 rate8 numeric(24,0),fixed8 numeric(24,0),returned_rate8 numeric(24,0),returned_fixed8 numeric(24,0),
 final_cost8 numeric(24,0),recorded_at timestamptz not null default clock_timestamp()
);
alter table t100_private.g8_fees enable row level security;
revoke all on t100_private.g8_fees from public,anon,authenticated,service_role;
create function public.t154_observe_fee(p_operation text,p_rate text,p_fixed text) returns void
language plpgsql security definer set search_path='' as $$
begin
 if p_rate!~'^[0-9]{1,24}$' or p_fixed!~'^[0-9]{1,24}$' then raise exception 'G8 fee precision';end if;
 insert into t100_private.g8_fees(observation,intent_id,rate8,fixed8)
 select o.id,o.intent_id,p_rate::numeric,p_fixed::numeric from public.finance_marketplace_operations o
 join t100_private.g8_scope s on s.intent_id=o.intent_id
 where o.operation_id=p_operation and o.operation='item_retrieve' and o.signature_verified and o.state='succeeded'
 and o.environment='sandbox' on conflict do nothing;
end $$;
revoke all on function public.t154_observe_fee from public,anon,authenticated;
grant execute on function public.t154_observe_fee to service_role;

-- Local TEST review only. Never mark a provider report as supplied.
create table public.t154_test_daily(
 run_day date, observed_at timestamptz default clock_timestamp(),summary jsonb not null,
 primary key(run_day,observed_at)
);
alter table public.t154_test_daily enable row level security;
revoke all on public.t154_test_daily from public,anon,authenticated,service_role;
grant select on public.t154_test_daily to service_role;

create function t100_private.g8_daily(stamp timestamptz) returns void language plpgsql set search_path='' as $$
declare d date; summary_now jsonb;
begin
 for d in select (stamp at time zone 'Europe/Istanbul')::date-x from generate_series(1,3) x loop
  if exists(select from public.t154_test_daily where run_day=d and observed_at>stamp-interval '1 hour') then continue; end if;
  select jsonb_build_object('operations',count(*),'unresolved',count(*) filter(where o.state in ('unknown','in_flight')),
    'provider','not_verified','bank','not_verified','moneyMoved',false,
    'digest',md5(string_agg(o.operation_id||o.state||o.amount::text,',' order by o.id)))
  into summary_now from public.finance_iyzico_operations o join t100_private.g8_scope g on g.intent_id=o.intent_id
  where t100_private.g8_day(o)=d;
  insert into public.t154_test_daily(run_day,observed_at,summary) values(d,stamp,summary_now);
 end loop;
end $$;
revoke all on function t100_private.g8_daily from public,anon,authenticated,service_role;
do $patch$
declare body text; before_text text; after_text text;
begin
 select pg_get_functiondef(oid) into strict body from pg_proc where pronamespace='public'::regnamespace and proname='t154_daily_reconciliation';
 before_text:=$old$d0:=p_day::timestamptz; d1:=(p_day+1)::timestamptz;$old$;
 after_text:=$new$d0:=p_day::timestamp at time zone 'Europe/Istanbul'; d1:=(p_day+1)::timestamp at time zone 'Europe/Istanbul';$new$;
 if array_length(string_to_array(body,before_text),1) is distinct from 2 then raise exception 'Unexpected t154_daily_reconciliation definition'; end if;
 body:=replace(body,before_text,after_text);
 before_text:=$old$i.updated_at<d1 and (i.updated_at>=d0 or exists(select 1 from public.finance_transactions t where t.intent_id=i.id and t.created_at>=d0 and t.created_at<d1))$old$;
 after_text:=$new$((i.created_at>=d0 and i.created_at<d1) or exists(select 1 from public.finance_transactions t where t.intent_id=i.id and t.occurred_at>=d0 and t.occurred_at<d1))$new$;
 if array_length(string_to_array(body,before_text),1) is distinct from 2 then raise exception 'Unexpected t154_daily_reconciliation definition'; end if;
 body:=replace(body,before_text,after_text);
 before_text:=$old$t.created_at>=d0 and t.created_at<d1$old$;
 after_text:=$new$t.occurred_at>=d0 and t.occurred_at<d1$new$;
 if array_length(string_to_array(body,before_text),1) is distinct from 2 then raise exception 'Unexpected t154_daily_reconciliation definition'; end if;
 body:=replace(body,before_text,after_text);
 before_text:=$old$o.updated_at>=d0 and o.updated_at<d1$old$;
 after_text:=$new$t100_private.g8_day(o)=p_day$new$;
 if array_length(string_to_array(body,before_text),1) is distinct from 2 then raise exception 'Unexpected t154_daily_reconciliation definition'; end if;
 body:=replace(body,before_text,after_text);
 before_text:=$old$p_day>current_date$old$;
 after_text:=$new$p_day>(now() at time zone 'Europe/Istanbul')::date$new$;
 if array_length(string_to_array(body,before_text),1) is distinct from 2 then raise exception 'Unexpected t154_daily_reconciliation definition'; end if;
 body:=replace(body,before_text,after_text);
 execute body;
 select pg_get_functiondef(oid) into strict body from pg_proc where pronamespace='t100_private'::regnamespace and proname='t154_import_day';
 before_text:=$old$set_config('TimeZone','UTC',true)$old$;
 after_text:=$new$set_config('TimeZone','Europe/Istanbul',true)$new$;
 if array_length(string_to_array(body,before_text),1) is distinct from 2 then raise exception 'Unexpected t154_import_day definition'; end if;
 body:=replace(body,before_text,after_text);
 before_text:=$old$o.updated_at::date=p_day$old$;
 after_text:=$new$t100_private.g8_day(o)=p_day$new$;
 if array_length(string_to_array(body,before_text),1) is distinct from 2 then raise exception 'Unexpected t154_import_day definition'; end if;
 body:=replace(body,before_text,after_text);
 execute body;
 select pg_get_functiondef(oid) into strict body from pg_proc where pronamespace='public'::regnamespace and proname='t154_test_watch';
 before_text:=$old$ stamp:=clock_timestamp();$old$;
 after_text:=$new$ stamp:=clock_timestamp();
 perform t100_private.g8_daily(stamp);$new$;
 if array_length(string_to_array(body,before_text),1) is distinct from 2 then raise exception 'Unexpected t154_test_watch definition'; end if;
 body:=replace(body,before_text,after_text);
 execute body;
end $patch$;
