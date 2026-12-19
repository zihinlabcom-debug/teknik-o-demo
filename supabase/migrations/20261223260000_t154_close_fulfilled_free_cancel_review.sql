-- T154: a 'g8_free_cancellation_review' finding is opened by g8_dispatch when every dispatch round is exhausted and
-- the automatic free cancel could not run. Its only purpose is that the order ends in a free cancel. Nothing ever
-- resolved it, so after the cancel was verified (order 89c259ea: customer cancel, report-verified, intent voided) it
-- stayed open in the F06 watch and as a critical item in the admin "TEST finans bildirimleri" list.
--
-- The close runs on the normal minute tick (t154_test_watch, right after g8_dispatch and before the watch is built).
-- It resolves the finding only when the purpose is proven, all at once:
--  * a cancel finalization of the same request and the same intent, amount 0, state 'verified';
--  * its cancel operation succeeded with a signed answer, or is 'report_verified';
--  * the intent is 'voided' with captured and refunded 0, and no other intent of the request is still live;
--  * no unknown/in-flight provider operation for the request, and no assigned/in-progress/completed job.
-- Anything else (no finalization, finalization not verified, uncertain cancel) leaves the finding open.
-- The row is updated, never deleted; the reason, time and evidence go into detail. No provider call, no money
-- movement, no ledger row and no notification is written. A second run finds nothing open and changes nothing.
create function t100_private.t154_close_fulfilled_free_cancel_reviews() returns integer
language plpgsql security definer set search_path='' as $$
declare n integer;
begin
 update public.finance_reconciliation_issues x set status='resolved',resolved_at=clock_timestamp(),
  detail=x.detail||jsonb_build_object('resolvedBy','t154_free_cancel_verified','finalizationId',f.id,
   'finalizationSource',f.source,'cancelOperationId',o.operation_id,'cancelEvidence',
   case when o.state='report_verified' then 'provider_report_dual_unsigned' else 'signed_response' end,
   'verifiedAt',f.verified_at)
 from public.t100_finalizations f
 join public.finance_payment_intents i on i.id=f.intent_id
 join public.finance_iyzico_operations o on o.intent_id=f.intent_id and o.operation='cancel' and o.operation_id=f.provider_operation_id
 where x.code='g8_free_cancellation_review' and x.status='open'
  and f.service_request_id=x.service_request_id and f.intent_id=x.intent_id
  and f.action='cancel' and f.amount=0 and f.state='verified' and f.verified_at is not null
  and ((o.state='succeeded' and o.signature_verified) or o.state='report_verified')
  and i.status='voided' and i.captured_amount=0 and i.refunded_amount=0
  and not exists(select from public.finance_payment_intents p where p.service_request_id=x.service_request_id
   and p.id<>i.id and p.status not in ('voided','cancelled','authorization_failed'))
  and not exists(select from public.finance_iyzico_operations u where u.service_request_id=x.service_request_id
   and u.state in ('unknown','in_flight'))
  and not exists(select from public.service_jobs j where j.service_request_id=x.service_request_id
   and j.status in ('assigned','in_progress','completed'));
 get diagnostics n=row_count;
 return n;
end $$;
revoke all on function t100_private.t154_close_fulfilled_free_cancel_reviews() from public,anon,authenticated,service_role;

do $patch$
declare body text; anchor constant text:='perform t100_private.g8_dispatch();';
begin
 select pg_get_functiondef('public.t154_test_watch()'::regprocedure) into strict body;
 if (length(body)-length(replace(body,anchor,'')))/length(anchor)<>1 or position('t154_close_fulfilled_free_cancel_reviews' in body)>0
 then raise exception 'Unexpected t154_test_watch definition'; end if;
 execute replace(body,anchor,anchor||'
 perform t100_private.t154_close_fulfilled_free_cancel_reviews();');
end $patch$;

do $own$ declare owner text:=(select proowner::regrole::text from pg_proc where oid='public.t154_test_watch()'::regprocedure);
begin execute format('alter function t100_private.t154_close_fulfilled_free_cancel_reviews() owner to %I',owner); end $own$;
