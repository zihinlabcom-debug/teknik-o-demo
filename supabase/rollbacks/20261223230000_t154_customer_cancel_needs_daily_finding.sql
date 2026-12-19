-- Rollback of 20261223230000: back to the plain customer_cancel source filter of 20261223220000.
do $$
declare fn text; body text; cond text:='(f.source=''technician_unavailable'' or (f.source=''customer_cancel'' and exists(select from public.finance_reconciliation_issues r where r.intent_id=f.intent_id and r.code=''g13_provider_without_matching_local'' and r.detail->>''type''=''CANCEL'')))';
begin
 foreach fn in array array['public.t154_claim_unknown_cancels(integer)','public.t154_record_cancel_observation(uuid,text,text,text,boolean,text)',
  'public.t154_cancel_report_scope(uuid)','public.t154_close_reported_cancel(uuid,jsonb)'] loop
  select pg_get_functiondef(fn::regprocedure) into strict body;
  if position(cond in body)=0 then raise exception 'T154 rollback guard missing in %',fn; end if;
  body:=replace(body,'not '||cond,'f.source not in (''technician_unavailable'',''customer_cancel'')');
  body:=replace(body,cond,'f.source in (''technician_unavailable'',''customer_cancel'')');
  execute body;
 end loop;
end $$;
