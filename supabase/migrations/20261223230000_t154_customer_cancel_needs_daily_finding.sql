-- T154 (kalan işler §4) narrowing of 20261223220000: a customer's free cancel enters the dual-report recovery only when
-- the daily external reconciliation has itself recorded the provider CANCEL for that intent without a local match
-- (finance_reconciliation_issues code g13_provider_without_matching_local, type CANCEL). Without that finding an old
-- customer cancel stays exactly as it was: no probe, no report read, no close. System cancels are unchanged.
do $$
declare fn text; body text; cond text:='(f.source=''technician_unavailable'' or (f.source=''customer_cancel'' and exists(select from public.finance_reconciliation_issues r where r.intent_id=f.intent_id and r.code=''g13_provider_without_matching_local'' and r.detail->>''type''=''CANCEL'')))';
begin
 foreach fn in array array['public.t154_claim_unknown_cancels(integer)','public.t154_record_cancel_observation(uuid,text,text,text,boolean,text)',
  'public.t154_cancel_report_scope(uuid)','public.t154_close_reported_cancel(uuid,jsonb)'] loop
  select pg_get_functiondef(fn::regprocedure) into strict body;
  if (length(body)-length(replace(body,'f.source in (''technician_unavailable'',''customer_cancel'')','')))
     +(length(body)-length(replace(body,'f.source not in (''technician_unavailable'',''customer_cancel'')','')))=0
  then raise exception 'T154 customer cancel guard missing in %',fn; end if;
  body:=replace(body,'f.source not in (''technician_unavailable'',''customer_cancel'')','not '||cond);
  body:=replace(body,'f.source in (''technician_unavailable'',''customer_cancel'')',cond);
  execute body;
 end loop;
end $$;
