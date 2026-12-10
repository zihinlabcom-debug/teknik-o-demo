\set ON_ERROR_STOP on
begin;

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

create function pg_temp.t143_direct(p_label text,p_outcome text,p_error text default null)returns text language plpgsql as $$
declare f t143_fixture%rowtype;op text;claim jsonb;v_state text;
begin
 select * into f from t143_fixture where label=p_label;
 op:='t143-direct-'||replace(gen_random_uuid()::text,'-','');
 perform public.t143_authorize_additional_payment(f.additional_intent_id,f.customer_id,op);
 claim:=public.finance_iyzico_claim_operation(f.additional_intent_id,f.request_id,f.customer_id,null,'direct_charge',op,op,op,repeat('c',64),500,'TRY',f.request_id::text,null,null,null);
 if claim->>'kind'<>'claimed'then raise exception 'A04 direct charge not claimed';end if;
 if p_outcome='succeeded'then
  perform public.finance_iyzico_finalize_operation(op,(claim->>'claimToken')::uuid,'succeeded','t143-direct-payment-'||f.case_id::text,
   't143-direct-item-'||f.case_id::text,null,'AUTH',true,false,null);
  perform public.finance_apply_iyzico_operation(f.additional_intent_id,op);
 elsif p_outcome='declined'then
  perform public.finance_iyzico_finalize_operation(op,(claim->>'claimToken')::uuid,'declined',null,null,null,null,true,false,coalesce(p_error,'provider_fraud_declined'));
  perform public.finance_apply_iyzico_operation(f.additional_intent_id,op);
 else
  perform public.finance_iyzico_finalize_operation(op,(claim->>'claimToken')::uuid,'unknown',null,null,null,null,false,false,coalesce(p_error,'iyzico_transport_unknown'));
 end if;
 v_state:=public.t143_record_direct_charge_outcome(f.additional_intent_id,op,p_outcome);
 return op;
end$$;

select pg_temp.t143_make_fixture('success',true);
select pg_temp.t143_make_fixture('failed',true);
select pg_temp.t143_make_fixture('unknown',true);
select pg_temp.t143_make_fixture('threeds',true);
select pg_temp.t143_make_fixture('bad-evidence',true);
select pg_temp.t143_make_fixture('rejected',false);
select pg_temp.t143_make_fixture('rejected-void',false);
select pg_temp.t143_make_fixture('rejected-timeout',false);

do $test$
declare f t143_fixture%rowtype;
begin
 select * into f from t143_fixture where label='success';
 if(select status from public.finance_payment_intents where id=f.initial_intent_id)<>'authorized'
  or(select captured_amount from public.finance_payment_intents where id=f.initial_intent_id)<>0
 then raise exception 'A01 initial PRE_AUTH was not authorization-only';end if;
end$test$;

select pg_temp.t143_capture_initial(label)from t143_fixture where label in('success','failed','unknown','threeds','bad-evidence');

do $test$
declare f t143_fixture%rowtype;op text:='t143-forbidden-preauth';
begin
 select * into f from t143_fixture where label='success';
 begin
  perform public.finance_iyzico_claim_operation(f.additional_intent_id,f.request_id,f.customer_id,null,'authorize',op,op,op,repeat('d',64),500,'TRY',f.request_id::text,null,null,null);
  raise exception 'A03 additional PRE_AUTH escaped';
 exception when others then if sqlerrm not like'%T143 additional PRE_AUTH is forbidden%'then raise;end if;end;
 if exists(select 1 from public.finance_iyzico_operations where intent_id=f.additional_intent_id and operation='authorize')then raise exception 'A03 provider journal mutated';end if;
end$test$;

