-- Rollback of 20261221170000: remove the service_role EXECUTE grants again.
revoke execute on function t100_private.g10_partial_used(uuid,timestamptz,uuid) from service_role;
revoke execute on function t100_private.t154_refund_key(uuid,uuid) from service_role;
