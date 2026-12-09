\set ON_ERROR_STOP on
begin;

create temporary table t142_fixture(
 label text primary key,customer_id uuid,technician_id uuid,admin_id uuid,address_id uuid,
 request_id uuid,job_id uuid,initial_intent_id uuid,cost_id uuid,case_id uuid,additional_intent_id uuid
);

create function pg_temp.t142_make_fixture(p_label text,p_accept boolean)returns void
language plpgsql as $$
declare c uuid:=gen_random_uuid();t uuid:=gen_random_uuid();a uuid:=gen_random_uuid();admin_id uuid:=gen_random_uuid();
 created jsonb;v_dispatch_id uuid;job_id uuid;cost_id uuid;case_id uuid;additional_id uuid;authorize_id text;
begin
 insert into auth.users(id)values(c),(t),(admin_id);
 insert into public.users(id,name,role,is_active,is_test)values
  (c,'T142 synthetic customer','customer',true,true),(t,'T142 synthetic technician','technician',true,true),(admin_id,'T142 synthetic admin','admin',true,true)
  on conflict(id)do update set name=excluded.name,role=excluded.role,is_active=true,is_test=true;
 insert into public.customer_profiles(user_id)values(c)on conflict(user_id)do nothing;
 insert into public.technician_profiles(user_id,approval_status,is_available)values(t,'approved',true)
  on conflict(user_id)do update set approval_status='approved',is_available=true;
 insert into public.customer_addresses(id,customer_id,label,address_line,city_id,district_id,is_default,profile_slot)
  select a,c,'Adres 1','T142 isolated',x.id,d.id,true,1 from public.cities x join public.districts d on d.city_id=x.id order by x.id,d.id limit 1;
 insert into public.technician_service_categories(technician_id,category_id,approval_status)
  select t,id,'approved'from public.service_categories where code='painting';
 insert into public.technician_service_areas(technician_id,city_id)select t,id from public.cities order by id limit 1;
 update public.finance_runtime_config set gate_mode='test_only',provider='iyzico',environment='sandbox',iyzico_sandbox_enabled=true where id=1;
 created:=public.create_iyzico_payment_pending_service_request_v3(c,'painting',a,'T142 synthetic request','T142 isolated finance ordering',
  't142:local',p_label,'{"schemaVersion":"1","category":"painting"}','immediate',null,'TRY',5000,0,5000,'{}',p_label||':intent');
 authorize_id:='t142-auth-'||replace(gen_random_uuid()::text,'-','');
 insert into public.finance_iyzico_operations(intent_id,service_request_id,customer_id,operation,operation_id,business_operation_key,conversation_id,fingerprint,state,amount,currency,basket_id,payment_id,payment_transaction_id,provider_phase,signature_verified,lease_expires_at)
 values((created->>'paymentIntentId')::uuid,(created->>'id')::uuid,c,'authorize',authorize_id,authorize_id,authorize_id,repeat('a',64),'succeeded',5000,'TRY',created->>'id','t142-payment-'||(created->>'id'),'t142-item-'||(created->>'id'),'PRE_AUTH',true,clock_timestamp());
 perform public.finance_apply_iyzico_operation((created->>'paymentIntentId')::uuid,authorize_id);
 perform public.finance_release_iyzico_sandbox_request((created->>'id')::uuid,authorize_id);
 select id into v_dispatch_id from public.service_dispatches where service_request_id=(created->>'id')::uuid and status='broadcasting'limit 1;
 select technician_id into t from public.service_dispatch_candidates where dispatch_id=v_dispatch_id and status='offered'order by offered_at,id limit 1;
 if t is null then raise exception 'T142 synthetic dispatch candidate missing';end if;
 job_id:=public.accept_service_dispatch(v_dispatch_id,t,p_label||':accept');
 insert into public.service_appointments(job_id,starts_at,status)
 values(job_id,clock_timestamp()+interval'1 hour','confirmed');
 cost_id:=public.stage10_create_additional_cost(job_id,t,500,'T142 synthetic additional scope',p_label||':cost','[]');
 perform public.stage10_admin_review_additional_cost(cost_id,admin_id,true,'T142 approved synthetic additional scope',1);
 perform public.stage10_customer_decide_additional_cost(cost_id,c,p_accept,2);
 select x.id,x.additional_intent_id into case_id,additional_id from public.t142_additional_cost_cases x where x.additional_cost_id=cost_id;
 insert into t142_fixture values(p_label,c,t,admin_id,a,(created->>'id')::uuid,job_id,(created->>'paymentIntentId')::uuid,cost_id,case_id,additional_id);