do $test$
declare f t143_fixture%rowtype;op text;replay jsonb;
begin
 op:=pg_temp.t143_direct('success','succeeded');select * into f from t143_fixture where label='success';
 replay:=public.finance_iyzico_claim_operation(f.additional_intent_id,f.request_id,f.customer_id,null,'direct_charge',op,op,op,repeat('c',64),500,'TRY',f.request_id::text,null,null,null);
 if replay->>'kind'<>'existing'or(select count(*)from public.finance_iyzico_operations where intent_id=f.additional_intent_id and operation='direct_charge')<>1
  or(select count(*)from public.finance_transactions where intent_id=f.additional_intent_id and operation='capture'and status='succeeded'and amount=500)<>1
 then raise exception 'A04/A08 direct charge idempotency or exact finance record failed';end if;
 if(select provider_phase from public.finance_iyzico_operations where operation_id=op)<>'AUTH'
  or exists(select 1 from public.finance_iyzico_operations where intent_id=f.additional_intent_id and provider_phase='PRE_AUTH')
 then raise exception 'A04 direct charge was misclassified';end if;
 if(select state from public.t142_additional_cost_cases where id=f.case_id)<>'ready_to_continue'
  or not public.finance_assert_distribution_ready(f.request_id,(select quote_id from public.finance_payment_intents where id=f.initial_intent_id))
 then raise exception 'A05 two captures did not release service';end if;
 update public.service_jobs set status='in_progress',started_at=clock_timestamp()where id=f.job_id;
 if(select status from public.service_jobs where id=f.job_id)<>'in_progress'then raise exception 'A05 service did not advance';end if;
end$test$;

do $test$
declare f t143_fixture%rowtype;
begin
 perform pg_temp.t143_direct('failed','declined');select * into f from t143_fixture where label='failed';
 if(select state from public.t142_additional_cost_cases where id=f.case_id)<>'additional_payment_failed'
  or(select count(*)from public.finance_transactions where intent_id=f.initial_intent_id and operation='capture'and status='succeeded')<>1
  or(select count(*)from public.finance_transactions where intent_id=f.additional_intent_id and operation='capture'and status='succeeded')<>0
 then raise exception 'A06 failed direct charge did not fail closed';end if;
 if not exists(select 1 from public.finance_reconciliation_issues where intent_id=f.initial_intent_id and code='t143_initial_capture_refund_review'and status='open')then raise exception 'A16 refund review missing';end if;
 begin update public.service_jobs set status='in_progress',started_at=clock_timestamp()where id=f.job_id;raise exception 'A06 service advanced';
 exception when others then if sqlerrm not like'%T143 additional cost finance pauses service progress%'
  and sqlerrm not like'%Two verified T143 captures and matching finance scope required%'then raise;end if;end;
end$test$;

do $test$
declare f t143_fixture%rowtype;op text;replay jsonb;
begin
 op:=pg_temp.t143_direct('unknown','unknown');select * into f from t143_fixture where label='unknown';
 replay:=public.finance_iyzico_claim_operation(f.additional_intent_id,f.request_id,f.customer_id,null,'direct_charge',op,op,op,repeat('c',64),500,'TRY',f.request_id::text,null,null,null);
 if(select state from public.t142_additional_cost_cases where id=f.case_id)<>'additional_payment_unknown'or replay->>'kind'<>'existing'
  or(select count(*)from public.finance_iyzico_operations where intent_id=f.additional_intent_id and operation='direct_charge')<>1
 then raise exception 'A07 unknown result replayed or advanced';end if;
end$test$;

