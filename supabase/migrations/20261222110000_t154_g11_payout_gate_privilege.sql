-- T154 G11: the payout approval gate is internal again, as A5 designed it.
-- G10 (20261221120000) re-created public.t154_payout_approve_gate as a wrapper (G9 repair hold) and granted EXECUTE
-- to service_role. A5 keeps the gate callable only inside t154_payout_claim_mutation (SECURITY DEFINER, owner postgres)
-- and its integration test (S7 privileges) asserts that service_role cannot call it. No application code calls it.
-- Found by the A5 integration suite in G11. The gate logic itself is unchanged.
revoke execute on function public.t154_payout_approve_gate(uuid,text,bigint,bigint,integer) from service_role;
