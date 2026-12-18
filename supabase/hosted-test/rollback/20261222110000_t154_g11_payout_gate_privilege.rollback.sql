-- Rollback of 20261222110000: restore the G10 grant.
grant execute on function public.t154_payout_approve_gate(uuid,text,bigint,bigint,integer) to service_role;
