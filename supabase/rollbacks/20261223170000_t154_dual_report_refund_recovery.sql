do $$ begin
 if exists(select 1 from t100_private.g13_refund_dual_evidence)
 then raise exception 'T154 booked refund evidence cannot be rolled back'; end if;
end $$;
drop function public.t154_close_reported_refund(uuid,jsonb);
drop function public.t154_claim_dual_refund_probe();
drop table t100_private.g13_refund_probe;
drop table t100_private.g13_refund_dual_evidence;
alter table public.finance_iyzico_operations drop constraint finance_iyzico_operations_state_check;
alter table public.finance_iyzico_operations add constraint finance_iyzico_operations_state_check
 check ((state='in_flight' and claim_token is not null and error_code is null)
     or (state='unknown' and claim_token is null)
     or (state in ('succeeded','declined') and claim_token is null and signature_verified)
     or (state='report_verified' and operation='cancel' and claim_token is null and not signature_verified));
