-- Read-only observation of explicitly enrolled TEST operations. No mutation dispatch.
create table t100_private.g8_watch(
 ref text primary key, intent_id uuid not null references t100_private.g8_scope,
 kind text not null, first_at timestamptz not null, closed_at timestamptz,
 urgent boolean not null, last_seen timestamptz not null
);
create table public.t154_test_inbox(
 watch_ref text references t100_private.g8_watch, level text check(level in ('review','finance','critical')),
 delivered_at timestamptz not null default clock_timestamp(), resolved_at timestamptz,
 primary key(watch_ref,level)
);
alter table public.t154_test_inbox enable row level security;
alter table t100_private.g8_watch enable row level security;
revoke all on t100_private.g8_watch,public.t154_test_inbox from public,anon,authenticated,service_role;
grant select on public.t154_test_inbox to service_role;
create function t100_private.g8_levels(age interval,urgent boolean) returns setof text language sql immutable set search_path='' as $$
 select label from (values('review',10),('finance',12),('critical',15)) v(label,m)
 where age>=make_interval(mins=>m) or (urgent and label='critical');
$$;
revoke all on function t100_private.g8_levels from public,anon,authenticated,service_role;

create function public.t154_test_watch() returns int language plpgsql security definer set search_path='' as $$
declare stamp timestamptz; n int;
begin
 if not public.t154_payout_runtime_ready() or not pg_try_advisory_xact_lock(154,804) then return 0;end if;
 stamp:=clock_timestamp();
 with pending as (
 select 'payment/'||id ref,intent_id,operation kind,created_at started,coalesce(error_code,'') code
 from public.finance_iyzico_operations where state='unknown' or (state='in_flight' and lease_expires_at<=stamp)
 union all
 select 'market/'||id,intent_id,operation,created_at,coalesce(error_code,'') from public.finance_marketplace_operations
 where state in ('unknown','accepted') or (state='in_flight' and lease_expires_at<=stamp)
 union all
 select 'issue/'||id,intent_id,code,created_at,code from public.finance_reconciliation_issues where status='open'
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
end $$;
revoke all on function public.t154_test_watch from public,anon,authenticated;
grant execute on function public.t154_test_watch to service_role;
