-- T145 SQL regression: the full T143 A01-A16 + T144 F1/F2 suite (identical to
-- t144_direct_charge_settlement_integration.sql) followed by the T145 sections (P1-A/P1-B/P1-C,
-- manual review invariant, ACL). Synthetic data only; everything is rolled back.

-- T144 integration suite (isolated PG17 only). Lines up to the T144 sections reproduce the T143 A01-A16 suite;
-- the only expectation change is A06's error text, which T143 itself renamed (see T144 report).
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


-- =====================================================================================
-- T144 sections. Same transaction, same synthetic fixtures; everything is rolled back.
-- =====================================================================================
create function pg_temp.t144_make_legacy(p_label text)returns void language plpgsql as $$
declare c uuid:=gen_random_uuid();t uuid:=gen_random_uuid();a uuid:=gen_random_uuid();
 created jsonb;v_dispatch_id uuid;job_id uuid;authorize_id text;
begin
 insert into auth.users(id)values(c),(t);
 insert into public.users(id,name,role,is_active,is_test)values
  (c,'T144 synthetic customer','customer',true,true),(t,'T144 synthetic technician','technician',true,true)
  on conflict(id)do update set name=excluded.name,role=excluded.role,is_active=true,is_test=true;
 insert into public.customer_profiles(user_id)values(c)on conflict(user_id)do nothing;
 insert into public.technician_profiles(user_id,approval_status,is_available)values(t,'approved',true)
  on conflict(user_id)do update set approval_status='approved',is_available=true;
 insert into public.customer_addresses(id,customer_id,label,address_line,city_id,district_id,is_default,profile_slot)
  select a,c,'Adres 1','T144 isolated',x.id,d.id,true,1 from public.cities x join public.districts d on d.city_id=x.id order by x.id,d.id limit 1;
 created:=public.create_iyzico_payment_pending_service_request_v3(c,'painting',a,'T144 legacy request','T144 legacy PRE_AUTH',
  't144:local','t144:'||p_label,'{"schemaVersion":"1","category":"painting"}','immediate',null,'TRY',2000,0,2000,'{}','t144:'||p_label||':intent');
 authorize_id:='t144-auth-'||replace(gen_random_uuid()::text,'-','');
 insert into public.finance_iyzico_operations(intent_id,service_request_id,customer_id,operation,operation_id,business_operation_key,conversation_id,fingerprint,state,amount,currency,basket_id,payment_id,payment_transaction_id,provider_phase,signature_verified,lease_expires_at)
 values((created->>'paymentIntentId')::uuid,(created->>'id')::uuid,c,'authorize',authorize_id,authorize_id,authorize_id,repeat('a',64),'succeeded',2000,'TRY',created->>'id','t144-payment-'||(created->>'id'),'t144-item-'||(created->>'id'),'PRE_AUTH',true,clock_timestamp());
 perform public.finance_apply_iyzico_operation((created->>'paymentIntentId')::uuid,authorize_id);
 perform public.finance_release_iyzico_sandbox_request((created->>'id')::uuid,authorize_id);
 select id into v_dispatch_id from public.service_dispatches where service_request_id=(created->>'id')::uuid and status='broadcasting'limit 1;
 select technician_id into t from public.service_dispatch_candidates where dispatch_id=v_dispatch_id and status='offered'order by offered_at,id limit 1;
 job_id:=public.accept_service_dispatch(v_dispatch_id,t,'t144:'||p_label||':accept');
 insert into public.service_appointments(job_id,starts_at,status)values(job_id,clock_timestamp()+interval'1 hour','confirmed');
 insert into t143_fixture(label,customer_id,technician_id,request_id,job_id,initial_intent_id)
 values(p_label,c,t,(created->>'id')::uuid,job_id,(created->>'paymentIntentId')::uuid);
end$$;

-- Completion as the product performs it: technician report, versioned customer "yes", prepare.
create function pg_temp.t144_complete(p_label text,p_start boolean default true)returns uuid language plpgsql as $$
declare f t143_fixture%rowtype;tech uuid;
begin
 select * into f from t143_fixture where label=p_label;
 select technician_id into tech from public.service_jobs where id=f.job_id;
 if p_start and(select status from public.service_jobs where id=f.job_id)='assigned'then
  update public.service_jobs set status='in_progress',started_at=clock_timestamp()where id=f.job_id;end if;
 perform public.complete_service_job(f.job_id,tech);
 perform public.t100_answer_completion(f.job_id,f.customer_id,'yes',public.t100_completion_version(f.job_id));
 return public.t100_prepare_finalization(f.job_id);
end$$;

