do $$
declare definition text;
begin
 select pg_get_functiondef('public.t154_close_reported_cancel(uuid,jsonb)'::regprocedure) into definition;
 if definition is null or position('v_date,v_pages,''provider_report_dual_unsigned''' in definition)=0
 then raise exception 'T154 cancel pages rollback source mismatch'; end if;
 execute replace(definition,'v_date,v_pages,''provider_report_dual_unsigned''',
  'v_date,''provider_report_dual_unsigned''');
end $$;
