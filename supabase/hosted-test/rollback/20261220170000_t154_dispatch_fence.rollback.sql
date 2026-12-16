do $patch$
declare body text; before_text text; after_text text;
begin
 select pg_get_functiondef(oid) into strict body from pg_proc where pronamespace='public'::regnamespace and proname='t154_test_watch';
 before_text:=$old$ perform t100_private.g8_daily(stamp);
 perform t100_private.g8_dispatch();$old$;
 after_text:=$new$ perform t100_private.g8_daily(stamp);$new$;
 if array_length(string_to_array(body,before_text),1) is distinct from 2 then raise exception 'Unexpected t154_test_watch definition'; end if;
 body:=replace(body,before_text,after_text);
 execute body;
 select pg_get_functiondef(oid) into strict body from pg_proc where pronamespace='public'::regnamespace and proname='accept_service_dispatch';
 before_text:=$old$  perform 1 from public.service_requests r join public.service_dispatches d on d.service_request_id=r.id
    where d.id=p_dispatch_id for update of r;
  select distribution_cycle_id$old$;
 after_text:=$new$  select distribution_cycle_id$new$;
 if array_length(string_to_array(body,before_text),1) is distinct from 2 then raise exception 'Unexpected accept_service_dispatch definition'; end if;
 body:=replace(body,before_text,after_text);
 execute body;
end $patch$;
drop trigger g8_block_cancelled_jobs on public.service_jobs;
drop trigger g8_block_cancelled_rounds on public.service_distribution_cycles;
drop trigger g8_block_cancelled_offers on public.service_dispatch_candidates;
drop function t100_private.g8_cancel_guard;
drop function t100_private.g8_dispatch;
drop function t100_private.g8_round;