-- Unknown direct charge with a later signed retrieve result (read-only provider evidence).
create function pg_temp.t144_retrieve_evidence(p_label text,p_outcome text,p_amount numeric default 500)returns text language plpgsql as $$
declare f t143_fixture%rowtype;o public.finance_iyzico_operations%rowtype;ev text:='t144-retrieve-'||replace(gen_random_uuid()::text,'-','');
begin
 select * into f from t143_fixture where label=p_label;
 select * into o from public.finance_iyzico_operations where intent_id=f.additional_intent_id and operation='direct_charge';
 insert into public.finance_iyzico_operations(intent_id,service_request_id,customer_id,operation,operation_id,business_operation_key,conversation_id,fingerprint,state,amount,currency,basket_id,payment_id,payment_transaction_id,payment_conversation_id,provider_phase,signature_verified,error_code,lease_expires_at)
 values(f.additional_intent_id,f.request_id,f.customer_id,'retrieve',ev,ev,ev,repeat('7',64),p_outcome,p_amount,'TRY',o.basket_id,
  case when p_outcome='succeeded'then't144-late-payment-'||f.case_id::text end,case when p_outcome='succeeded'then't144-late-item-'||f.case_id::text end,
  o.conversation_id,case when p_outcome='succeeded'then'AUTH'end,true,case when p_outcome='declined'then'provider_card_declined'end,clock_timestamp());
 return ev;
end$$;

create function pg_temp.t144_issue_count(p_intent uuid,p_code text)returns integer language sql as $$
 select count(*)::integer from public.finance_reconciliation_issues where intent_id=p_intent and code=p_code and status='open'$$;

select pg_temp.t143_make_fixture('a12-e2e',true);
select pg_temp.t143_make_fixture('f1-late',true);
select pg_temp.t143_make_fixture('f1-late-decl',true);
select pg_temp.t143_make_fixture('f1-inflight',true);
select pg_temp.t143_make_fixture('f2-drift',true);
select pg_temp.t144_make_legacy('legacy-pre');
select pg_temp.t143_capture_initial(label)from t143_fixture where label in('a12-e2e','f1-late','f1-late-decl','f1-inflight','f2-drift');
select pg_temp.t143_direct('a12-e2e','succeeded');
select pg_temp.t143_direct('f2-drift','succeeded');
select pg_temp.t143_direct('f1-late','unknown');
select pg_temp.t143_direct('f1-late-decl','unknown');

-- A12 (T144): the real 70/30 split, produced by the product completion/finalization chain.
do $test$
declare f t143_fixture%rowtype;fid uuid;again uuid;s public.t100_distribution_simulations%rowtype;init_op text;add_op text;
begin
 select * into f from t143_fixture where label='a12-e2e';
 if not(public.t103_funding_state(f.request_id,f.customer_id)->>'fullySecured')::boolean then raise exception 'A12 verified T143 funding not recognised';end if;
 fid:=pg_temp.t144_complete('a12-e2e');
 select action_operation_id,additional_operation_id into init_op,add_op from public.t142_additional_cost_cases where id=f.case_id;
 if(select state from public.t100_finalizations where id=fid)<>'verified'
  or(select amount from public.t100_finalizations where id=fid)<>2500
  or(select status from public.service_jobs where id=f.job_id)<>'completed'
 then raise exception 'A12 finalization did not complete';end if;
 if(select count(*)from public.t103_finance_parts where finalization_id=fid and state='verified'and operation='capture')<>2
  or not exists(select 1 from public.t103_finance_parts where finalization_id=fid and intent_id=f.initial_intent_id and provider_operation_id=init_op and amount=2000)
  or not exists(select 1 from public.t103_finance_parts where finalization_id=fid and intent_id=f.additional_intent_id and provider_operation_id=add_op and amount=500)
 then raise exception 'A12 parts were not settled from the two verified captures';end if;
 if exists(select 1 from public.finance_iyzico_operations where service_request_id=f.request_id and operation='capture'and operation_id<>init_op)
  or(select count(*)from public.finance_transactions where service_request_id=f.request_id and operation='capture'and status='succeeded')<>2
 then raise exception 'A12 a second provider capture or ledger capture was created';end if;
 select * into s from public.t100_distribution_simulations where finalization_id=fid;
 if s.total_minor<>250000 or s.technician_minor<>175000 or s.platform_minor<>75000 or s.purpose<>'service'
  or s.technician_minor+s.platform_minor<>s.total_minor or s.technician_id is distinct from(select technician_id from public.service_jobs where id=f.job_id)
 then raise exception 'A12 70/30 distribution mismatch: %',to_jsonb(s);end if;
 again:=public.t100_prepare_finalization(f.job_id);
 if again<>fid or(select count(*)from public.t100_distribution_simulations where service_request_id=f.request_id)<>1 then raise exception 'A12 finalization not idempotent';end if;
 begin
  insert into public.t100_distribution_simulations(finalization_id,service_request_id,technician_id,total_minor,technician_minor,platform_minor,purpose)
  values(fid,f.request_id,s.technician_id,250001,175000,75001,'service');
  raise exception 'A12 wrong split accepted';
 exception when others then if sqlerrm not like'%violates%'then raise;end if;end;
end$test$;

