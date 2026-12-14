-- T154 R2 / C06 — no direct customer cancellation after additional-cost acceptance. Disposable, network-less replica ONLY.
-- Run as supabase_admin after 20261219170000. One transaction, rolled back. Fixture = the T143 suite's own helpers.
\set ON_ERROR_STOP on
select set_config('t154.disposable',:'t154_disposable',false);
do $$ begin
  if current_setting('t154.disposable')<>'network-none-replica' or inet_server_addr() is not null
  then raise exception 'refusing: not a disposable network-less replica'; end if;
end $$;
begin;
create function pg_temp.ok(b boolean,m text)returns void language plpgsql as $$begin if not coalesce(b,false) then raise exception 'C06L FAIL: %',m; end if; raise notice 'C06L OK: %',m; end$$;
create function pg_temp.err(q text)returns text language plpgsql as $$begin execute q; return null; exception when others then return sqlerrm; end$$;
create temporary table t143_fixture(
 label text primary key,customer_id uuid,technician_id uuid,admin_id uuid,address_id uuid,
 request_id uuid,job_id uuid,initial_intent_id uuid,cost_id uuid,case_id uuid,additional_intent_id uuid
);

create function pg_temp.t143_make_fixture(p_label text,p_accept boolean)returns void language plpgsql as $$
declare c uuid:=gen_random_uuid();t uuid:=gen_random_uuid();a uuid:=gen_random_uuid();admin_id uuid:=gen_random_uuid();
 created jsonb;v_dispatch_id uuid;job_id uuid;cost_id uuid;case_id uuid;additional_id uuid;authorize_id text;
begin
 insert into auth.users(id)values(c),(t),(admin_id);
 insert into public.users(id,name,role,is_active,is_test)values
  (c,'T143 synthetic customer','customer',true,true),(t,'T143 synthetic technician','technician',true,true),(admin_id,'T143 synthetic admin','admin',true,true)
  on conflict(id)do update set name=excluded.name,role=excluded.role,is_active=true,is_test=true;
 insert into public.customer_profiles(user_id)values(c)on conflict(user_id)do nothing;
 insert into public.technician_profiles(user_id,approval_status,is_available)values(t,'approved',true)
  on conflict(user_id)do update set approval_status='approved',is_available=true;
 insert into public.customer_addresses(id,customer_id,label,address_line,city_id,district_id,is_default,profile_slot)
  select a,c,'Adres 1','T143 isolated',x.id,d.id,true,1 from public.cities x join public.districts d on d.city_id=x.id order by x.id,d.id limit 1;
 insert into public.technician_service_categories(technician_id,category_id,approval_status)
  select t,id,'approved'from public.service_categories where code='painting';
 insert into public.technician_service_areas(technician_id,city_id)select t,id from public.cities order by id limit 1;
 update public.finance_runtime_config set gate_mode='test_only',provider='iyzico',environment='sandbox',iyzico_sandbox_enabled=true where id=1;
 created:=public.create_iyzico_payment_pending_service_request_v3(c,'painting',a,'T143 synthetic request','T143 direct charge',
  't143:local','t143:'||p_label,'{"schemaVersion":"1","category":"painting"}','immediate',null,'TRY',2000,0,2000,'{}','t143:'||p_label||':intent');
 authorize_id:='t143-auth-'||replace(gen_random_uuid()::text,'-','');
 insert into public.finance_iyzico_operations(intent_id,service_request_id,customer_id,operation,operation_id,business_operation_key,conversation_id,fingerprint,state,amount,currency,basket_id,payment_id,payment_transaction_id,provider_phase,signature_verified,lease_expires_at)
 values((created->>'paymentIntentId')::uuid,(created->>'id')::uuid,c,'authorize',authorize_id,authorize_id,authorize_id,repeat('a',64),'succeeded',2000,'TRY',created->>'id','t143-payment-'||(created->>'id'),'t143-item-'||(created->>'id'),'PRE_AUTH',true,clock_timestamp());
 perform public.finance_apply_iyzico_operation((created->>'paymentIntentId')::uuid,authorize_id);
 perform public.finance_release_iyzico_sandbox_request((created->>'id')::uuid,authorize_id);
 select id into v_dispatch_id from public.service_dispatches where service_request_id=(created->>'id')::uuid and status='broadcasting'limit 1;
 select technician_id into t from public.service_dispatch_candidates where dispatch_id=v_dispatch_id and status='offered'order by offered_at,id limit 1;
 job_id:=public.accept_service_dispatch(v_dispatch_id,t,'t143:'||p_label||':accept');
 insert into public.service_appointments(job_id,starts_at,status)values(job_id,clock_timestamp()+interval'1 hour','confirmed');
 cost_id:=public.stage10_create_additional_cost(job_id,t,500,'T143 synthetic additional scope','t143:'||p_label||':cost','[]');
 perform public.stage10_admin_review_additional_cost(cost_id,admin_id,true,'T143 approved synthetic additional scope',1);
 perform public.stage10_customer_decide_additional_cost(cost_id,c,p_accept,2);
 select x.id,x.additional_intent_id into case_id,additional_id from public.t142_additional_cost_cases x where x.additional_cost_id=cost_id;
 insert into t143_fixture values(p_label,c,t,admin_id,a,(created->>'id')::uuid,job_id,(created->>'paymentIntentId')::uuid,cost_id,case_id,additional_id);