end$$;

create function pg_temp.t142_start_initial(p_label text,p_terminal_state text default'in_flight',p_signature boolean default false)returns jsonb
language plpgsql as $$
declare f t142_fixture%rowtype;claim jsonb;v_operation_id text;v_payment_id text;action_name text;provider_operation text;result jsonb;
begin
 select * into f from t142_fixture where label=p_label;
 claim:=public.t142_claim_additional_finance_action(f.case_id);
 if not coalesce((claim->>'claimed')::boolean,false)then raise exception 'T142 test action was not claimed';end if;
 v_operation_id:='t142-action-'||replace(gen_random_uuid()::text,'-','');
 perform public.t142_bind_additional_finance_operation(f.case_id,(claim->>'reservation')::uuid,v_operation_id);
 select provider_reference into v_payment_id from public.finance_payment_intents where id=f.initial_intent_id;
 action_name:=claim->>'action';provider_operation:=case when action_name='cancel_initial'then'cancel'else'capture'end;
 result:=public.finance_iyzico_claim_operation(f.initial_intent_id,f.request_id,f.customer_id,f.job_id,provider_operation,v_operation_id,v_operation_id,v_operation_id,repeat('b',64),(claim->>'amount')::numeric,'TRY',f.request_id::text,v_payment_id,null,null);
 update public.finance_iyzico_operations o set state=p_terminal_state,claim_token=null,signature_verified=p_signature,
  provider_phase=case when provider_operation='capture'then'POST_AUTH'else provider_phase end,
  payment_id=v_payment_id where o.intent_id=f.initial_intent_id and o.operation_id=v_operation_id;
 return claim||jsonb_build_object('operationId',v_operation_id,'providerClaim',result);
end$$;

select pg_temp.t142_make_fixture('accepted-success',true);
select pg_temp.t142_make_fixture('accepted-unknown',true);
select pg_temp.t142_make_fixture('accepted-declined',true);
select pg_temp.t142_make_fixture('rejected-timeout',false);

do $test$
declare f t142_fixture%rowtype;op text:='t142-early-'||replace(gen_random_uuid()::text,'-','');payment_id text;
begin
 select * into f from t142_fixture where label='accepted-success';
 select provider_reference into payment_id from public.finance_payment_intents where id=f.additional_intent_id;
 begin
  perform public.finance_iyzico_claim_operation(f.additional_intent_id,f.request_id,f.customer_id,f.job_id,'authorize',op,op,op,repeat('c',64),500,'TRY',f.request_id::text,payment_id,null,null);
  raise exception 'additional authorization started before initial POST_AUTH';
 exception when others then
  if sqlerrm not like '%T142 verified initial POST_AUTH required%'then raise;end if;
 end;
 if(select state from public.t142_additional_cost_cases where id=f.case_id)<>'pending_initial_capture'then raise exception 'early authorization changed state';end if;
 if exists(select 1 from public.finance_iyzico_operations where intent_id=f.additional_intent_id and operation='authorize')then raise exception 'early authorization created provider journal';end if;
end$test$;

