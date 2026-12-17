-- Same seven service-role calls as the TEST tick, one round trip. No HTTP calls.
create function public.t154_prepare_test_tick() returns jsonb language plpgsql security invoker set search_path='' as $$
declare q jsonb; extra jsonb;
begin
 if not exists(select from public.finance_runtime_config where id=1 and provider='iyzico'
   and environment='sandbox' and gate_mode='test_only' and iyzico_sandbox_enabled) then raise exception 'G8 runtime disabled';end if;
 if not pg_try_advisory_xact_lock(154,807) then raise exception 'G8 preparation busy';end if;
 perform public.t100_expire_finance_reservations();
 perform public.t142_expire_additional_finance_reservations();
 perform public.t142_additional_review_tick(p_limit=>50);
 perform public.t142_reconcile_additional_finance_actions();
 perform public.t100_completion_tick(50);
 q:=public.t100_pending_finance_queue(50);
 select coalesce(jsonb_agg(jsonb_build_object('id',x.id,'provider',x.provider)),'[]'::jsonb) into extra
 from public.t142_pending_additional_finance_queue(50) x;
 return jsonb_build_object('main',q,'additional',extra);
end $$;
revoke all on function public.t154_prepare_test_tick from public,anon,authenticated;
grant execute on function public.t154_prepare_test_tick to service_role;
