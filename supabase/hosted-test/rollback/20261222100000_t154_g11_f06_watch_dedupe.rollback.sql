-- Rollback of 20261222100000: restores the G10 t154_test_watch (md5 d1213d68...) and the one-row-per-level inbox.
-- Refuses when a watch has a second episode, because the old inbox key cannot hold it; alert history is never deleted.
do $guard$ begin
 if exists(select from public.t154_test_inbox where episode>1) or exists(select from t100_private.g8_watch where episode>1)
 then raise exception 'G11 F06 rollback: reopened watch episodes exist; resolve manually, history is not deleted'; end if;
end $guard$;
CREATE OR REPLACE FUNCTION public.t154_test_watch()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare stamp timestamptz; n int;
begin
 if not public.t154_payout_runtime_ready() or not pg_try_advisory_xact_lock(154,804) then return 0;end if;
 stamp:=clock_timestamp();
 perform t100_private.g8_daily(stamp);
 perform t100_private.g8_dispatch();
 with pending as (
 select 'payment/'||id ref,intent_id,operation kind,created_at started,coalesce(error_code,'') code
 from public.finance_iyzico_operations where state='unknown' or (state='in_flight' and lease_expires_at<=stamp)
 union all
 select 'market/'||id,intent_id,operation,created_at,coalesce(error_code,'') from public.finance_marketplace_operations
 where state in ('unknown','accepted') or (state='in_flight' and lease_expires_at<=stamp)
 union all
 select 'issue/'||id,intent_id,code,created_at,code from public.finance_reconciliation_issues ri where status='open'
 and not (ri.code='full_refund_closed' and exists(select from public.t154_refund_decisions fd
  join t100_private.g10_refund_progress fg on fg.decision_id=fd.id
  where fd.intent_id=ri.intent_id and fd.g7_full and fg.stage='booked'))
 union all
 select 'final/'||id,intent_id,'finalization',created_at,'' from public.t100_finalizations where state='unknown'
 union all
 select 'journal/'||id,intent_id,'journal',created_at,'' from public.t154_refund_decisions d
 where amount_minor>0 and exists(select from public.finance_iyzico_operations o where o.intent_id=d.intent_id
 and o.operation_id=t100_private.t154_refund_key(d.intent_id,d.id) and o.state='succeeded' and o.signature_verified)
 and not exists(select from public.t154_marketplace_adjustments j where j.decision_id=d.id))
 insert into t100_private.g8_watch as w(ref,intent_id,kind,first_at,urgent,last_seen)
 select p.ref,p.intent_id,p.kind,least(stamp,p.started),p.code~'(mismatch|duplicate)',stamp
 from pending p join t100_private.g8_scope s using(intent_id)
 on conflict(ref) do update set last_seen=stamp,urgent=w.urgent or excluded.urgent where w.closed_at is null;
 update t100_private.g8_watch set closed_at=stamp where last_seen<stamp and closed_at is null;
 update public.t154_test_inbox i set resolved_at=w.closed_at from t100_private.g8_watch w
 where w.ref=i.watch_ref and w.closed_at is not null and i.resolved_at is null;
 insert into public.t154_test_inbox(watch_ref,level)
 select w.ref,x from t100_private.g8_watch w cross join lateral t100_private.g8_levels(stamp-w.first_at,w.urgent) x
 where w.closed_at is null on conflict do nothing;
 get diagnostics n=row_count;
 return n;
end $function$

;
revoke all on function public.t154_test_watch() from public,anon,authenticated;
grant execute on function public.t154_test_watch() to service_role;
alter table public.t154_test_inbox drop constraint t154_test_inbox_pkey;
alter table public.t154_test_inbox add primary key(watch_ref,level);
alter table public.t154_test_inbox drop column episode;
alter table t100_private.g8_watch drop column episode;
