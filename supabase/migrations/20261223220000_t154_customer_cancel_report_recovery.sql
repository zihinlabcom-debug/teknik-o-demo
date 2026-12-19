-- T154 (kalan işler §4): the dual-report cancel recovery (20261223150000/160000) accepted only system cancels
-- (source 'technician_unavailable'). A customer's own free cancel ends in the same provider call: a full PRE_AUTH cancel
-- with amount 0, no capture, no job in progress. Its unsigned cancel answer left order 89c259ea open although iyzico
-- reports CANCEL 5829124 for payment 39443497.
--
-- Only the source filter widens, and only to 'customer_cancel'. Every other condition stays: action 'cancel',
-- finalization amount 0 (a fee-bearing customer cancel is a capture and never enters this path), intent authorized
-- only, captured and refunded 0, no assigned/in-progress/completed job, the cancel operation unsigned and 'unknown',
-- a signed authorization with the same payment, amount and currency, and the two reports matching payment,
-- conversation, refund id, request, amount and currency. Admin refunds and distributions stay excluded.
--
-- The close also resolves the daily external reconciliation finding for exactly this provider row (type CANCEL, the
-- same transaction id, payment id, amount and currency). A finding with any other value stays open.
do $$
declare fn text; body text; n integer;
begin
 foreach fn in array array['public.t154_claim_unknown_cancels(integer)','public.t154_record_cancel_observation(uuid,text,text,text,boolean,text)',
  'public.t154_cancel_report_scope(uuid)','public.t154_close_reported_cancel(uuid,jsonb)'] loop
  select pg_get_functiondef(fn::regprocedure) into strict body;
  n:=(length(body)-length(replace(body,'f.source=''technician_unavailable''','')))/length('f.source=''technician_unavailable''')
   +(length(body)-length(replace(body,'f.source<>''technician_unavailable''','')))/length('f.source<>''technician_unavailable''');
  if n<>1 or position('customer_cancel' in body)>0 then raise exception 'T154 cancel source guard mismatch in %',fn; end if;
  body:=replace(body,'f.source=''technician_unavailable''','f.source in (''technician_unavailable'',''customer_cancel'')');
  body:=replace(body,'f.source<>''technician_unavailable''','f.source not in (''technician_unavailable'',''customer_cancel'')');
  if fn='public.t154_close_reported_cancel(uuid,jsonb)' then
   if position(' where intent_id=i.id and code=''iyzico_cancel_unknown'' and status=''open'';' in body)=0
   then raise exception 'T154 cancel close anchor mismatch'; end if;
   body:=replace(body,' where intent_id=i.id and code=''iyzico_cancel_unknown'' and status=''open'';',
    ' where intent_id=i.id and code=''iyzico_cancel_unknown'' and status=''open'';
 update public.finance_reconciliation_issues set status=''resolved'',resolved_at=clock_timestamp(),
  detail=detail||jsonb_build_object(''resolvedBy'',''t154_cancel_report'',''refundId'',v_refund)
 where intent_id=i.id and code=''g13_provider_without_matching_local'' and status=''open''
  and detail->>''type''=''CANCEL'' and detail->>''transactionId''=v_refund and detail->>''paymentId''=v_payment
  and detail->>''amountMinor''=v_amount::text and detail->>''currency''=''TRY'';');
  end if;
  execute body;
 end loop;
end $$;
