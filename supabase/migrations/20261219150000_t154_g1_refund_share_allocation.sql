-- T154 G1 / D05 + D08 — single authoritative refund share allocation (locked decisions).
-- D05 partial refund: the whole refund comes out of the technician share; the HizmetPey commission is kept.
--     If the cumulative refund would exceed the technician share, no negative balance or debt is created and nothing is
--     allocated automatically: the result is 'admin_decision_required'.
-- D08 full refund: both shares go to zero; earlier partial refunds are counted; never more than captured.
-- Pure function (no table access, no provider call). Already-approved payouts are never reversed by it.
create function public.t154_refund_share_allocation(p_service_minor bigint,p_additional_minor bigint,
  p_prior_refunded_minor bigint,p_refund_minor bigint)
returns jsonb language plpgsql immutable set search_path='' as $$
declare split jsonb; tech_service bigint; platform_service bigint; tech_total bigint; captured bigint; after bigint;
begin
  if p_service_minor is null or p_service_minor<0 or p_additional_minor is null or p_additional_minor<0
     or p_prior_refunded_minor is null or p_prior_refunded_minor<0 or p_refund_minor is null or p_refund_minor<=0
     or p_service_minor+p_additional_minor<=0
  then raise exception 'T154 refund allocation input invalid'; end if;
  captured:=p_service_minor+p_additional_minor; after:=p_prior_refunded_minor+p_refund_minor;
  if after>captured then raise exception 'T154 refund exceeds captured amount'; end if;
  split:=public.finance_marketplace_split_for(p_service_minor,1,'service');
  tech_service:=(split->>'technicianMinor')::bigint; platform_service:=(split->>'platformMinor')::bigint;
  tech_total:=tech_service+p_additional_minor;
  if after=captured then
    return jsonb_build_object('decision','full_refund','technicianMinor',0,'platformMinor',0,'refundedTotalMinor',after,
      'customerRefundMinor',p_refund_minor,'technicianBeforeMinor',tech_total,'platformBeforeMinor',platform_service);
  end if;
  if after>tech_total then
    return jsonb_build_object('decision','admin_decision_required','reason','refund_exceeds_technician_share',
      'technicianMinor',null,'platformMinor',null,'refundedTotalMinor',after,'customerRefundMinor',p_refund_minor,
      'technicianBeforeMinor',tech_total,'platformBeforeMinor',platform_service);
  end if;
  return jsonb_build_object('decision','deduct_technician','technicianMinor',tech_total-after,'platformMinor',platform_service,
    'refundedTotalMinor',after,'customerRefundMinor',p_refund_minor,'technicianBeforeMinor',tech_total,'platformBeforeMinor',platform_service);
end $$;
revoke all on function public.t154_refund_share_allocation(bigint,bigint,bigint,bigint) from public,anon,authenticated;
grant execute on function public.t154_refund_share_allocation(bigint,bigint,bigint,bigint) to service_role;
