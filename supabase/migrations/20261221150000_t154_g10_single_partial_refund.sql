-- T154 G10 (founder decision 18.12.2026): one order allows a direct full refund, or exactly one successful partial
-- refund followed only by a refund of the whole remaining amount. A second partial refund and any refund after a full
-- refund are refused. The rule is enforced at order level (every payment of the service request) in the decision
-- function, and again in front of the reservation, share update and provider dispatch steps.
-- A partial refund consumes the right unless G10 proved a signed provider decline with the share restored. A pending
-- or ambiguous refund keeps consuming it, so no new refund opens until it is resolved.
create function t100_private.g10_partial_used(p_request uuid,p_before timestamptz,p_exclude uuid) returns boolean
language sql stable security definer set search_path='' as $$
 select exists(select from public.t154_refund_decisions rd join public.finance_payment_intents x on x.id=rd.intent_id
  where x.service_request_id=p_request and rd.amount_minor>0
   and not coalesce(rd.g7_full,rd.allocation->>'decision'='full_refund',false)
   and rd.id is distinct from p_exclude and (p_before is null or rd.created_at<p_before)
   and not exists(select from t100_private.g10_refund_progress g where g.decision_id=rd.id and g.stage='declined' and g.share_restored))
$$;
revoke all on function t100_private.g10_partial_used(uuid,timestamptz,uuid) from public,anon,authenticated,service_role;
-- Owned like the decision function, which calls it as a security definer.
do $own$ begin execute format('alter function t100_private.g10_partial_used(uuid,timestamptz,uuid) owner to %I',(select proowner::regrole::text from pg_proc where oid='public.t154_decide_reviewed(uuid,uuid,uuid,bigint,text,bigint,boolean)'::regprocedure)); end $own$;

do $patch$
declare body text; before_text text; after_text text;
begin
 select pg_get_functiondef('public.t154_decide_reviewed(uuid,uuid,uuid,bigint,text,bigint,boolean)'::regprocedure) into strict body;
 -- Serialise every decision of one order: two concurrent requests cannot both pass the partial-refund check.
 before_text:=$old$ select * into strict i from public.finance_payment_intents where id=p_intent_id for update;$old$;
 after_text:=$new$ perform 1 from public.service_requests sr where sr.id=(select x.service_request_id from public.finance_payment_intents x where x.id=p_intent_id) for update;
 select * into strict i from public.finance_payment_intents where id=p_intent_id for update;$new$;
 if array_length(string_to_array(body,before_text),1) is distinct from 2 then raise exception 'Unexpected t154_decide_reviewed definition (lock)'; end if;
 body:=replace(body,before_text,after_text);
 -- Policy checks use only server-side booked refunds; client figures are never trusted for them.
 before_text:=$old$into prior from public.t154_marketplace_adjustments where intent_id=i.id and kind='refund';$old$;
 after_text:=$new$into prior from public.t154_marketplace_adjustments where intent_id=i.id and kind='refund';
 if p_minor>0 then
  if cap>0 and cap-prior<=0 then raise exception 'T154 payment fully refunded'; end if;
  if p_minor>cap-prior then raise exception 'T154 refund exceeds remaining'; end if;
  if not coalesce(p_full,false) and t100_private.g10_partial_used(i.service_request_id,null,null) then raise exception 'T154 second partial refund not allowed'; end if;
 end if;$new$;
 if array_length(string_to_array(body,before_text),1) is distinct from 2 then raise exception 'Unexpected t154_decide_reviewed definition (policy)'; end if;
 body:=replace(body,before_text,after_text);
 -- An unresolved refund anywhere in the order holds every payment of that order.
 before_text:=$old$r.intent_id=i.id and r.amount_minor>0$old$;
 after_text:=$new$r.intent_id in (select x.id from public.finance_payment_intents x where x.service_request_id=i.service_request_id) and r.amount_minor>0$new$;
 if array_length(string_to_array(body,before_text),1) is distinct from 2 then raise exception 'Unexpected t154_decide_reviewed definition (hold)'; end if;
 execute replace(body,before_text,after_text);

 select pg_get_functiondef('public.t154_review_step(text,uuid,uuid,jsonb)'::regprocedure) into strict body;
 -- A partial decision recorded after another partial of the same order is never picked up automatically.
 before_text:=$old$and not exists(select from public.t154_marketplace_adjustments j where j.decision_id=rd.id)$old$;
 after_text:=$new$and not exists(select from public.t154_marketplace_adjustments j where j.decision_id=rd.id)
    and (rd.g7_full or not t100_private.g10_partial_used((select x.service_request_id from public.finance_payment_intents x where x.id=rd.intent_id),rd.created_at,rd.id))$new$;
 if array_length(string_to_array(body,before_text),1) is distinct from 2 then raise exception 'Unexpected t154_review_step definition (next)'; end if;
 body:=replace(body,before_text,after_text);
 -- ...and cannot reserve, change the seller share or reach the provider refund call. Recording an outcome stays open.
 before_text:=$old$then raise exception 'G10 repair hold'; end if;$old$;
 after_text:=$new$then raise exception 'G10 repair hold'; end if;
 if not d.g7_full and (p_step in ('open','claim','resume') or (p_step='mark' and p_input->>'stage' in ('share_updating','share_confirmed','dispatching')))
  and t100_private.g10_partial_used((select x.service_request_id from public.finance_payment_intents x where x.id=d.intent_id),d.created_at,d.id)
 then raise exception 'G10 second partial refused'; end if;$new$;
 if array_length(string_to_array(body,before_text),1) is distinct from 2 then raise exception 'Unexpected t154_review_step definition (guard)'; end if;
 execute replace(body,before_text,after_text);
end $patch$;

-- Read-only balance for the admin screen, computed from booked refunds on the server.
create function public.t154_refund_balance(p_admin uuid,p_intent uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare i public.finance_payment_intents; cap bigint; prior bigint;
begin
 if not public.stage10_active_role(p_admin,'admin') then raise exception 'T154 forbidden'; end if;
 select * into strict i from public.finance_payment_intents where id=p_intent;
 cap:=round(coalesce(i.captured_amount,0)*100);
 select coalesce(sum(total_minor),0) into prior from public.t154_marketplace_adjustments where intent_id=i.id and kind='refund';
 return jsonb_build_object('intentId',i.id,'serviceRequestId',i.service_request_id,'status',i.status,
  'capturedMinor',cap,'priorMinor',prior,'remainingMinor',greatest(cap-prior,0),
  'providerRefundedMinor',round(coalesce(i.refunded_amount,0)*100),
  'partialUsed',t100_private.g10_partial_used(i.service_request_id,null,null),
  'pending',exists(select from public.t154_refund_decisions r join public.finance_payment_intents x on x.id=r.intent_id
   where x.service_request_id=i.service_request_id and r.amount_minor>0
    and not exists(select from public.t154_marketplace_adjustments j where j.decision_id=r.id)
    and not exists(select from t100_private.g10_refund_progress g where g.decision_id=r.id and g.stage='declined' and g.share_restored)),
  'fullyRefunded',cap>0 and prior>=cap);
end $$;
revoke all on function public.t154_refund_balance(uuid,uuid) from public,anon,authenticated;
grant execute on function public.t154_refund_balance(uuid,uuid) to service_role;
do $own$ begin execute format('alter function public.t154_refund_balance(uuid,uuid) owner to %I',(select proowner::regrole::text from pg_proc where oid='public.t154_decide_reviewed(uuid,uuid,uuid,bigint,text,bigint,boolean)'::regprocedure)); end $own$;
