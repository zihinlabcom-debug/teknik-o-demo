do $$ begin
 if exists(select from public.t154_refund_decisions) or exists(select from public.t154_marketplace_adjustments)
 then raise exception 'T154 cannot remove populated financial journal'; end if;
end $$;
drop trigger pending_refund on public.finance_marketplace_operations;
drop function t100_private.t154_import_day(date,jsonb,jsonb);
drop trigger guard_refund_claim on public.finance_iyzico_operations;
drop function t100_private.t154_guard_refund_claim();
drop function if exists t100_private.t154_claim_reviewed(uuid,uuid),t100_private.t154_apply_reviewed(uuid,uuid,text,jsonb);
drop function if exists t100_private.t154_refund_instruction(uuid,uuid),t100_private.t154_refund_key(uuid,uuid);
drop function t100_private.t154_pending_guard(), public.t154_decide_refund(uuid,uuid,uuid,bigint,text),
 t100_private.t154_cancel_cost(uuid,bigint,text),t100_private.t154_book_refund(uuid,text,text,bigint,text,bigint);
drop view public.t154_adjustment_lines;
drop table public.t154_refund_claims, public.t154_marketplace_adjustments, public.t154_refund_decisions;
drop function t100_private.t154_immutable();
