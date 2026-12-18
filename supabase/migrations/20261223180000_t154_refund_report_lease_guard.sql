-- TEST regression: finance_iyzico_operations.lease_expires_at is NOT NULL.
-- Terminal report evidence clears the claim token, preserving the historical lease.
do $$
declare definition text;
begin
 select pg_get_functiondef('public.t154_close_reported_refund(uuid,jsonb)'::regprocedure) into definition;
 if definition is null or position('claim_token=null,lease_expires_at=null,' in definition)=0
 then raise exception 'T154 refund lease source mismatch'; end if;
 execute replace(definition,'claim_token=null,lease_expires_at=null,','claim_token=null,');
end $$;
