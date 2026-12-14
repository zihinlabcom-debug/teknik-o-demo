-- Rollback of 20261219180000_t154_r2_c01_lower_final_price. Refuses when a final price was reported: those rows are
-- the basis of captured amounts and customer notifications and must not disappear.
begin;
do $$ begin
  if exists(select 1 from public.t154_final_price_reports) then
    raise exception 'refusing rollback: t154_final_price_reports has rows (financial evidence)';
  end if;
end $$;
drop function if exists t100_private.pre_t102_apply(uuid,text);
alter function t100_private.pre_t154_r2_apply(uuid,text) rename to pre_t102_apply;
revoke all on function t100_private.pre_t102_apply(uuid,text) from public,anon,authenticated,service_role;
drop function if exists t100_private.fee_scope(uuid,numeric);
alter function t100_private.pre_t154_r2_fee_scope(uuid,numeric) rename to fee_scope;
revoke all on function t100_private.fee_scope(uuid,numeric) from public,anon,authenticated,service_role;
drop trigger if exists t154_r2_record_remainder on public.t100_finalizations;
drop function if exists t100_private.t154_r2_record_remainder();
drop function if exists public.t154_complete_service_job_with_final_price(uuid,uuid,numeric,text);
drop trigger if exists t154_r2_final_price_amount on public.t100_finalizations;
drop function if exists t100_private.t154_r2_final_price_amount();
drop table if exists public.t154_final_price_reports;
commit;