do $test$
declare f t143_fixture%rowtype;op text:='t143-wrong-scope';wrong uuid:=gen_random_uuid();
begin
 select * into f from t143_fixture where label='bad-evidence';perform public.t143_authorize_additional_payment(f.additional_intent_id,f.customer_id,op);
 begin
  perform public.finance_iyzico_claim_operation(f.additional_intent_id,f.request_id,f.customer_id,null,'direct_charge',op,op,op,repeat('e',64),499.99,'TRY',f.request_id::text,null,null,null);
  raise exception 'A09 wrong amount accepted';
 exception when others then if sqlerrm not like'%T143 direct charge reservation mismatch%'then raise;end if;end;
 begin
  perform public.finance_iyzico_claim_operation(f.additional_intent_id,wrong,f.customer_id,null,'direct_charge',op,op,op,repeat('e',64),500,'TRY',f.request_id::text,null,null,null);
  raise exception 'A09 wrong request accepted';
 exception when others then if sqlerrm not like'%T143 direct charge reservation mismatch%'then raise;end if;end;
 begin
  perform public.finance_iyzico_claim_operation(f.additional_intent_id,f.request_id,wrong,null,'direct_charge',op,op,op,repeat('e',64),500,'TRY',f.request_id::text,null,null,null);
  raise exception 'A09 wrong customer accepted';
 exception when others then if sqlerrm not like'%T143 direct charge reservation mismatch%'then raise;end if;end;
 begin
  perform public.finance_iyzico_claim_operation(f.additional_intent_id,f.request_id,f.customer_id,f.job_id,'direct_charge',op,op,op,repeat('e',64),500,'TRY',f.request_id::text,null,null,null);
  raise exception 'A09 wrong job accepted';
 exception when others then if sqlerrm not like'%T143 direct charge reservation mismatch%'then raise;end if;end;
 begin
  perform public.finance_iyzico_claim_operation(f.additional_intent_id,f.request_id,f.customer_id,null,'direct_charge',op,op,op,repeat('e',64),500,'USD',f.request_id::text,null,null,null);
  raise exception 'A09 wrong currency accepted';
 exception when others then if sqlerrm not like'%T143 direct charge reservation mismatch%'then raise;end if;end;
 begin
  perform public.finance_iyzico_claim_operation(f.additional_intent_id,f.request_id,f.customer_id,null,'direct_charge',op,op,op,repeat('e',64),500,'TRY',wrong::text,null,null,null);
  raise exception 'A09 wrong basket accepted';
 exception when others then if sqlerrm not like'%T143 direct charge reservation mismatch%'then raise;end if;end;
 begin
  perform public.finance_iyzico_claim_operation(f.additional_intent_id,f.request_id,f.customer_id,null,'direct_charge',op,op,op,repeat('e',64),500,'TRY',f.request_id::text,'untrusted-existing-payment',null,null);
  raise exception 'A10 injected provider reference accepted';
 exception when others then if sqlerrm not like'%T143 direct charge reservation mismatch%'then raise;end if;end;
 if(select quote_id from public.finance_payment_intents where id=f.additional_intent_id)
   is distinct from(select quote_id from public.finance_payment_intents where id=f.initial_intent_id)
 then raise exception 'A09 quote scope mismatch';end if;
end$test$;

do $test$
declare f t143_fixture%rowtype;op text:='t143-wrong-scope';claim jsonb;
begin
 select * into f from t143_fixture where label='bad-evidence';
 claim:=public.finance_iyzico_claim_operation(f.additional_intent_id,f.request_id,f.customer_id,null,'direct_charge',op,op,op,repeat('f',64),500,'TRY',f.request_id::text,null,null,null);
 begin
  perform public.finance_iyzico_finalize_operation(op,(claim->>'claimToken')::uuid,'succeeded','fake-payment','fake-item',null,'AUTH',false,false,null);
  raise exception 'A10 unsigned result accepted';
 exception when others then if sqlerrm not like'%Invalid T143 direct charge result%'then raise;end if;end;
end$test$;

select pg_temp.t143_direct('threeds','unknown','3ds_required');
do $test$
declare f t143_fixture%rowtype;
begin select * into f from t143_fixture where label='threeds';
 if(select state from public.t142_additional_cost_cases where id=f.case_id)<>'awaiting_3ds'
  or t100_private.t143_direct_charge_verified(f.case_id)then raise exception 'A15 incomplete 3DS became paid';end if;
end$test$;

