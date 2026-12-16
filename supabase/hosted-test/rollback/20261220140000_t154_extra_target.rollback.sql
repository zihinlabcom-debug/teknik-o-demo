do $$begin if exists(select from t100_private.g8_extra) then raise exception 'Preserve quote history'; end if; end $$;
do $patch$
declare body text; before_text text; after_text text;
begin
 select pg_get_functiondef(oid) into strict body from pg_proc where pronamespace='public'::regnamespace and proname='t154_guard_payout_assignment';
 before_text:=$old$t100_private.g8_split(new.paid_minor,new.policy_version,it)$old$;
 after_text:=$new$public.finance_marketplace_split_for(new.paid_minor,new.policy_version,it.purpose)$new$;
 if array_length(string_to_array(body,before_text),1) is distinct from 2 then raise exception 'Unexpected t154_guard_payout_assignment definition'; end if;
 body:=replace(body,before_text,after_text);
 execute body;
 select pg_get_functiondef(oid) into strict body from pg_proc where pronamespace='public'::regnamespace and proname='t154_payout_plan_assignment';
 before_text:=$old$t100_private.g8_split(it.paid_price_minor,pv,it)$old$;
 after_text:=$new$public.finance_marketplace_split_for(it.paid_price_minor,pv,it.purpose)$new$;
 if array_length(string_to_array(body,before_text),1) is distinct from 2 then raise exception 'Unexpected t154_payout_plan_assignment definition'; end if;
 body:=replace(body,before_text,after_text);
 execute body;
 select pg_get_functiondef(oid) into strict body from pg_proc where pronamespace='public'::regnamespace and proname='t154_payout_claim_mutation';
 before_text:=$old$
  if p_operation='item_update' then
    if exists(select from public.finance_marketplace_operations o where o.item_id=a.item_id
      and o.operation='item_update' and o.error_code='5224'
      and o.target_key_sha256=p_target_key_sha256 and o.submerchant_price_minor=p_submerchant_price_minor)
    then
      perform public.t154_payout_block(a.id,'marketplace_item_update_exhausted');
      return jsonb_build_object('kind','refused','code','marketplace_item_update_exhausted','blocked',true);
    end if;$old$;
 after_text:=$new$
  if p_operation='item_update' then$new$;
 if array_length(string_to_array(body,before_text),1) is distinct from 2 then raise exception 'Unexpected t154_payout_claim_mutation definition'; end if;
 body:=replace(body,before_text,after_text);
 execute body;
end $patch$;
drop function public.t154_test_extra;
drop function t100_private.g8_split;
drop table t100_private.g8_extra;