-- F1: reported outcomes never contradict the locked provider journal.
do $test$
declare f t143_fixture%rowtype;op text;r text;ev_before integer;
begin
 select * into f from t143_fixture where label='success';op:=(select additional_operation_id from public.t142_additional_cost_cases where id=f.case_id);
 -- F1-01 replay of a verified success is idempotent
 ev_before:=(select count(*)from public.operational_events where service_request_id=f.request_id);
 r:=public.t143_record_direct_charge_outcome(f.additional_intent_id,op,'succeeded');
 if r<>'ready_to_continue'or(select count(*)from public.operational_events where service_request_id=f.request_id)<>ev_before then raise exception 'F1-01 success replay not idempotent';end if;
 -- F1-02/03 a signed, applied success with work already in progress cannot be reported declined/unknown
 if(select status from public.service_jobs where id=f.job_id)<>'in_progress'then raise exception 'F1 precondition: job in progress';end if;
 r:=public.t143_record_direct_charge_outcome(f.additional_intent_id,op,'declined');
 r:=public.t143_record_direct_charge_outcome(f.additional_intent_id,op,'unknown');
 if(select state from public.t142_additional_cost_cases where id=f.case_id)<>'ready_to_continue'or r<>'ready_to_continue'
  or(select status from public.finance_payment_intents where id=f.additional_intent_id)<>'captured'
  or pg_temp.t144_issue_count(f.initial_intent_id,'t143_initial_capture_refund_review')<>0
  or pg_temp.t144_issue_count(f.additional_intent_id,'t144_direct_charge_outcome_mismatch')<>1
  or not exists(select 1 from public.operational_events where service_request_id=f.request_id and event_type='additional_cost.direct_payment_outcome_mismatch')
 then raise exception 'F1-02/03 contradicting report changed verified success';end if;
end$test$;

do $test$
declare f t143_fixture%rowtype;op text:='t144-inflight-'||replace(gen_random_uuid()::text,'-','');r text;
begin
 select * into f from t143_fixture where label='f1-inflight';
 perform public.t143_authorize_additional_payment(f.additional_intent_id,f.customer_id,op);
 perform public.finance_iyzico_claim_operation(f.additional_intent_id,f.request_id,f.customer_id,null,'direct_charge',op,op,op,repeat('6',64),500,'TRY',f.request_id::text,null,null,null);
 -- F1-04 in-flight reported declined: no terminal state, no refund, mismatch recorded
 r:=public.t143_record_direct_charge_outcome(f.additional_intent_id,op,'declined');
 if r<>'awaiting_additional_payment'or(select state from public.t142_additional_cost_cases where id=f.case_id)<>'awaiting_additional_payment'
  or pg_temp.t144_issue_count(f.initial_intent_id,'t143_initial_capture_refund_review')<>0
  or pg_temp.t144_issue_count(f.additional_intent_id,'t144_direct_charge_outcome_mismatch')<>1
 then raise exception 'F1-04 in-flight charge became terminal';end if;
 -- F1-05 in-flight reported succeeded is not success
 r:=public.t143_record_direct_charge_outcome(f.additional_intent_id,op,'succeeded');
 if r<>'awaiting_additional_payment'then raise exception 'F1-05 in-flight charge reported as success';end if;
 -- F1-06 in-flight reported unknown parks the service without starting a refund
 r:=public.t143_record_direct_charge_outcome(f.additional_intent_id,op,'unknown');
 if r<>'additional_payment_unknown'or pg_temp.t144_issue_count(f.initial_intent_id,'t144_direct_charge_unresolved')<>1
  or pg_temp.t144_issue_count(f.initial_intent_id,'t143_initial_capture_refund_review')<>0
 then raise exception 'F1-06 unresolved charge handling';end if;
 begin update public.service_jobs set status='in_progress',started_at=clock_timestamp()where id=f.job_id;raise exception 'F1-06 service advanced';
 exception when others then if sqlerrm not like'%T143 additional cost finance pauses service progress%'
  and sqlerrm not like'%Two verified T143 captures and matching finance scope required%'then raise;end if;end;
end$test$;

do $test$
declare f t143_fixture%rowtype;op text;ev text;r text;rev integer;
begin
 select * into f from t143_fixture where label='f1-late';op:=(select additional_operation_id from public.t142_additional_cost_cases where id=f.case_id);
 -- F1-07 unknown reported declined without evidence is refused as a mismatch
 r:=public.t143_record_direct_charge_outcome(f.additional_intent_id,op,'declined');
 if r<>'additional_payment_unknown'or pg_temp.t144_issue_count(f.initial_intent_id,'t143_initial_capture_refund_review')<>0 then raise exception 'F1-07 unknown became declined';end if;
 -- F1-08 nothing can be applied before evidence exists
 begin perform public.finance_apply_iyzico_operation(f.additional_intent_id,op);raise exception 'F1-08 unresolved charge applied';
 exception when others then if sqlerrm not like'%T143 verified direct charge required%'then raise;end if;end;
 -- F1-09 mismatching evidence cannot resolve the charge
 ev:=pg_temp.t144_retrieve_evidence('f1-late','succeeded',499);
 select revision into rev from public.finance_iyzico_operations where operation_id=op;
 begin perform public.finance_iyzico_resolve_unknown(op,rev,ev,'succeeded');raise exception 'F1-09 mismatching evidence accepted';
 exception when others then if sqlerrm not like'%T143 direct charge evidence mismatch%'then raise;end if;end;
 -- F1-10 a late signed success reaches the ledger and releases the service exactly once
 ev:=pg_temp.t144_retrieve_evidence('f1-late','succeeded');
 perform public.finance_iyzico_resolve_unknown(op,rev,ev,'succeeded');
 perform public.finance_apply_iyzico_operation(f.additional_intent_id,op);
 perform public.finance_apply_iyzico_operation(f.additional_intent_id,op);
 r:=public.t143_record_direct_charge_outcome(f.additional_intent_id,op,'succeeded');
 r:=public.t143_record_direct_charge_outcome(f.additional_intent_id,op,'succeeded');
 if r<>'ready_to_continue'or(select status from public.finance_payment_intents where id=f.additional_intent_id)<>'captured'
  or(select count(*)from public.finance_transactions where intent_id=f.additional_intent_id and operation='capture'and status='succeeded')<>1
  or(select count(*)from public.finance_ledger_entries where intent_id=f.additional_intent_id)<>2
  or pg_temp.t144_issue_count(f.initial_intent_id,'t144_direct_charge_unresolved')<>0
  or not exists(select 1 from public.finance_reconciliation_issues where intent_id=f.initial_intent_id and code='t144_direct_charge_unresolved'and status='resolved')
  or pg_temp.t144_issue_count(f.initial_intent_id,'t143_initial_capture_refund_review')<>0
  or not(public.t103_funding_state(f.request_id,f.customer_id)->>'fullySecured')::boolean
 then raise exception 'F1-10 late success not settled';end if;
 -- F1-11 a late contradicting callback cannot undo it
 r:=public.t143_record_direct_charge_outcome(f.additional_intent_id,op,'declined');
 if r<>'ready_to_continue'then raise exception 'F1-11 late callback regressed state';end if;
