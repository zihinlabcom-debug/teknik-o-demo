do $$ begin
 if exists(select 1 from t100_private.t154_cancel_report_evidence) then
  raise exception 'T154 report evidence exists; rollback would discard financial proof';
 end if;
end $$;
drop function public.t154_close_reported_cancel(uuid,jsonb);
drop table t100_private.t154_cancel_report_evidence;
alter table public.finance_iyzico_operations drop constraint finance_iyzico_operations_state_check;
alter table public.finance_iyzico_operations add constraint finance_iyzico_operations_state_check
 check ((state='in_flight' and claim_token is not null and error_code is null)
     or (state='unknown' and claim_token is null)
     or (state in ('succeeded','declined') and claim_token is null and signature_verified));
