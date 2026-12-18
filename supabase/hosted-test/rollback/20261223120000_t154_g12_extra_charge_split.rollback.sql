-- Fails (and changes nothing) if a G8 extra item was already registered at its target share.
alter table public.finance_payment_items drop constraint finance_payment_items_initial_price_check;
alter table public.finance_payment_items add constraint finance_payment_items_initial_price_check check(
 (purpose='service' and initial_submerchant_price_minor=0)
 or (purpose='additional' and initial_submerchant_price_minor=item_price_minor));
do $patch$
declare body text; before_text text; after_text text;
begin
 select pg_get_functiondef(oid) into strict body from pg_proc where pronamespace='public'::regnamespace and proname='t154_payout_register_item';
 before_text:=$old$(purpose_v='additional' and ev.observed_submerchant_price_minor<>ev.observed_price_minor
       and ev.observed_submerchant_price_minor is distinct from (select e.target from t100_private.g8_extra e
       where e.cost_id=i.additional_cost_id and e.sale=ev.observed_price_minor))$old$;
 after_text:=$new$(purpose_v='additional' and ev.observed_submerchant_price_minor<>ev.observed_price_minor)$new$;
 if array_length(string_to_array(body,before_text),1) is distinct from 2 then raise exception 'Unexpected t154_payout_register_item definition'; end if;
 execute replace(body,before_text,after_text);
end $patch$;
drop function public.t154_extra_charge_split(uuid);