end$test$;

do $test$
declare f t143_fixture%rowtype;op text;ev text;r text;rev integer;
begin
 select * into f from t143_fixture where label='f1-late-decl';op:=(select additional_operation_id from public.t142_additional_cost_cases where id=f.case_id);
 ev:=pg_temp.t144_retrieve_evidence('f1-late-decl','declined');
 select revision into rev from public.finance_iyzico_operations where operation_id=op;
 perform public.finance_iyzico_resolve_unknown(op,rev,ev,'declined');
 -- F1-12 a decline is only recorded after it is in the ledger
 begin perform public.t143_record_direct_charge_outcome(f.additional_intent_id,op,'declined');raise exception 'F1-12 unapplied decline recorded';
 exception when others then if sqlerrm not like'%T144 signed decline must be applied first%'then raise;end if;end;
 perform public.finance_apply_iyzico_operation(f.additional_intent_id,op);
 r:=public.t143_record_direct_charge_outcome(f.additional_intent_id,op,'declined');
 r:=public.t143_record_direct_charge_outcome(f.additional_intent_id,op,'declined');
 if r<>'additional_payment_failed'or pg_temp.t144_issue_count(f.initial_intent_id,'t143_initial_capture_refund_review')<>1
  or pg_temp.t144_issue_count(f.initial_intent_id,'t144_direct_charge_unresolved')<>0
 then raise exception 'F1-12 late signed decline handling';end if;
 -- F1-13 a signed decline cannot be reported as success
 r:=public.t143_record_direct_charge_outcome(f.additional_intent_id,op,'succeeded');
 if r<>'additional_payment_failed'or pg_temp.t144_issue_count(f.additional_intent_id,'t144_direct_charge_outcome_mismatch')<>1 then raise exception 'F1-13 declined became success';end if;
 -- F1-14 identity mismatches still raise
 begin perform public.t143_record_direct_charge_outcome(f.additional_intent_id,'t144-not-the-operation','declined');raise exception 'F1-14 wrong operation accepted';
 exception when others then if sqlerrm not like'%T143 direct charge outcome mismatch%'then raise;end if;end;
 begin perform public.t143_record_direct_charge_outcome(f.additional_intent_id,op,'cancelled');raise exception 'F1-14 invalid outcome accepted';
 exception when others then if sqlerrm not like'%T143 direct charge outcome mismatch%'then raise;end if;end;
end$test$;

do $test$
declare f t143_fixture%rowtype;op text;ev text;r text;rev integer;
begin
 -- F1-15 an incomplete 3DS charge that later succeeds is settled, not stuck
 select * into f from t143_fixture where label='threeds';op:=(select additional_operation_id from public.t142_additional_cost_cases where id=f.case_id);
 ev:=pg_temp.t144_retrieve_evidence('threeds','succeeded');
 select revision into rev from public.finance_iyzico_operations where operation_id=op;
 perform public.finance_iyzico_resolve_unknown(op,rev,ev,'succeeded');
 perform public.finance_apply_iyzico_operation(f.additional_intent_id,op);
 r:=public.t143_record_direct_charge_outcome(f.additional_intent_id,op,'succeeded');
 if r<>'ready_to_continue'then raise exception 'F1-15 3DS late success not settled';end if;
end$test$;

