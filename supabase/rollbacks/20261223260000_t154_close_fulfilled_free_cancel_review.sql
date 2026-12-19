-- Rollback of 20261223260000: removes the call from t154_test_watch and drops the close function.
-- Findings it already resolved stay resolved (history is kept; their detail names the evidence).
do $patch$
declare body text; call constant text:='
 perform t100_private.t154_close_fulfilled_free_cancel_reviews();';
begin
 select pg_get_functiondef('public.t154_test_watch()'::regprocedure) into strict body;
 if (length(body)-length(replace(body,call,'')))/length(call)<>1 then raise exception 'Unexpected t154_test_watch definition'; end if;
 execute replace(body,call,'');
end $patch$;
drop function t100_private.t154_close_fulfilled_free_cancel_reviews();
