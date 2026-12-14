-- Rollback of 20261219160000. Run reports are audit evidence: refuse while any exist.
-- Issues it opened stay in finance_reconciliation_issues (pre-existing table) and are not removed.
begin;
do $$ begin if exists(select 1 from public.finance_reconciliation_runs) then
  raise exception 'T154 rollback refused: reconciliation runs exist'; end if; end $$;
drop function if exists public.t154_daily_reconciliation(date,jsonb);
drop table if exists public.finance_reconciliation_runs;
commit;