-- F2: funding and finalization gates.
do $test$
declare f t143_fixture%rowtype;g t143_fixture%rowtype;base jsonb;now_ jsonb;fid uuid;
begin
 -- F2-01 unresolved / declined direct charges are never funding
 select * into f from t143_fixture where label='unknown';
 if(public.t103_funding_state(f.request_id,f.customer_id)->>'fullySecured')::boolean
  or not exists(select 1 from jsonb_array_elements(public.t103_funding_state(f.request_id,f.customer_id)->'parts')p where p->>'purpose'='additional'and(p->>'uncertain')::boolean)
 then raise exception 'F2-01 unknown direct charge counted as funding';end if;
 select * into f from t143_fixture where label='failed';
 if(public.t103_funding_state(f.request_id,f.customer_id)->>'fullySecured')::boolean then raise exception 'F2-01 declined direct charge counted as funding';end if;
 -- F2-02 a declined case cannot be finalized
 begin fid:=pg_temp.t144_complete('failed',false);raise exception 'F2-02 declined case finalized';
 exception when others then if sqlerrm not like'%T102 approved price and authorization mismatch%'
  and sqlerrm not like'%T143 additional cost finance pauses service progress%'then raise;end if;end;
 begin perform public.t100_prepare_finalization(f.job_id);raise exception 'F2-02 declined case prepared';
 exception when others then if sqlerrm like'F2-02 %'then raise;end if;end;
 if exists(select 1 from public.t100_finalizations where service_request_id=f.request_id)then raise exception 'F2-02 finalization row left behind';end if;
 -- F2-03 legacy PRE_AUTH requests: funding unchanged, finalization still needs a provider capture
 select * into g from t143_fixture where label='legacy-pre';
 base:=t100_private.pre_t144_funding_state(g.request_id,g.customer_id);now_:=public.t103_funding_state(g.request_id,g.customer_id);
 if base is distinct from now_ or not(now_->>'fullySecured')::boolean then raise exception 'F2-03 legacy funding changed';end if;
 fid:=pg_temp.t144_complete('legacy-pre');
 if(select state from public.t100_finalizations where id=fid)<>'pending'or(select multi_payment from public.t100_finalizations where id=fid)
  or exists(select 1 from public.t100_distribution_simulations where finalization_id=fid)
  or t100_private.t144_settle_t143_parts(fid)<>'not_applicable'
 then raise exception 'F2-03 legacy finalization was shortcut';end if;
 -- F2-04 ledger drift on a verified T143 request blocks finalization
 select * into f from t143_fixture where label='f2-drift';
 perform set_config('session_replication_role','replica',true);
 delete from public.finance_transactions where intent_id=f.additional_intent_id and operation='capture';
 perform set_config('session_replication_role','origin',true);
 if(public.t103_funding_state(f.request_id,f.customer_id)->>'fullySecured')::boolean then raise exception 'F2-04 drifted funding counted';end if;
 -- The earliest guard wins: completion itself is refused once the T143 evidence no longer verifies.
 begin fid:=pg_temp.t144_complete('f2-drift',false);raise exception 'F2-04 drifted request finalized';
 exception when others then if sqlerrm not like'%T102 approved price and authorization mismatch%'
  and sqlerrm not like'%T143 additional cost finance pauses service progress%'then raise;end if;end;
 if exists(select 1 from public.t100_finalizations where service_request_id=f.request_id)
  or exists(select 1 from public.t100_completion_reports where service_request_id=f.request_id)
 then raise exception 'F2-04 drifted request left completion/finalization rows';end if;
 -- Direct wrapper check: prepare on the drifted request is refused as well.
 begin perform public.t100_prepare_finalization(f.job_id);raise exception 'F2-04 drifted request prepared';
 exception when others then if sqlerrm like'F2-04 %'then raise;end if;end;
end$test$;

-- Immutable finance records and ACL for every T144 entry point.
do $test$
declare f t143_fixture%rowtype;
begin
 select * into f from t143_fixture where label='a12-e2e';
 begin update public.finance_transactions set amount=amount+1 where intent_id=f.additional_intent_id;raise exception 'IMM finance transaction mutated';
 exception when others then if sqlerrm like'IMM %'then raise;end if;end;
 begin delete from public.finance_ledger_entries where intent_id=f.additional_intent_id;raise exception 'IMM ledger deleted';
 exception when others then if sqlerrm like'IMM %'then raise;end if;end;
 if exists(select 1 from unnest(array['anon','authenticated'])r(role) cross join unnest(array[
   'public.t143_record_direct_charge_outcome(uuid,text,text)','public.finance_apply_iyzico_operation(uuid,text)',
   'public.t103_funding_state(uuid,uuid)','public.t100_prepare_finalization(uuid)'])fn(sig)
   where has_function_privilege(r.role,fn.sig,'EXECUTE'))
  or exists(select 1 from pg_proc p where p.pronamespace='t100_private'::regnamespace
   and(has_function_privilege('service_role',p.oid,'EXECUTE')or has_function_privilege('authenticated',p.oid,'EXECUTE')or has_function_privilege('anon',p.oid,'EXECUTE')))
  or not has_function_privilege('service_role','public.t100_prepare_finalization(uuid)','EXECUTE')
  or has_table_privilege('authenticated','public.t100_distribution_simulations','SELECT')
 then raise exception 'ACL T144 exposure';end if;
end$test$;


-- =====================================================================================
-- T145 sections (P1-B late signed decline, P1-C capture fence, P2 review hygiene)
-- =====================================================================================
create function pg_temp.t145_issue(p_intent uuid,p_code text,p_status text default 'open')returns integer language sql as $$
 select count(*)::integer from public.finance_reconciliation_issues where intent_id=p_intent and code=p_code and status=p_status$$;

