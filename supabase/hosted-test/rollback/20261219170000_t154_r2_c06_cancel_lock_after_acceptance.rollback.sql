-- Rollback of 20261219170000_t154_r2_c06_cancel_lock_after_acceptance (no data written by the forward migration).
begin;
drop trigger if exists t154_r2_customer_cancel_lock on public.t100_finalizations;
drop function if exists t100_private.t154_r2_customer_cancel_lock();
drop function if exists public.t100_cancellation_policy(uuid,uuid);
drop function if exists t100_private.t154_r2_additional_cost_accepted(uuid);
alter function t100_private.pre_t154_r2_cancellation_policy(uuid,uuid) rename to t100_cancellation_policy;
alter function t100_private.t100_cancellation_policy(uuid,uuid) set schema public;
revoke all on function public.t100_cancellation_policy(uuid,uuid) from public,anon,authenticated;
grant execute on function public.t100_cancellation_policy(uuid,uuid) to service_role;
commit;
