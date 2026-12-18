do $$
declare definition text;
begin
 select pg_get_functiondef('public.t154_close_reported_refund(uuid,jsonb)'::regprocedure) into definition;
 if definition is null or position('claim_token=null,' in definition)=0
 then raise exception 'T154 refund lease rollback source mismatch'; end if;
 execute replace(definition,'claim_token=null,','claim_token=null,lease_expires_at=null,');
end $$;