do $test$
declare f t142_fixture%rowtype;started jsonb;operation_id text;reservation uuid;additional_op text;payment_id text;first_claim jsonb;replay jsonb;
begin
 select * into f from t142_fixture where label='accepted-success';started:=pg_temp.t142_start_initial(f.label,'succeeded',true);
 operation_id:=started->>'operationId';reservation:=(started->>'reservation')::uuid;
 perform public.finance_apply_iyzico_operation(f.initial_intent_id,operation_id);
 if public.t142_record_additional_finance_result(f.case_id,reservation,operation_id,'succeeded')<>'awaiting_additional_authorization'then raise exception 'verified initial capture did not open additional authorization';end if;
 if(select count(*)from public.finance_transactions where intent_id=f.initial_intent_id and operation='capture'and status='succeeded')<>1 then raise exception 'initial capture was not exactly once';end if;
 additional_op:='t142-additional-'||replace(gen_random_uuid()::text,'-','');
 select provider_reference into payment_id from public.finance_payment_intents where id=f.additional_intent_id;
 first_claim:=public.finance_iyzico_claim_operation(f.additional_intent_id,f.request_id,f.customer_id,f.job_id,'authorize',additional_op,additional_op,additional_op,repeat('d',64),500,'TRY',f.request_id::text,payment_id,null,null);
 replay:=public.finance_iyzico_claim_operation(f.additional_intent_id,f.request_id,f.customer_id,f.job_id,'authorize',additional_op,additional_op,additional_op,repeat('d',64),500,'TRY',f.request_id::text,payment_id,null,null);
 if first_claim->>'kind'<>'claimed'or replay->>'kind'<>'existing'then raise exception 'additional authorization idempotency failed';end if;
 update public.finance_iyzico_operations o set state='succeeded',claim_token=null,signature_verified=true,provider_phase='PRE_AUTH',payment_id='t142-additional-payment-'||f.additional_intent_id::text
  where o.intent_id=f.additional_intent_id and o.operation_id=additional_op;
 perform public.finance_apply_iyzico_operation(f.additional_intent_id,additional_op);
 set constraints t142_additional_authorized immediate;
 if(select state from public.t142_additional_cost_cases where id=f.case_id)<>'ready_to_continue'then raise exception 'two verified payments did not reach ready_to_continue';end if;
 if(select count(*)from public.finance_iyzico_operations where intent_id=f.additional_intent_id and operation='authorize')<>1 then raise exception 'duplicate additional authorization journal';end if;
end$test$;

do $test$
declare f t142_fixture%rowtype;started jsonb;v_operation_id text;reservation uuid;before_count bigint;
begin
 select * into f from t142_fixture where label='accepted-unknown';started:=pg_temp.t142_start_initial(f.label,'unknown',false);
 v_operation_id:=started->>'operationId';reservation:=(started->>'reservation')::uuid;
 if public.t142_record_additional_finance_result(f.case_id,reservation,v_operation_id,'unknown')<>'unknown'then raise exception 'unknown provider result was not preserved';end if;
 select count(*)into before_count from public.finance_transactions where intent_id=f.initial_intent_id;
 update public.finance_iyzico_operations o set state='succeeded',claim_token=null,signature_verified=true,amount=4999 where o.intent_id=f.initial_intent_id and o.operation_id=v_operation_id;
 perform public.t142_reconcile_additional_finance_actions();
 if(select state from public.t142_additional_cost_cases where id=f.case_id)<>'requires_review'then raise exception 'mismatched reconciliation became successful';end if;
 if(select count(*)from public.finance_transactions where intent_id=f.initial_intent_id)<>before_count then raise exception 'reconciliation created a financial mutation';end if;
end$test$;

do $test$
declare f t142_fixture%rowtype;started jsonb;v_operation_id text;reservation uuid;
begin
 select * into f from t142_fixture where label='accepted-declined';started:=pg_temp.t142_start_initial(f.label,'declined',true);
 v_operation_id:=started->>'operationId';reservation:=(started->>'reservation')::uuid;
 if public.t142_record_additional_finance_result(f.case_id,reservation,v_operation_id,'declined')<>'requires_review'then raise exception 'declined initial capture was not blocked';end if;
 if(select state from public.t142_additional_cost_cases where id=f.case_id)='awaiting_additional_authorization'then raise exception 'declined initial capture opened additional authorization';end if;
end$test$;