-- Unknown direct charge as the app produces it: claim, unknown finalize, manual review, unknown record.
create function pg_temp.t145_app_unknown(p_label text)returns text language plpgsql as $$
declare f t143_fixture%rowtype;op text;
begin
 op:=pg_temp.t143_direct(p_label,'unknown');
 select * into f from t143_fixture where label=p_label;
 perform public.finance_iyzico_mark_manual_review(f.additional_intent_id,'iyzico_direct_charge_unknown','{"source":"t145"}');
 if(select status from public.finance_payment_intents where id=f.additional_intent_id)<>'requires_review'then raise exception 'T145 setup: requires_review expected';end if;
 return op;
end$$;

select pg_temp.t143_make_fixture('t145-decl',true);
select pg_temp.t143_make_fixture('t145-succ',true);
select pg_temp.t143_make_fixture('t145-bypass',true);
select pg_temp.t143_make_fixture('t145-drift',true);
select pg_temp.t143_make_fixture('t145-noevid',true);
select pg_temp.t143_capture_initial(label)from t143_fixture where label in('t145-decl','t145-succ','t145-bypass','t145-drift','t145-noevid');
select pg_temp.t143_direct('t145-bypass','succeeded');
select pg_temp.t143_direct('t145-drift','succeeded');

-- P1-B: late signed decline after requires_review
do $test$
declare f t143_fixture%rowtype;op text;ev text;rev integer;r text;
begin
 op:=pg_temp.t145_app_unknown('t145-decl');select * into f from t143_fixture where label='t145-decl';
 -- B-01 without signed evidence the parked intent cannot fail
 begin update public.finance_payment_intents set status='authorization_failed'where id=f.additional_intent_id;raise exception 'B-01 unsigned failure accepted';
 exception when others then if sqlerrm not like'%Invalid finance intent transition%'then raise;end if;end;
 r:=public.t143_record_direct_charge_outcome(f.additional_intent_id,op,'declined');
 if r<>'additional_payment_unknown'or pg_temp.t145_issue(f.initial_intent_id,'t143_initial_capture_refund_review')<>0 then raise exception 'B-01 unknown became declined';end if;
 -- B-02 signed decline evidence resolves, applies and fails the case
 ev:=pg_temp.t144_retrieve_evidence('t145-decl','declined');
 select revision into rev from public.finance_iyzico_operations where operation_id=op;
 perform public.finance_iyzico_resolve_unknown(op,rev,ev,'declined');
 perform public.finance_apply_iyzico_operation(f.additional_intent_id,op);
 perform public.finance_apply_iyzico_operation(f.additional_intent_id,op);
 r:=public.t143_record_direct_charge_outcome(f.additional_intent_id,op,'declined');
 r:=public.t143_record_direct_charge_outcome(f.additional_intent_id,op,'declined');
 if r<>'additional_payment_failed'
  or(select status from public.finance_payment_intents where id=f.additional_intent_id)<>'authorization_failed'
  or(select count(*)from public.finance_transactions where intent_id=f.additional_intent_id and status='failed')<>1
  or(select count(*)from public.finance_transactions where intent_id=f.additional_intent_id and status='succeeded')<>0
  or pg_temp.t145_issue(f.initial_intent_id,'t143_initial_capture_refund_review')<>1
  or pg_temp.t145_issue(f.additional_intent_id,'iyzico_direct_charge_unknown')<>0
  or pg_temp.t145_issue(f.additional_intent_id,'iyzico_direct_charge_unknown','resolved')<>1
 then raise exception 'B-02 late signed decline not settled exactly once';end if;
 -- B-03 service stays stopped
 begin update public.service_jobs set status='in_progress',started_at=clock_timestamp()where id=f.job_id;raise exception 'B-03 service advanced';
 exception when others then if sqlerrm like'B-03 %'then raise;end if;end;
 -- B-04 a late success claim for the declined charge cannot revive it
 r:=public.t143_record_direct_charge_outcome(f.additional_intent_id,op,'succeeded');
 if r<>'additional_payment_failed'then raise exception 'B-04 declined revived';end if;
end$test$;

