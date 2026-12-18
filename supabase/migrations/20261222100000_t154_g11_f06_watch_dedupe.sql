-- T154 G11 F06: one finance alert per real problem in the TEST watch (t154_test_watch).
--
-- Found on TEST (G9 S3 / G10): every failed provider read of one payout item opened its own watch and its own
-- review/finance/critical alerts (19 watches for one item), and the watches never closed after a later signed read
-- succeeded. An 'iyzico_<operation>_unknown' reconciliation issue and the payment operation it was raised for were
-- watched (and alerted) twice. A watch that had closed was never watched again when its problem came back, and an
-- in-flight lease that briefly renewed closed the watch and restarted its clock.
--
-- Rules after this migration (the 10/12/15 minute levels and the scope list are unchanged):
--  * A failed item_retrieve (read only, no financial effect) is superseded by a later signed, successful
--    item_retrieve of the same item (or of the same payment, for a payment-level read). Unresolved repeated reads of one item are one watch, named after the first
--    failed read of the episode.
--  * An 'iyzico_<op>_unknown' issue shares the watch of its payment operation <op> (the unresolved one, else the latest
--    one started before the issue was raised); the watch
--    stays open while either of them is unresolved. Every other issue keeps its own watch.
--  * A watch closes after two quiet minutes (a lease that renews for one tick does not reset the clock); alerts are
--    only raised in a tick that still sees the problem, so a problem solved before a threshold raises no alert.
--  * A closed watch whose problem returns opens a new episode with its own clock and its own alerts; earlier alerts
--    and their resolution times are kept.
--  * The G10 exclusion of a booked full refund's 'full_refund_closed' block is unchanged.
do $guard$ begin
 if (select md5(pg_get_functiondef('public.t154_test_watch()'::regprocedure)))<>'d1213d68681989c6bb1b8a6974ce38bf'
 then raise exception 'G11 F06: unexpected t154_test_watch definition'; end if;
end $guard$;

alter table t100_private.g8_watch add column episode integer not null default 1 check(episode>=1);
alter table public.t154_test_inbox add column episode integer not null default 1 check(episode>=1);
alter table public.t154_test_inbox drop constraint t154_test_inbox_pkey;
alter table public.t154_test_inbox add primary key(watch_ref,level,episode);

create or replace function public.t154_test_watch() returns integer language plpgsql security definer set search_path='' as $function$
declare stamp timestamptz; n int;
begin
 if not public.t154_payout_runtime_ready() or not pg_try_advisory_xact_lock(154,804) then return 0;end if;
 stamp:=clock_timestamp();
 perform t100_private.g8_daily(stamp);
 perform t100_private.g8_dispatch();
 with market as (
  select m.id,m.intent_id,m.item_id,m.operation,m.created_at,coalesce(m.error_code,'') code
  from public.finance_marketplace_operations m
  where (m.state in ('unknown','accepted') or (m.state='in_flight' and m.lease_expires_at<=stamp))
   and not (m.operation='item_retrieve' and exists(select from public.finance_marketplace_operations s
    where s.intent_id=m.intent_id and s.item_id is not distinct from m.item_id and s.operation='item_retrieve' and s.state='succeeded' and s.signature_verified
     and s.created_at>m.created_at))
 ), raw as (
  select 'payment/'||id ref,intent_id,operation kind,created_at started,coalesce(error_code,'') code
  from public.finance_iyzico_operations where state='unknown' or (state='in_flight' and lease_expires_at<=stamp)
  union all
  select 'market/'||case when operation='item_retrieve'
   then first_value(id) over(partition by intent_id,item_id,operation order by created_at,id) else id end,
   intent_id,operation,created_at,code from market
  union all
  select coalesce((select 'payment/'||o.id from public.finance_iyzico_operations o
    where o.intent_id=ri.intent_id and ri.code='iyzico_'||o.operation||'_unknown'
    order by (o.state='unknown' or (o.state='in_flight' and o.lease_expires_at<=stamp)) desc,o.created_at<=ri.created_at desc,
     o.created_at desc,o.id limit 1),
   'issue/'||ri.id),ri.intent_id,ri.code,ri.created_at,ri.code
  from public.finance_reconciliation_issues ri where status='open'
  and not (ri.code='full_refund_closed' and exists(select from public.t154_refund_decisions fd
   join t100_private.g10_refund_progress fg on fg.decision_id=fd.id
   where fd.intent_id=ri.intent_id and fd.g7_full and fg.stage='booked'))
  union all
  select 'final/'||id,intent_id,'finalization',created_at,'' from public.t100_finalizations where state='unknown'
  union all
  select 'journal/'||id,intent_id,'journal',created_at,'' from public.t154_refund_decisions d
  where amount_minor>0 and exists(select from public.finance_iyzico_operations o where o.intent_id=d.intent_id
  and o.operation_id=t100_private.t154_refund_key(d.intent_id,d.id) and o.state='succeeded' and o.signature_verified)
  and not exists(select from public.t154_marketplace_adjustments j where j.decision_id=d.id)
 ), pending as (
  select ref,intent_id,(array_agg(kind order by started,kind))[1] kind,min(started) started,
   bool_or(code~'(mismatch|duplicate)') urgent
  from raw group by ref,intent_id
 )
 insert into t100_private.g8_watch as w(ref,intent_id,kind,first_at,urgent,last_seen)
 select p.ref,p.intent_id,p.kind,least(stamp,p.started),p.urgent,stamp
 from pending p join t100_private.g8_scope s using(intent_id)
 on conflict(ref) do update set last_seen=stamp,
  urgent=case when w.closed_at is null then w.urgent or excluded.urgent else excluded.urgent end,
  first_at=case when w.closed_at is null then w.first_at else stamp end,
  episode=case when w.closed_at is null then w.episode else w.episode+1 end,
  closed_at=null;
 update t100_private.g8_watch set closed_at=stamp where closed_at is null and last_seen<stamp-interval '2 minutes';
 update public.t154_test_inbox i set resolved_at=w.closed_at from t100_private.g8_watch w
 where w.ref=i.watch_ref and i.episode=w.episode and w.closed_at is not null and i.resolved_at is null;
 insert into public.t154_test_inbox(watch_ref,level,episode)
 select w.ref,x,w.episode from t100_private.g8_watch w cross join lateral t100_private.g8_levels(stamp-w.first_at,w.urgent) x
 where w.closed_at is null and w.last_seen=stamp on conflict do nothing;
 get diagnostics n=row_count;
 return n;
end $function$;
revoke all on function public.t154_test_watch() from public,anon,authenticated;
grant execute on function public.t154_test_watch() to service_role;
