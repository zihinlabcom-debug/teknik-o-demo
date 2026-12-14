-- T154 G1 load — one complete DB-side order lifecycle on the local target (no provider call):
-- request + signed synthetic PRE_AUTH + dispatch acceptance + appointment (fixture job) -> completion report ->
-- customer YES -> finalization prepared -> finalization claimed by a worker. Returns 'true' when claimed.
create or replace function t154_g1_test.lifecycle(p_amount numeric)
returns text language plpgsql set search_path='' as $f$
declare x jsonb; j uuid; f uuid; r jsonb;
begin
 x:=t154_g1_test.job(p_amount,'ld-'||replace(gen_random_uuid()::text,'-',''),interval '1 hour');
 j:=(x->>'job')::uuid;
 perform public.complete_service_job(j,(x->>'t')::uuid);
 perform public.t100_answer_completion(j,(x->>'c')::uuid,'yes',public.t100_completion_version(j));
 f:=public.t100_prepare_finalization(j);
 r:=public.t100_claim_finalization(f);
 return r->>'claimed';
end $f$;
revoke all on function t154_g1_test.lifecycle(numeric) from public,anon,authenticated,service_role;