-- P1-A (SQL side): late signed success after requires_review closes stale review issues
do $test$
declare f t143_fixture%rowtype;op text;ev text;rev integer;r text;
begin
 op:=pg_temp.t145_app_unknown('t145-succ');select * into f from t143_fixture where label='t145-succ';
 -- An earlier read-only lookup that itself timed out (stays unknown forever) must not block settlement.
 insert into public.finance_iyzico_operations(intent_id,service_request_id,customer_id,operation,operation_id,business_operation_key,conversation_id,fingerprint,state,amount,currency,basket_id,payment_conversation_id,signature_verified,error_code,lease_expires_at)
 select f.additional_intent_id,f.request_id,f.customer_id,'retrieve',x,x,x,repeat('6',64),'unknown',500,'TRY',o.basket_id,o.conversation_id,false,'iyzico_transport_unknown',clock_timestamp()
 from(select 't145-timeout-lookup-'||replace(gen_random_uuid()::text,'-','')x)k,public.finance_iyzico_operations o where o.operation_id=op;
 ev:=pg_temp.t144_retrieve_evidence('t145-succ','succeeded');
 select revision into rev from public.finance_iyzico_operations where operation_id=op;
 perform public.finance_iyzico_resolve_unknown(op,rev,ev,'succeeded');
 perform public.finance_apply_iyzico_operation(f.additional_intent_id,op);
 r:=public.t143_record_direct_charge_outcome(f.additional_intent_id,op,'succeeded');
 if r<>'ready_to_continue'or(select status from public.finance_payment_intents where id=f.additional_intent_id)<>'captured'
  or pg_temp.t145_issue(f.additional_intent_id,'iyzico_direct_charge_unknown')<>0
  or pg_temp.t145_issue(f.initial_intent_id,'t144_direct_charge_unresolved')<>0
  or(select count(*)from public.finance_ledger_entries where intent_id=f.additional_intent_id)<>2
 then raise exception 'A-01 late success / issue closure';end if;
 -- B-05 a captured intent can never be failed
 begin update public.finance_payment_intents set status='authorization_failed'where id=f.additional_intent_id;raise exception 'B-05 captured intent failed';
 exception when others then if sqlerrm like'B-05 %'then raise;end if;end;
 begin update public.finance_payment_intents set status='requires_review'where id=f.additional_intent_id;raise exception 'B-05 captured intent parked';
 exception when others then if sqlerrm like'B-05 %'then raise;end if;end;
end$test$;

-- P2: manual review on captured money records an issue without breaking the invariant
do $test$
declare f t143_fixture%rowtype;r jsonb;
begin
 select * into f from t143_fixture where label='t145-bypass';
 r:=public.finance_iyzico_mark_manual_review(f.initial_intent_id,'iyzico_capture_review_t145','{"source":"t145"}');
 if(r->>'manualReviewRequired')::boolean is not true or r->>'intentStatus'<>'captured'
  or pg_temp.t145_issue(f.initial_intent_id,'iyzico_capture_review_t145')<>1
  or(select status from public.finance_payment_intents where id=f.initial_intent_id)<>'captured'
 then raise exception 'R-01 captured review: %',r;end if;
 update public.finance_reconciliation_issues set status='resolved',resolved_at=clock_timestamp()where intent_id=f.initial_intent_id and code='iyzico_capture_review_t145';
end$test$;

-- P1-C (b): provider-operation fence
do $test$
declare f t143_fixture%rowtype;op text;r jsonb;init_op text;
begin
 select * into f from t143_fixture where label='t145-bypass';
 select action_operation_id into init_op from public.t142_additional_cost_cases where id=f.case_id;
 op:='t145-recapture-'||replace(gen_random_uuid()::text,'-','');
 begin
  perform public.finance_iyzico_claim_operation(f.initial_intent_id,f.request_id,f.customer_id,f.job_id,'capture',op,op,op,repeat('d',64),2000,'TRY',f.request_id::text,
   (select provider_reference from public.finance_payment_intents where id=f.initial_intent_id),null,null);
  raise exception 'C-01 second capture claim accepted';
 exception when others then if sqlerrm not like'%T145 provider charge refused: intent already captured%'then raise;end if;end;
 begin
  perform public.finance_iyzico_claim_operation(f.additional_intent_id,f.request_id,f.customer_id,f.job_id,'capture',op,op,op,repeat('d',64),500,'TRY',f.request_id::text,
   (select provider_reference from public.finance_payment_intents where id=f.additional_intent_id),null,null);
  raise exception 'C-02 capture of a direct charge accepted';
 exception when others then if sqlerrm not like'%T145 provider charge refused: intent already captured%'then raise;end if;end;
 begin
  perform public.finance_iyzico_claim_operation(f.additional_intent_id,f.request_id,f.customer_id,null,'direct_charge',op,op,op,repeat('d',64),500,'TRY',f.request_id::text,null,null,null);
  raise exception 'C-03 second direct charge accepted';
 exception when others then if sqlerrm not like'%T145 provider charge refused: intent already captured%'then raise;end if;end;
 if exists(select 1 from public.finance_iyzico_operations where operation_id=op)then raise exception 'C-01 refused claim left a row';end if;
end$test$;

