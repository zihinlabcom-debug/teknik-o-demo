-- T154 G10 F03: the admin screen reads public.t154_refund_recovery as service_role. PostgreSQL checks EXECUTE on
-- functions used inside a view against the querying role (not the view owner), so the view failed with
-- "permission denied for function t154_refund_key" for service_role since it was created (found in Sandbox TEST 6).
-- Both helpers are read-only (an operation key string and a boolean); anon and authenticated stay without access.
grant execute on function t100_private.t154_refund_key(uuid,uuid) to service_role;
grant execute on function t100_private.g10_partial_used(uuid,timestamptz,uuid) to service_role;
