-- T154 F1.1. Only the current T100 single-payment distribution claim may capture.
create function public.g3_capture_amount(p_intent uuid,p_job uuid,p_operation text,p_reservation uuid)
returns text language sql stable security definer set search_path='' as $$
 select f.amount::text
 from public.t100_finalizations f
 join public.finance_payment_intents i on i.id=f.intent_id and i.service_request_id=f.service_request_id
 where f.intent_id=p_intent and f.job_id=p_job and f.provider_operation_id=p_operation
   and f.state='running' and f.action='distribute' and not f.multi_payment
   and f.reservation=p_reservation and f.reserved_at>statement_timestamp()-interval '10 minutes'
   and i.provider='iyzico' and i.environment='sandbox' and i.currency='TRY'
   and i.status='authorized' and i.captured_amount=0
   and f.amount>0 and f.amount<=i.authorized_amount and f.amount<=i.amount
   and not exists (
     select 1 from public.t154_final_price_reports p
     join public.t100_completion_reports r on r.job_id=p.job_id and r.report_version=p.report_version
     where p.job_id=f.job_id and r.voided_at is null and p.final_amount<>f.amount
   )
$$;
revoke all on function public.g3_capture_amount(uuid,uuid,text,uuid) from public,anon,authenticated;
grant execute on function public.g3_capture_amount(uuid,uuid,text,uuid) to service_role;
