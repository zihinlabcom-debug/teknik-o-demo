-- T154 G12 F07: read-only 96/4 target of a G8 extra cost for the direct-charge basket.
-- Sandbox O9 (18.12.2026) showed the extra charge sent subMerchantPrice = 100 % of the sale (1562.50): iyzico then took
-- its fee from the technician (payout 1507.71875) and the 1500.00 target needed a later item_update (5224 on 15.12).
-- The basket now sends the target itself. This function only reads; it returns null for every other extra cost.
create function public.t154_extra_charge_split(p_cost uuid)
returns jsonb language sql stable security definer set search_path='' as $$
 select jsonb_build_object('target',e.target,'sale',e.sale)
 from t100_private.g8_extra e join public.service_additional_cost_requests x on x.id=e.cost_id
 where e.cost_id=p_cost and e.sale=x.requested_amount*100
$$;
revoke all on function public.t154_extra_charge_split(uuid) from public,anon,authenticated;
grant execute on function public.t154_extra_charge_split(uuid) to service_role;

-- A G8 extra item may start at its target share (charges after G12) or at 100 % (earlier charges, which keep the
-- existing item_update path). Any other initial share is still refused.
do $patch$
declare body text; before_text text; after_text text;
begin
 select pg_get_functiondef(oid) into strict body from pg_proc where pronamespace='public'::regnamespace and proname='t154_payout_register_item';
 before_text:=$old$(purpose_v='additional' and ev.observed_submerchant_price_minor<>ev.observed_price_minor)$old$;
 after_text:=$new$(purpose_v='additional' and ev.observed_submerchant_price_minor<>ev.observed_price_minor
       and ev.observed_submerchant_price_minor is distinct from (select e.target from t100_private.g8_extra e
       where e.cost_id=i.additional_cost_id and e.sale=ev.observed_price_minor))$new$;
 if array_length(string_to_array(body,before_text),1) is distinct from 2 then raise exception 'Unexpected t154_payout_register_item definition'; end if;
 execute replace(body,before_text,after_text);
end $patch$;

-- The table check allowed only 100 % for an additional item. t154_payout_register_item (its only writer) now decides
-- the exact initial share (100 % or the G8 target); the check keeps the share inside (0, item price].
alter table public.finance_payment_items drop constraint finance_payment_items_initial_price_check;
alter table public.finance_payment_items add constraint finance_payment_items_initial_price_check check(
 (purpose='service' and initial_submerchant_price_minor=0)
 or (purpose='additional' and initial_submerchant_price_minor>0 and initial_submerchant_price_minor<=item_price_minor));
