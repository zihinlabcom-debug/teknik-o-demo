do $$
declare definition text;
begin
 select pg_get_functiondef('public.t154_close_reported_cancel(uuid,jsonb)'::regprocedure) into definition;
 if definition is null or position('v_date>(clock_timestamp() at time zone ''Europe/Istanbul'')::date' in definition)=0
 then raise exception 'T154 cancel date rollback source mismatch'; end if;
 execute replace(definition,
  'v_date>(clock_timestamp() at time zone ''Europe/Istanbul'')::date','v_date>current_date');
end $$;
drop function public.t154_cancel_report_scope(uuid);
