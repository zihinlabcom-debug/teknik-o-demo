-- Rollback of 20261221140000: restore the previous issue selection in public.t154_test_watch.
do $patch$
declare body text; before_text text; after_text text;
begin
 select pg_get_functiondef(oid) into strict body from pg_proc where pronamespace='public'::regnamespace and proname='t154_test_watch';
 before_text:=$old$ select 'issue/'||id,intent_id,code,created_at,code from public.finance_reconciliation_issues ri where status='open'
 and not (ri.code='full_refund_closed' and exists(select from public.t154_refund_decisions fd
  join t100_private.g10_refund_progress fg on fg.decision_id=fd.id
  where fd.intent_id=ri.intent_id and fd.g7_full and fg.stage='booked'))$old$;
 after_text:=$new$ select 'issue/'||id,intent_id,code,created_at,code from public.finance_reconciliation_issues where status='open'$new$;
 if array_length(string_to_array(body,before_text),1) is distinct from 2 then raise exception 'Unexpected t154_test_watch definition'; end if;
 execute replace(body,before_text,after_text);
end $patch$;