end$$;

create function pg_temp.t143_capture_initial(p_label text)returns void language plpgsql as $$
declare f t143_fixture%rowtype;claim jsonb;op text;provider_claim jsonb;
begin
 select * into f from t143_fixture where label=p_label;
 claim:=public.t142_claim_additional_finance_action(f.case_id);
 if claim->>'action'<>'capture_initial'then raise exception 'A02 initial action mismatch';end if;
 op:='t143-initial-'||replace(gen_random_uuid()::text,'-','');
 perform public.t142_bind_additional_finance_operation(f.case_id,(claim->>'reservation')::uuid,op);
 provider_claim:=public.finance_iyzico_claim_operation(f.initial_intent_id,f.request_id,f.customer_id,f.job_id,'capture',op,op,op,repeat('b',64),2000,'TRY',f.request_id::text,
  (select provider_reference from public.finance_payment_intents where id=f.initial_intent_id),null,null);
 perform public.finance_iyzico_finalize_operation(op,(provider_claim->>'claimToken')::uuid,'succeeded',
  (select provider_reference from public.finance_payment_intents where id=f.initial_intent_id),'t143-initial-tx',null,'POST_AUTH',true,false,null);
 perform public.finance_apply_iyzico_operation(f.initial_intent_id,op);
 perform public.t142_record_additional_finance_result(f.case_id,(claim->>'reservation')::uuid,op,'succeeded');
 if(select state from public.t142_additional_cost_cases where id=f.case_id)<>'awaiting_additional_payment'then raise exception 'A02 did not open direct payment';end if;
end$$;
create function pg_temp.cancel_sql(p_label text)returns text language sql as $$
 select format('select public.t100_customer_cancel(%L,%L,%L,%L)',f.request_id,f.customer_id,
   public.t100_cancellation_policy(f.request_id,f.customer_id)->>'version','H12 synthetic cancellation')
 from t143_fixture f where f.label=p_label$$;

create function pg_temp.policy(p_label text)returns jsonb language sql as $$
 select public.t100_cancellation_policy(f.request_id,f.customer_id) from t143_fixture f where f.label=p_label$$;
create function pg_temp.raw_cancel_sql(p_label text)returns text language sql as $$
 select format('insert into public.t100_finalizations(service_request_id,job_id,source,action,amount,intent_id) values(%L,%L,''customer_cancel'',''cancel'',0,%L)',
   f.request_id,f.job_id,f.initial_intent_id) from t143_fixture f where f.label=p_label$$;

select pg_temp.t143_make_fixture('lock-accepted',true);
select pg_temp.t143_make_fixture('lock-rejected',false);
select pg_temp.t143_make_fixture('lock-paying',true);
select pg_temp.t143_capture_initial('lock-paying');

-- C06L-1 rejected additional cost: existing policy unchanged (no lock; H-12 still guards the admin-review window).
select pg_temp.ok(pg_temp.policy('lock-rejected')->>'action'='cancel' and pg_temp.policy('lock-rejected')->'cancelLock' is null,'C06L-1 rejected cost keeps the normal cancellation policy');
-- C06L-2 accepted, payment not started: policy offers only the admin review, fee 0, lock reason exposed.
select pg_temp.ok(pg_temp.policy('lock-accepted')->>'action'='review' and pg_temp.policy('lock-accepted')->>'cancelLock'='additional_cost_accepted'
  and (pg_temp.policy('lock-accepted')->>'feeMinor')::int=0,'C06L-2 accepted cost: policy = review, cancelLock, no fee');
