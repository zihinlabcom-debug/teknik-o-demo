-- Rollback of 20261223240000: removes the reported refund-commission store. Refuses when rows exist (evidence is kept).
do $$ begin
 if exists(select from t100_private.g13_refund_commission) then raise exception 'T154 refund commission evidence exists'; end if;
end $$;
drop function public.t154_refund_commission_summary(uuid);
drop function public.t154_record_refund_commissions(uuid,jsonb);
drop function public.t154_refund_commission_due(integer);
drop table t100_private.g13_refund_commission_probe;
drop table t100_private.g13_refund_commission;
