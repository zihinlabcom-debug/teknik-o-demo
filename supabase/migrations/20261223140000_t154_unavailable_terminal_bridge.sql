-- The operational cancellation precedes provider verification only for the
-- zero-fee T154 unavailable finalization. Other terminal paths keep their
-- existing finance settlement trigger.
do $patch$
declare body text; previous text;
begin
 select pg_get_functiondef('public.settle_finance_on_request_terminal()'::regprocedure) into strict body;
 previous:=body;
 body:=replace(body,
  $old$v_settled:=public.finance_settle_terminal_request(new.id);$old$,
  $new$if not (new.status='cancelled' and exists(
      select 1 from public.t100_finalizations f where f.service_request_id=new.id
       and f.source='technician_unavailable' and f.action='cancel' and f.amount=0
       and f.state in ('pending','unknown','verified')
    )) then
      v_settled:=public.finance_settle_terminal_request(new.id);
    end if;$new$);
 if body=previous then raise exception 'T154 terminal bridge patch failed'; end if;
 execute body;
end $patch$;
