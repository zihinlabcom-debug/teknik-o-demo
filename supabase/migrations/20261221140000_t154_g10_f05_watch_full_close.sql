-- T154 G10 F05: a full refund that G10 closed and booked raises the G8 'full_refund_closed' payout block on purpose.
-- That block is the closing state, not a stuck operation, so it no longer escalates in the TEST watch. Every other
-- reconciliation issue, including a full_refund_closed block without a booked G10 full refund, is watched as before.
do $patch$
declare body text; before_text text; after_text text;
begin
 select pg_get_functiondef(oid) into strict body from pg_proc where pronamespace='public'::regnamespace and proname='t154_test_watch';
 before_text:=$old$ select 'issue/'||id,intent_id,code,created_at,code from public.finance_reconciliation_issues where status='open'$old$;
 after_text:=$new$ select 'issue/'||id,intent_id,code,created_at,code from public.finance_reconciliation_issues ri where status='open'
 and not (ri.code='full_refund_closed' and exists(select from public.t154_refund_decisions fd
  join t100_private.g10_refund_progress fg on fg.decision_id=fd.id
  where fd.intent_id=ri.intent_id and fd.g7_full and fg.stage='booked'))$new$;
 if array_length(string_to_array(body,before_text),1) is distinct from 2 then raise exception 'Unexpected t154_test_watch definition'; end if;
 execute replace(body,before_text,after_text);
end $patch$;
