do $$begin if exists(select from t100_private.g8_scope) then raise exception 'Preserve enrollment evidence'; end if;end $$;
do $patch$
declare body text; before_text text; after_text text;
begin
 select pg_get_functiondef(oid) into strict body from pg_proc where pronamespace='public'::regnamespace and proname='t154_payout_approve_gate';
 before_text:=$old$  select * into a from public.finance_payout_assignments where id=p_assignment_id;
  a:=t100_private.g8_effective(a);$old$;
 after_text:=$new$  select * into a from public.finance_payout_assignments where id=p_assignment_id;$new$;
 if array_length(string_to_array(body,before_text),1) is distinct from 2 then raise exception 'Unexpected t154_payout_approve_gate definition'; end if;
 body:=replace(body,before_text,after_text);
 before_text:=$old$if a.technician_minor+a.platform_minor<a.paid_minor then
    if exists(select from public.finance_marketplace_operations where assignment_id=a.id and operation='item_approve')
      or exists(select from public.finance_marketplace_ledger_entries where assignment_id=a.id and entry_group='approval')
    then return 'marketplace_refund_review'; end if;
  elsif i.status in ('partially_refunded','refunded')$old$;
 after_text:=$new$if i.status in ('partially_refunded','refunded')$new$;
 if array_length(string_to_array(body,before_text),1) is distinct from 2 then raise exception 'Unexpected t154_payout_approve_gate definition'; end if;
 body:=replace(body,before_text,after_text);
 before_text:=$old$if (i.status<>'captured' and not (a.technician_minor+a.platform_minor<a.paid_minor))$old$;
 after_text:=$new$if i.status<>'captured'$new$;
 if array_length(string_to_array(body,before_text),1) is distinct from 2 then raise exception 'Unexpected t154_payout_approve_gate definition'; end if;
 body:=replace(body,before_text,after_text);
 before_text:=$old$if a.technician_minor+a.platform_minor<a.paid_minor and exists(select from public.t154_marketplace_adjustments where assignment_id=a.id and created_at>=ev.created_at)
  then return 'evidence_stale'; end if;
  if last_update is not null$old$;
 after_text:=$new$if last_update is not null$new$;
 if array_length(string_to_array(body,before_text),1) is distinct from 2 then raise exception 'Unexpected t154_payout_approve_gate definition'; end if;
 body:=replace(body,before_text,after_text);
 execute body;
 select pg_get_functiondef(oid) into strict body from pg_proc where pronamespace='public'::regnamespace and proname='t154_payout_claim_mutation';
 before_text:=$old$  select * into a from public.finance_payout_assignments where id=p_assignment_id for update;
  a:=t100_private.g8_effective(a);$old$;
 after_text:=$new$  select * into a from public.finance_payout_assignments where id=p_assignment_id for update;$new$;
 if array_length(string_to_array(body,before_text),1) is distinct from 2 then raise exception 'Unexpected t154_payout_claim_mutation definition'; end if;
 body:=replace(body,before_text,after_text);
 execute body;
 select pg_get_functiondef(oid) into strict body from pg_proc where pronamespace='public'::regnamespace and proname='t154_payout_finalize_retrieve';
 before_text:=$old$  select * into a from public.finance_payout_assignments where id=op.assignment_id for update;
  a:=t100_private.g8_effective(a);$old$;
 after_text:=$new$  select * into a from public.finance_payout_assignments where id=op.assignment_id for update;$new$;
 if array_length(string_to_array(body,before_text),1) is distinct from 2 then raise exception 'Unexpected t154_payout_finalize_retrieve definition'; end if;
 body:=replace(body,before_text,after_text);
 before_text:=$old$if attempts>=2 or a.technician_minor+a.platform_minor<a.paid_minor then$old$;
 after_text:=$new$if attempts>=2 then$new$;
 if array_length(string_to_array(body,before_text),1) is distinct from 2 then raise exception 'Unexpected t154_payout_finalize_retrieve definition'; end if;
 body:=replace(body,before_text,after_text);
 execute body;
 select pg_get_functiondef(oid) into strict body from pg_proc where pronamespace='public'::regnamespace and proname='t154_payout_claim_next';
 before_text:=$old$    where id=a.id returning * into a;
  a:=t100_private.g8_effective(a);$old$;
 after_text:=$new$    where id=a.id returning * into a;$new$;
 if array_length(string_to_array(body,before_text),1) is distinct from 2 then raise exception 'Unexpected t154_payout_claim_next definition'; end if;
 body:=replace(body,before_text,after_text);
 execute body;
 select pg_get_functiondef(oid) into strict body from pg_proc where pronamespace='public'::regnamespace and proname='t154_payout_post_ledger';
 before_text:=$old$  select * into a from public.finance_payout_assignments where id=p_assignment_id;
  a:=t100_private.g8_effective(a);$old$;
 after_text:=$new$  select * into a from public.finance_payout_assignments where id=p_assignment_id;$new$;
 if array_length(string_to_array(body,before_text),1) is distinct from 2 then raise exception 'Unexpected t154_payout_post_ledger definition'; end if;
 body:=replace(body,before_text,after_text);
 before_text:=$old$    a.technician_minor+a.platform_minor,'TRY',ev.operation_id);$old$;
 after_text:=$new$    a.paid_minor,'TRY',ev.operation_id);$new$;
 if array_length(string_to_array(body,before_text),1) is distinct from 2 then raise exception 'Unexpected t154_payout_post_ledger definition'; end if;
 body:=replace(body,before_text,after_text);
 execute body;
end $patch$;
drop function t100_private.g8_effective(public.finance_payout_assignments);
drop table t100_private.g8_scope;