do $test$
declare f t142_fixture%rowtype;evidence_id uuid:=gen_random_uuid();v_decision jsonb;
begin
 select * into f from t142_fixture where label='rejected-timeout';
 insert into public.service_case_evidence(id,uploader_user_id,evidence_kind,storage_path,original_file_name,mime_type,byte_size,additional_cost_request_id)
 values(evidence_id,f.customer_id,'document','stage10/'||f.customer_id::text||'/t142-timeout.pdf','t142-timeout.pdf','application/pdf',100,f.cost_id);
 update public.t142_additional_cost_cases set admin_deadline=clock_timestamp()-interval'1 second'where id=f.case_id;
 v_decision:=public.t142_admin_decide_rejected_cost(f.case_id,f.admin_id,'partial_capture',100,'T142 late admin decision must lose to timeout.',array[evidence_id],'t142-late-admin');
 if not coalesce((v_decision->>'timedOut')::boolean,false)or v_decision->>'state'<>'pending_initial_cancel'then raise exception 'late admin decision was accepted';end if;
 if(select d.decision from public.t142_additional_cost_admin_decisions d where d.case_id=f.case_id)<>'automatic_void'then raise exception 'timeout did not win customer-favourably';end if;
end$test$;

create or replace function public.run_service_distribution_automation()returns jsonb
language plpgsql as $body$begin raise exception 'synthetic distribution failure';end$body$;

do $test$
declare value jsonb;v_request_id bigint;v_url_secret uuid;v_auth_secret uuid;
begin
 if(select count(*)from cron.job)<>0 then raise exception 'migration activated cron automatically';end if;
 value:=public.t142_run_distribution_cron();
 if value->>'ok'<>'false'or not exists(select 1 from public.t142_cron_runs where job_name='teknik-o-service-distribution-automation'and state='failed'and detail like'distribution_failed:%')then raise exception 'distribution failure log did not persist';end if;
 v_url_secret:=vault.create_secret('https://teknik-o-customer-git-codex-t112-native-mobile-teknik-o.vercel.app/api/internal/t100/tick','hizmetpey_t100_tick_url','T142 isolated approved-shape URL');
 v_auth_secret:=vault.create_secret('local-validation-placeholder','hizmetpey_t100_cron_secret','T142 local placeholder');
 perform public.t142_install_staging_cron();
 perform public.t142_install_staging_cron();
 if(select count(*)from cron.job where jobname in('teknik-o-service-distribution-automation','hizmetpey-t100-finance-tick'))<>2
  or not exists(select 1 from cron.job where jobname='teknik-o-service-distribution-automation'and command='select public.t142_run_distribution_cron();')
  or not exists(select 1 from cron.job where jobname='hizmetpey-t100-finance-tick'and command='select public.t142_enqueue_finance_tick();')
 then raise exception 'cron installer was not idempotent and independent';end if;
 perform vault.update_secret(v_url_secret,'https://example.invalid/api/internal/t100/tick','hizmetpey_t100_tick_url','T142 invalid local URL');
 if public.t142_enqueue_finance_tick()is not null then raise exception 'invalid URL unexpectedly enqueued';end if;
 if not exists(select 1 from public.t142_cron_runs where job_name='hizmetpey-t100-finance-tick'and state='failed'and detail like'enqueue_failed:%')then raise exception 'enqueue failure log did not persist';end if;
 if exists(select 1 from net.http_request_queue)then raise exception 'invalid URL reached pg_net';end if;
 insert into public.t142_cron_runs(job_name,state,request_id)values('hizmetpey-t100-finance-tick','enqueued',987654)returning request_id into v_request_id;
 insert into net._http_response(id,status_code,content_type,headers,content,timed_out,error_msg,created)values(v_request_id,200,'application/json','{}','{"ok":true}',false,null,clock_timestamp());
 perform public.t142_sweep_finance_tick_responses();
 if(select state from public.t142_cron_runs where request_id=v_request_id limit 1)<>'delivered'then raise exception 'HTTP 2xx was not separated from financial success';end if;
 if exists(select 1 from public.t142_cron_runs where detail ilike'%local-validation-placeholder%'or detail ilike'%example.invalid%')then raise exception 'cron log leaked sensitive configuration';end if;
end$test$;

select 'T142_FINANCE_CRON_INTEGRATION_PASS' as result;
rollback;