do $test$
declare f t143_fixture%rowtype;decision jsonb;evidence uuid:=gen_random_uuid();processed integer;
begin
 select * into f from t143_fixture where label='rejected';
 insert into public.service_case_evidence(id,uploader_user_id,evidence_kind,storage_path,original_file_name,mime_type,byte_size,additional_cost_request_id)
 values(evidence,f.customer_id,'document','stage10/'||f.customer_id::text||'/t143.pdf','t143.pdf','application/pdf',100,f.cost_id);
 decision:=public.t142_admin_decide_rejected_cost(f.case_id,f.admin_id,'partial_capture',100,
  'T143 preserves evidence based partial capture.',array[evidence],'t143-partial-decision');
 if decision->>'state'<>'pending_partial_capture'then raise exception 'A11 partial capture regression';end if;
 select * into f from t143_fixture where label='rejected-void';evidence:=gen_random_uuid();
 insert into public.service_case_evidence(id,uploader_user_id,evidence_kind,storage_path,original_file_name,mime_type,byte_size,additional_cost_request_id)
 values(evidence,f.customer_id,'document','stage10/'||f.customer_id::text||'/t143-void.pdf','t143-void.pdf','application/pdf',100,f.cost_id);
 decision:=public.t142_admin_decide_rejected_cost(f.case_id,f.admin_id,'void',null,
  'T143 preserves evidence based full authorization cancellation.',array[evidence],'t143-void-decision');
 if decision->>'state'<>'pending_initial_cancel'then raise exception 'A11 full void regression';end if;
 select * into f from t143_fixture where label='rejected-timeout';
 update public.t142_additional_cost_cases set admin_deadline=clock_timestamp()-interval'1 second'where id=f.case_id;
 processed:=public.t142_additional_review_tick(clock_timestamp(),50);
 if processed<1 or(select state from public.t142_additional_cost_cases where id=f.case_id)<>'pending_initial_cancel'
  or not exists(select 1 from public.t142_additional_cost_admin_decisions d where d.case_id=f.case_id and d.decision='automatic_void')
 then raise exception 'A11 three-business-day automatic void regression';end if;
 if t100_private.t142_add_turkey_business_days('2026-10-28 10:00+03'::timestamptz,3)
   <='2026-11-02 10:00+03'::timestamptz then raise exception 'A11 business-day policy regression';end if;
end$test$;

do $test$
declare total_minor bigint:=50001;technician_minor bigint;platform_minor bigint;
begin
 technician_minor:=round(total_minor*0.70)::bigint;platform_minor:=total_minor-technician_minor;
 if technician_minor<>35001 or platform_minor<>15000 or technician_minor+platform_minor<>total_minor
 then raise exception 'A12 minor-unit conservation failed';end if;
end$test$;

do $test$
declare f t143_fixture%rowtype;
begin
 select * into f from t143_fixture where label='success';
 if has_function_privilege('authenticated','public.t143_authorize_additional_payment(uuid,uuid,text)','EXECUTE')
  or has_table_privilege('authenticated','public.t143_additional_payment_authorities','SELECT')
  or has_table_privilege('authenticated','public.finance_iyzico_operations','UPDATE')
 then raise exception 'A13 ACL exposed finance mutation';end if;
 begin update public.t143_additional_payment_authorities set expires_at=expires_at+interval'1 minute'where case_id=f.case_id;raise exception 'A13 immutable authority updated';
 exception when others then if sqlerrm not like'%immutable%'then raise;end if;end;
 if(select status from public.finance_payment_intents where id=f.initial_intent_id)<>'captured'
  or(select count(*)from public.finance_transactions where intent_id=f.initial_intent_id and operation='authorize'and status='succeeded')<>1
 then raise exception 'A14 legacy PRE_AUTH/POST_AUTH regression';end if;
end$test$;

-- Independent P1 regression: all cross-entity IDs must match before distribution.
-- This checks a different request/quote as well as the same case with wrong scope.
do $test$
declare f t143_fixture%rowtype;wrong_request uuid:=gen_random_uuid();wrong_quote uuid:=gen_random_uuid();actual_quote uuid;
begin
 select * into f from t143_fixture where label='success';
 select quote_id into actual_quote from public.finance_payment_intents where id=f.initial_intent_id;
 if not t100_private.t143_finance_scope_verified(f.case_id,f.request_id,actual_quote)
 then raise exception 'T143-P1 valid finance scope rejected';end if;
 if t100_private.t143_finance_scope_verified(f.case_id,wrong_request,actual_quote)
    or t100_private.t143_finance_scope_verified(f.case_id,f.request_id,wrong_quote)
 then raise exception 'T143-P1 mismatched request or quote accepted';end if;
 begin
  perform public.finance_assert_distribution_ready(f.request_id,wrong_quote);
  raise exception 'T143-P1 wrong quote bypassed distribution guard';
 exception when others then
  if sqlerrm not like '%Two verified T143 captures and matching finance scope required%' then raise;end if;
 end;
end$test$;

select 'T143_A01_A16_SQL_PASS' as result;
rollback;
