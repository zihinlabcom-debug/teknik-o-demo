-- Only DB-owner enrolled synthetic intents. No public enrollment API.
create table t100_private.g8_scope (
 intent_id uuid primary key references public.finance_payment_intents,
 deduction_checked boolean not null default false,
 evidence_reference text not null check(length(btrim(evidence_reference)) between 8 and 128)
);
alter table t100_private.g8_scope enable row level security;
revoke all on t100_private.g8_scope from public,anon,authenticated,service_role;

-- Return the original snapshot on any inconsistency. The gate below still
-- rejects every refunded intent unless the snapshot was strictly reduced.
create function t100_private.g8_effective(a public.finance_payout_assignments)
returns public.finance_payout_assignments language plpgsql stable set search_path='' as $$
declare i public.finance_payment_intents; n bigint;
begin
 select x.* into i from public.finance_payment_items t
 join public.finance_payment_intents x on x.id=t.intent_id
 join t100_private.g8_scope g on g.intent_id=x.id and g.deduction_checked
 where t.id=a.item_id and x.environment='sandbox' and x.status='partially_refunded'
 and x.captured_amount*100=a.paid_minor and x.refunded_amount*100 between 1 and a.technician_minor-1;
 if not found then return a; end if;
 select sum(j.total_minor) into n from public.t154_marketplace_adjustments j
 join public.t154_refund_decisions d on d.id=j.decision_id and d.intent_id=i.id
 and d.assignment_id=a.id and d.g7_full=false and d.amount_minor=j.total_minor
 join public.finance_iyzico_operations o on o.intent_id=i.id and o.operation='refund'
 and o.operation_id=j.evidence and o.operation_id=t100_private.t154_refund_key(i.id,d.id)
 and o.signature_verified and o.state='succeeded' and o.amount*100=d.amount_minor
 where j.intent_id=i.id and j.assignment_id=a.id and j.transfer_state='not_approved'
 and j.kind='refund' and j.original_entry is null and j.platform_minor=0;
 if n is distinct from i.refunded_amount*100
 or n is distinct from (select sum(amount_minor) from public.t154_refund_decisions where intent_id=i.id)
 or n is distinct from (select sum(total_minor) from public.t154_marketplace_adjustments where intent_id=i.id and kind='refund')
 or exists(select from public.finance_iyzico_operations o where o.intent_id=i.id and o.operation='refund'
 and (o.state<>'succeeded' or not exists(select from public.t154_marketplace_adjustments j where j.intent_id=i.id and j.evidence=o.operation_id)))
 then return a; end if;
 a.technician_minor:=a.technician_minor-n;
 a.submerchant_price_minor:=a.technician_minor;
 return a;
