do $$ begin
 if exists(select 1 from t100_private.g13_daily_report_evidence)
 then raise exception 'T154 observed daily report cannot be rolled back'; end if;
end $$;
drop function public.t154_daily_external_reconciliation(date,integer,text,jsonb);
drop table t100_private.g13_daily_report_evidence;
