-- Rollback of 20261223220000_t154_customer_cancel_report_recovery: the four cancel-report functions accept only
-- 'technician_unavailable' again and the close no longer resolves the daily finding. Cancels already closed stay closed
-- (they are verified provider facts); nothing is re-opened.
do $$
declare fn text; body text;
begin
 foreach fn in array array['public.t154_claim_unknown_cancels(integer)','public.t154_record_cancel_observation(uuid,text,text,text,boolean,text)',
  'public.t154_cancel_report_scope(uuid)','public.t154_close_reported_cancel(uuid,jsonb)'] loop
  select pg_get_functiondef(fn::regprocedure) into strict body;
  if position('customer_cancel' in body)=0 then raise exception 'T154 rollback source mismatch in %',fn; end if;
  body:=replace(body,'f.source in (''technician_unavailable'',''customer_cancel'')','f.source=''technician_unavailable''');
  body:=replace(body,'f.source not in (''technician_unavailable'',''customer_cancel'')','f.source<>''technician_unavailable''');
  if fn='public.t154_close_reported_cancel(uuid,jsonb)' then
   body:=replace(body,'
 update public.finance_reconciliation_issues set status=''resolved'',resolved_at=clock_timestamp(),
  detail=detail||jsonb_build_object(''resolvedBy'',''t154_cancel_report'',''refundId'',v_refund)
 where intent_id=i.id and code=''g13_provider_without_matching_local'' and status=''open''
  and detail->>''type''=''CANCEL'' and detail->>''transactionId''=v_refund and detail->>''paymentId''=v_payment
  and detail->>''amountMinor''=v_amount::text and detail->>''currency''=''TRY'';','');
  end if;
  if position('customer_cancel' in body)>0 or position('g13_provider_without_matching_local' in body)>0 then raise exception 'T154 rollback incomplete in %',fn; end if;
  execute body;
 end loop;
end $$;