end $$;
revoke all on function t100_private.g8_effective(public.finance_payout_assignments) from public,anon,authenticated,service_role;
do $patch$
declare body text; before_text text; after_text text;
begin
 select pg_get_functiondef(oid) into strict body from pg_proc where pronamespace='public'::regnamespace and proname='t154_payout_approve_gate';
 before_text:=$old$  select * into a from public.finance_payout_assignments where id=p_assignment_id;$old$;
 after_text:=$new$  select * into a from public.finance_payout_assignments where id=p_assignment_id;
  a:=t100_private.g8_effective(a);$new$;
 if array_length(string_to_array(body,before_text),1) is distinct from 2 then raise exception 'Unexpected t154_payout_approve_gate definition'; end if;
 body:=replace(body,before_text,after_text);
 before_text:=$old$if i.status in ('partially_refunded','refunded')$old$;
 after_text:=$new$if a.technician_minor+a.platform_minor<a.paid_minor then
    if exists(select from public.finance_marketplace_operations where assignment_id=a.id and operation='item_approve')
      or exists(select from public.finance_marketplace_ledger_entries where assignment_id=a.id and entry_group='approval')
    then return 'marketplace_refund_review'; end if;
  elsif i.status in ('partially_refunded','refunded')$new$;
 if array_length(string_to_array(body,before_text),1) is distinct from 2 then raise exception 'Unexpected t154_payout_approve_gate definition'; end if;
 body:=replace(body,before_text,after_text);
 before_text:=$old$if i.status<>'captured'$old$;
 after_text:=$new$if (i.status<>'captured' and not (a.technician_minor+a.platform_minor<a.paid_minor))$new$;
 if array_length(string_to_array(body,before_text),1) is distinct from 2 then raise exception 'Unexpected t154_payout_approve_gate definition'; end if;
 body:=replace(body,before_text,after_text);
 before_text:=$old$if last_update is not null$old$;
 after_text:=$new$if a.technician_minor+a.platform_minor<a.paid_minor and exists(select from public.t154_marketplace_adjustments where assignment_id=a.id and created_at>=ev.created_at)
  then return 'evidence_stale'; end if;
  if last_update is not null$new$;
 if array_length(string_to_array(body,before_text),1) is distinct from 2 then raise exception 'Unexpected t154_payout_approve_gate definition'; end if;
 body:=replace(body,before_text,after_text);
 execute body;
 select pg_get_functiondef(oid) into strict body from pg_proc where pronamespace='public'::regnamespace and proname='t154_payout_claim_mutation';
 before_text:=$old$  select * into a from public.finance_payout_assignments where id=p_assignment_id for update;$old$;
 after_text:=$new$  select * into a from public.finance_payout_assignments where id=p_assignment_id for update;
  a:=t100_private.g8_effective(a);$new$;
 if array_length(string_to_array(body,before_text),1) is distinct from 2 then raise exception 'Unexpected t154_payout_claim_mutation definition'; end if;
 body:=replace(body,before_text,after_text);
 execute body;
 select pg_get_functiondef(oid) into strict body from pg_proc where pronamespace='public'::regnamespace and proname='t154_payout_finalize_retrieve';
 before_text:=$old$  select * into a from public.finance_payout_assignments where id=op.assignment_id for update;$old$;
 after_text:=$new$  select * into a from public.finance_payout_assignments where id=op.assignment_id for update;
  a:=t100_private.g8_effective(a);$new$;
 if array_length(string_to_array(body,before_text),1) is distinct from 2 then raise exception 'Unexpected t154_payout_finalize_retrieve definition'; end if;
 body:=replace(body,before_text,after_text);
 before_text:=$old$if attempts>=2 then$old$;
 after_text:=$new$if attempts>=2 or a.technician_minor+a.platform_minor<a.paid_minor then$new$;
 if array_length(string_to_array(body,before_text),1) is distinct from 2 then raise exception 'Unexpected t154_payout_finalize_retrieve definition'; end if;
 body:=replace(body,before_text,after_text);
 execute body;
 select pg_get_functiondef(oid) into strict body from pg_proc where pronamespace='public'::regnamespace and proname='t154_payout_claim_next';
 before_text:=$old$    where id=a.id returning * into a;$old$;
 after_text:=$new$    where id=a.id returning * into a;
  a:=t100_private.g8_effective(a);$new$;
 if array_length(string_to_array(body,before_text),1) is distinct from 2 then raise exception 'Unexpected t154_payout_claim_next definition'; end if;
 body:=replace(body,before_text,after_text);
 execute body;
 select pg_get_functiondef(oid) into strict body from pg_proc where pronamespace='public'::regnamespace and proname='t154_payout_post_ledger';
 before_text:=$old$  select * into a from public.finance_payout_assignments where id=p_assignment_id;$old$;
 after_text:=$new$  select * into a from public.finance_payout_assignments where id=p_assignment_id;
  a:=t100_private.g8_effective(a);$new$;
 if array_length(string_to_array(body,before_text),1) is distinct from 2 then raise exception 'Unexpected t154_payout_post_ledger definition'; end if;
 body:=replace(body,before_text,after_text);
 before_text:=$old$    a.paid_minor,'TRY',ev.operation_id);$old$;
 after_text:=$new$    a.technician_minor+a.platform_minor,'TRY',ev.operation_id);$new$;
 if array_length(string_to_array(body,before_text),1) is distinct from 2 then raise exception 'Unexpected t154_payout_post_ledger definition'; end if;
 body:=replace(body,before_text,after_text);
 execute body;
end $patch$;