-- P1-C (a): finalization whose T144 settlement step was skipped
do $test$
declare f t143_fixture%rowtype;tech uuid;fid uuid;claim jsonb;part record;r jsonb;s public.t100_distribution_simulations%rowtype;
begin
 select * into f from t143_fixture where label='t145-bypass';
 select technician_id into tech from public.service_jobs where id=f.job_id;
 update public.service_jobs set status='in_progress',started_at=clock_timestamp()where id=f.job_id;
 perform public.complete_service_job(f.job_id,tech);
 perform public.t100_answer_completion(f.job_id,f.customer_id,'yes',public.t100_completion_version(f.job_id));
 fid:=t100_private.pre_t144_prepare(f.job_id);
 if(select count(*)from public.t103_finance_parts where finalization_id=fid and state='pending'and operation='capture')<>2 then raise exception 'C-04 setup: pending capture parts expected';end if;
 claim:=public.t100_claim_finalization(fid);
 for part in select id from public.t103_finance_parts where finalization_id=fid order by amount desc loop
  r:=public.t103_claim_part(part.id,(claim->>'reservation')::uuid);
  if(r->>'claimed')::boolean or r->>'state'<>'verified'or(r->>'settledFromEvidence')::boolean is not true then raise exception 'C-04 captured part handed to provider: %',r;end if;
 end loop;
 if(select state from public.t100_finalizations where id=fid)<>'verified'
  or exists(select 1 from public.finance_iyzico_operations where service_request_id=f.request_id and operation='capture'and operation_id<>(select action_operation_id from public.t142_additional_cost_cases where id=f.case_id))
  or(select count(*)from public.finance_transactions where service_request_id=f.request_id and operation='capture'and status='succeeded')<>2
 then raise exception 'C-04 finalization not settled from evidence';end if;
 select * into s from public.t100_distribution_simulations where finalization_id=fid;
 if s.total_minor<>250000 or s.technician_minor<>175000 or s.platform_minor<>75000 then raise exception 'C-04 70/30 mismatch';end if;
end$test$;

do $test$
declare f t143_fixture%rowtype;tech uuid;fid uuid;claim jsonb;part record;r jsonb;
begin
 -- C-05 evidence no longer provable (ledger drift) after the parent exists: blocked, never captured
 select * into f from t143_fixture where label='t145-drift';
 select technician_id into tech from public.service_jobs where id=f.job_id;
 update public.service_jobs set status='in_progress',started_at=clock_timestamp()where id=f.job_id;
 perform public.complete_service_job(f.job_id,tech);
 perform public.t100_answer_completion(f.job_id,f.customer_id,'yes',public.t100_completion_version(f.job_id));
 fid:=t100_private.pre_t144_prepare(f.job_id);
 perform set_config('session_replication_role','replica',true);
 delete from public.finance_transactions where intent_id=f.additional_intent_id and operation='capture';
 perform set_config('session_replication_role','origin',true);
 claim:=public.t100_claim_finalization(fid);
 for part in select id from public.t103_finance_parts where finalization_id=fid order by amount asc loop
  r:=public.t103_claim_part(part.id,(claim->>'reservation')::uuid);
  if(r->>'claimed')::boolean then raise exception 'C-05 drifted part handed to provider: %',r;end if;
  exit when r->>'state'='blocked';
 end loop;
 if r->>'state'<>'blocked'or(select state from public.t100_finalizations where id=fid)<>'blocked'
  or pg_temp.t145_issue(f.additional_intent_id,'t145_captured_part_blocked')<>1
  or exists(select 1 from public.t100_distribution_simulations where finalization_id=fid)
 then raise exception 'C-05 drift not blocked: %',r;end if;
end$test$;

-- C-06 legacy PRE_AUTH: capture claim on an authorized intent is unchanged
do $test$
declare g t143_fixture%rowtype;tech uuid;fid uuid;claim jsonb;op text;pc jsonb;
begin
 select * into g from t143_fixture where label='legacy-pre';
 select id into fid from public.t100_finalizations where service_request_id=g.request_id and state='pending';
 if fid is null then raise exception 'C-06 setup: pending legacy finalization expected from F2-03';end if;
 claim:=public.t100_claim_finalization(fid);
 if(claim->>'claimed')::boolean is not true or claim->>'intentStatus'<>'authorized'then raise exception 'C-06 legacy claim: %',claim;end if;
 op:='t145-legacy-capture-'||replace(gen_random_uuid()::text,'-','');
 perform public.t100_bind_finance_operation(fid,(claim->>'reservation')::uuid,op);
 pc:=public.finance_iyzico_claim_operation(g.initial_intent_id,g.request_id,g.customer_id,g.job_id,'capture',op,op,op,repeat('e',64),2000,'TRY',g.request_id::text,
  (select provider_reference from public.finance_payment_intents where id=g.initial_intent_id),null,null);
 if pc->>'kind'<>'claimed'then raise exception 'C-06 legacy capture refused: %',pc;end if;
end$test$;

-- ACL for T145 entry points and helpers
do $test$
begin
 if exists(select 1 from unnest(array['anon','authenticated'])r(role) cross join unnest(array[
   'public.finance_iyzico_mark_manual_review(uuid,text,jsonb)','public.t143_record_direct_charge_outcome(uuid,text,text)','public.t103_claim_part(uuid,uuid)',
   'public.finance_iyzico_claim_operation(uuid,uuid,uuid,uuid,text,text,text,text,text,numeric,text,text,text,text,text)'])fn(sig)
   where has_function_privilege(r.role,fn.sig,'EXECUTE'))
  or exists(select 1 from pg_proc p where p.pronamespace='t100_private'::regnamespace
   and(has_function_privilege('service_role',p.oid,'EXECUTE')or has_function_privilege('authenticated',p.oid,'EXECUTE')))
  or not has_function_privilege('service_role','public.t103_claim_part(uuid,uuid)','EXECUTE')
 then raise exception 'ACL T145 exposure';end if;
end$test$;
select 'T145_SQL_REGRESSION_PASS' as result;
rollback;