select pg_temp.ok(pg_temp.err(pg_temp.cancel_sql('lock-accepted')) is not null,'C06L-2 direct customer cancel refused');
-- C06L-3 accepted, awaiting the additional payment (initial captured): every payment outcome keeps the lock.
do $$declare s text; f t143_fixture%rowtype; e text;
begin
 select * into f from t143_fixture where label='lock-paying';
 foreach s in array array['awaiting_additional_payment','awaiting_additional_authorization','awaiting_3ds','additional_payment_unknown',
   'additional_payment_failed','ready_to_continue','refund_review_required','requires_review','unknown'] loop
   update public.t142_additional_cost_cases set state=s,action_reservation=null where id=f.case_id;
   if public.t100_cancellation_policy(f.request_id,f.customer_id)->>'cancelLock' is distinct from 'additional_cost_accepted'
   then raise exception 'C06L FAIL: lock missing in state %',s; end if;
   e:=pg_temp.err(pg_temp.raw_cancel_sql('lock-paying'));
   if e is null or (e !~ 'T154 additional cost accepted' and e !~ 'T154 additional cost finance in progress')
   then raise exception 'C06L FAIL: raw customer_cancel row accepted in state % (%)',s,e; end if;
 end loop;
 raise notice 'C06L OK: C06L-3 lock holds for pending/started/unknown/failed/succeeded/review states';
end$$;
-- C06L-4 three attempts exhausted: lock still holds.
do $$declare f t143_fixture%rowtype; begin
 select * into f from t143_fixture where label='lock-paying';
 update public.t142_additional_cost_cases set state='additional_payment_failed' where id=f.case_id;
 if pg_temp.err(pg_temp.raw_cancel_sql('lock-paying')) !~ 'T154 additional cost accepted' then raise exception 'C06L FAIL: exhausted state'; end if;
 raise notice 'C06L OK: C06L-4 exhausted attempts keep the lock';
end$$;
-- C06L-5 an old client sending a stale policy version is refused by the database (trigger), not only by the policy.
select pg_temp.ok(pg_temp.err(pg_temp.raw_cancel_sql('lock-paying')) ~ 'T154 additional cost accepted','C06L-5 stale/old-client direct cancel row refused by trigger');
select pg_temp.ok((select count(*)=0 from public.t100_finalizations x join t143_fixture f on f.request_id=x.service_request_id where f.label in('lock-paying','lock-accepted')),'C06L-5 no finalization created');
-- C06L-6 the customer can still ask for an admin review (Sorun Bildir / yönetici incelemesi).
select pg_temp.ok(pg_temp.err(format('select public.t100_open_cancellation_review(%L,%L)',f.request_id,f.customer_id)) is null,'C06L-6 admin review can be opened') from t143_fixture f where f.label='lock-accepted';
select pg_temp.ok((select status='open' from public.t100_reviews r join t143_fixture f on f.request_id=r.service_request_id where f.label='lock-accepted'),'C06L-6 review row open');
-- C06L-7 technician policy is untouched (technician cancellation still governed by the existing rules).
select pg_temp.ok(public.t100_cancellation_policy(f.request_id,f.technician_id)->>'action'='cancel' and public.t100_cancellation_policy(f.request_id,f.technician_id)->'cancelLock' is null,'C06L-7 technician policy unchanged') from t143_fixture f where f.label='lock-paying';
-- C06L-8 admin refund source is not blocked by the customer lock (admin decisions stay available).
select pg_temp.ok(coalesce(pg_temp.err(format('insert into public.t100_finalizations(service_request_id,job_id,source,action,amount,intent_id) values(%L,%L,''admin_refund'',''refund'',0,%L)',f.request_id,f.job_id,f.initial_intent_id)),'') !~ 'T154 additional cost accepted','C06L-8 admin path not blocked by the customer lock') from t143_fixture f where f.label='lock-paying';
-- C06L-9 privileges.
select pg_temp.ok(not has_function_privilege('service_role','t100_private.t154_r2_customer_cancel_lock()','EXECUTE')
  and not has_function_privilege('authenticated','public.t100_cancellation_policy(uuid,uuid)','EXECUTE')
  and has_function_privilege('service_role','public.t100_cancellation_policy(uuid,uuid)','EXECUTE'),'C06L-9 ACL');
select 'T154_R2_C06_CANCEL_LOCK_INTEGRATION|PASS' as result;
rollback;
