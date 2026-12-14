-- T154 G1 / D05 + D08 + D09 — refund share allocation and reversal ledger. Disposable replica ONLY; rolled back.
\set ON_ERROR_STOP on
select set_config('t154.disposable',:'t154_disposable',false);
do $$ begin
  if current_setting('t154.disposable')<>'network-none-replica' or inet_server_addr() is not null
  then raise exception 'refusing: not a disposable network-less replica'; end if;
end $$;
begin;
create function pg_temp.ok(b boolean,m text)returns void language plpgsql as $$begin if not coalesce(b,false) then raise exception 'RF FAIL: %',m; end if; raise notice 'RF OK: %',m; end$$;
create function pg_temp.err(q text)returns text language plpgsql as $$begin execute q; return null; exception when others then return sqlerrm; end$$;
create function pg_temp.a(s bigint,x bigint,p bigint,r bigint)returns jsonb language sql as $$select public.t154_refund_share_allocation(s,x,p,r)$$;
-- Locked example: 10.000 TL service (7.000 / 3.000), 2.000 TL partial refund -> technician 5.000, HizmetPey 3.000.
select pg_temp.ok(pg_temp.a(1000000,0,0,200000)@>'{"decision":"deduct_technician","technicianMinor":500000,"platformMinor":300000}','D05-1 locked example 10000/2000 -> 5000/3000');
-- Earlier partial refunds are cumulative.
select pg_temp.ok(pg_temp.a(1000000,0,200000,300000)@>'{"technicianMinor":200000,"platformMinor":300000,"refundedTotalMinor":500000}','D05-2 cumulative partial refunds');
-- Refund exactly equal to the technician share: technician 0, commission kept.
select pg_temp.ok(pg_temp.a(1000000,0,0,700000)@>'{"decision":"deduct_technician","technicianMinor":0,"platformMinor":300000}','D05-3 refund equal to technician share');
-- Refund above the technician share (not full): no negative balance, admin decides.
select pg_temp.ok(pg_temp.a(1000000,0,0,700001)@>'{"decision":"admin_decision_required","reason":"refund_exceeds_technician_share"}'
  and pg_temp.a(1000000,0,0,700001)->'technicianMinor'='null'::jsonb,'D05-4 above technician share -> admin decision, no negative balance');
-- Additional cost is 100 % technician: it absorbs partial refunds first in the technician share.
select pg_temp.ok(pg_temp.a(1000000,150000,0,200000)@>'{"technicianMinor":650000,"platformMinor":300000}','D05-5 additional cost counted in technician share');
-- D08 full refund zeroes both shares, also after earlier partial refunds.
select pg_temp.ok(pg_temp.a(1000000,0,0,1000000)@>'{"decision":"full_refund","technicianMinor":0,"platformMinor":0,"customerRefundMinor":1000000}','D08-1 full refund zeroes both shares');
select pg_temp.ok(pg_temp.a(1000000,0,200000,800000)@>'{"decision":"full_refund","customerRefundMinor":800000,"refundedTotalMinor":1000000}','D08-2 full refund after partial refunds');
select pg_temp.ok(pg_temp.err('select public.t154_refund_share_allocation(1000000,0,200000,800001)') ~ 'exceeds captured','D08-3 never more than captured');
select pg_temp.ok(pg_temp.err('select public.t154_refund_share_allocation(1000000,0,0,0)') ~ 'input invalid','D08-4 zero refund refused');
-- Odd cents: 70/30 half-up from the shared split function (1001 -> 701/300).
select pg_temp.ok(pg_temp.a(1001,0,0,1)@>'{"technicianMinor":700,"platformMinor":300}','D05-6 cents follow the shared split');
-- D09: ledger history is append-only and balanced (existing triggers), refunds are reversal entries.
select pg_temp.ok((select count(*)=1 from pg_trigger where tgrelid='public.finance_ledger_entries'::regclass and tgname='finance_ledger_entries_append_only'),'D09-1 append-only trigger present');
select pg_temp.ok((select count(*)=1 from pg_trigger where tgrelid='public.finance_ledger_entries'::regclass and tgname='finance_ledger_balance_check'),'D09-2 balance constraint trigger present');
select pg_temp.ok(pg_temp.err($q$update public.finance_ledger_entries set amount=amount where id=(select id from public.finance_ledger_entries limit 1)$q$) is not null
  or not exists(select 1 from public.finance_ledger_entries),'D09-3 update of a ledger row refused');
select pg_temp.ok(not has_function_privilege('authenticated','public.t154_refund_share_allocation(bigint,bigint,bigint,bigint)','EXECUTE'),'RF-ACL client roles cannot call');
select 'T154_G1_REFUND_ALLOCATION_INTEGRATION|PASS' as result;
rollback;
