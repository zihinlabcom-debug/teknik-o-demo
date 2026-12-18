do $patch$
declare body text; previous text;
begin
 select pg_get_functiondef('public.settle_finance_on_request_terminal()'::regprocedure) into strict body;
 previous:=body;
 body:=replace(body,
  $old$if not (new.status='cancelled' and exists(
      select 1 from public.t100_finalizations f where f.service_request_id=new.id
       and f.source='technician_unavailable' and f.action='cancel' and f.amount=0
       and f.state in ('pending','unknown','verified')
    )) then
      v_settled:=public.finance_settle_terminal_request(new.id);
    end if;$old$,
  $new$v_settled:=public.finance_settle_terminal_request(new.id);$new$);
 if body=previous then raise exception 'T154 terminal bridge rollback failed'; end if;
 execute body;
end $patch$;
