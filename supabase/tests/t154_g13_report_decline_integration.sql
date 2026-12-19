-- T154 G13 §5 — report-verified 10051 decline for additional direct charges. Disposable, network-less replica ONLY.
-- Run as supabase_admin after 20261223200000: psql -v t154_disposable=network-none-replica -f <this file>. One transaction, rolled back.
-- Fixture helpers are copied from t154_g1_c06_additional_payment_attempts_integration.sql (themselves the T143 suite's own).
\set ON_ERROR_STOP on
select set_config('t154.disposable',:'t154_disposable',false);
do $$ begin
  if current_setting('t154.disposable')<>'network-none-replica' or inet_server_addr() is not null
  then raise exception 'refusing: not a disposable network-less replica'; end if;
end $$;
begin;
create function pg_temp.ok(b boolean,m text)returns void language plpgsql as $$begin if not coalesce(b,false) then raise exception 'G13R FAIL: %',m; end if; raise notice 'G13R OK: %',m; end$$;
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
 -- Current schema starts a category as pending; approve it for this synthetic technician only.
 update public.technician_service_categories set approval_status='approved' where technician_id=t;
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

create function pg_temp.attempt(p_label text,p_outcome text)returns text language plpgsql as $$
begin return pg_temp.t143_direct(p_label,p_outcome,case when p_outcome='declined'then '10051' end);end$$;
create function pg_temp.st(p_label text)returns text language sql as $$
 select c.state from public.t142_additional_cost_cases c join t143_fixture f on f.case_id=c.id where f.label=p_label$$;
create function pg_temp.ops(p_label text)returns bigint language sql as $$
 select count(*) from public.finance_iyzico_operations o join t143_fixture f on f.additional_intent_id=o.intent_id
 where f.label=p_label and o.operation='direct_charge'$$;


-- One attempt that ends exactly like iyzico's unsigned failure: finalize unknown with the provider code, record unknown.
create function pg_temp.unsigned(p_label text,p_code text)returns text language sql as $$select pg_temp.t143_direct(p_label,'unknown',p_code)$$;
create function pg_temp.ev(p_label text,p_op text,p_over jsonb default '{}')returns jsonb language sql as $$
 select jsonb_build_object('conversationId',o.conversation_id,'providerPaymentId',(39000000+(random()*900000)::int)::text,
  'amountMinor',round(o.amount*100)::text,'currency','TRY','paymentStatus','0','directErrorCode','10051',
  'transactionDates',jsonb_build_array(to_char(current_date,'YYYY-MM-DD')),'pages','2',
  'evidenceLevel','direct_failure_10051_report_unsigned')||p_over
 from public.finance_iyzico_operations o where o.operation_id=p_op$$;
create function pg_temp.close(p_label text,p_op text,p_ev jsonb)returns text language sql as $$
 select public.t154_close_reported_decline((select additional_intent_id from t143_fixture where label=p_label),p_op,p_ev)$$;
create function pg_temp.ftx(p_label text)returns bigint language sql as $$
 select count(*) from public.finance_transactions t join t143_fixture f on f.additional_intent_id=t.intent_id where f.label=p_label$$;

-- The schema-only replica has no reference geography and may be in marketplace mode; inside this rolled-back
-- transaction seed one city/district and use the standard merchant model (the T143 fixture's technician has no sub-merchant).
update public.finance_runtime_config set merchant_model='standard' where id=1;
insert into public.cities(name,plate_code) select 'G13R Test Il',98 where not exists(select 1 from public.cities);
insert into public.districts(city_id,name) select id,'G13R Test Ilce' from public.cities where name='G13R Test Il' and not exists(select 1 from public.districts);
select pg_temp.t143_make_fixture('r-three',true);
select pg_temp.t143_make_fixture('r-neg',true);
select pg_temp.t143_make_fixture('r-success',true);
select pg_temp.t143_make_fixture('r-signed',true);
select pg_temp.t143_capture_initial('r-three');
select pg_temp.t143_capture_initial('r-neg');
select pg_temp.t143_capture_initial('r-success');
select pg_temp.t143_capture_initial('r-signed');

-- R1 attempt 1: unsigned 10051 stays unknown and blocks a new attempt until the report evidence is applied.
create temporary table r_ops(label text,n int,op text);
insert into r_ops select 'r-three',1,pg_temp.unsigned('r-three','10051');
select pg_temp.ok(pg_temp.st('r-three')='additional_payment_unknown','R1 unsigned 10051 holds the case as unknown');
select pg_temp.ok(pg_temp.err(format('select public.t143_authorize_additional_payment(%L,%L,%L)',
  (select additional_intent_id from t143_fixture where label='r-three'),(select customer_id from t143_fixture where label='r-three'),'r-three-early-op'))
  is not null,'R1 no second attempt before verification');
select pg_temp.ok(pg_temp.close('r-three',(select op from r_ops where label='r-three' and n=1),
  pg_temp.ev('r-three',(select op from r_ops where label='r-three' and n=1)))='report_declined','R1 dual evidence closes the attempt as report_declined');
select pg_temp.ok((select state='report_declined' and not signature_verified and error_code='10051' and payment_id is null
  from public.finance_iyzico_operations where operation_id=(select op from r_ops where label='r-three' and n=1)),'R1 signature_verified stays false');
select pg_temp.ok(pg_temp.st('r-three')='additional_payment_failed','R1 case waits for a customer retry');
select pg_temp.ok((select status='authorization_failed' and captured_amount=0 from public.finance_payment_intents i join t143_fixture f on f.additional_intent_id=i.id where f.label='r-three'),'R1 intent failed, nothing captured');
select pg_temp.ok(pg_temp.ftx('r-three')=1 and (select bool_and(status='failed' and amount=0) from public.finance_transactions t join t143_fixture f on f.additional_intent_id=t.intent_id where f.label='r-three'),'R1 one zero-amount failed transaction');
select pg_temp.ok((select count(*)=0 from public.finance_ledger_entries l join t143_fixture f on f.additional_intent_id=l.intent_id where f.label='r-three'),'R1 no ledger movement');
select pg_temp.ok((select count(*)=1 from t100_private.t154_direct_charge_decline_evidence e join t143_fixture f on f.additional_intent_id=e.intent_id where f.label='r-three'),'R1 evidence stored separately');
-- R2 replay: same evidence → same answer, nothing new; a different payment id is refused.
select pg_temp.ok(pg_temp.close('r-three',(select op from r_ops where label='r-three' and n=1),
  (select jsonb_build_object('conversationId',conversation_id,'providerPaymentId',provider_payment_id,'amountMinor',amount_minor::text)
   from t100_private.t154_direct_charge_decline_evidence where operation_id=(select op from r_ops where label='r-three' and n=1)))='report_declined'
  and pg_temp.ftx('r-three')=1,'R2 replay is idempotent');
select pg_temp.ok(pg_temp.err(format('select pg_temp.close(%L,%L,%L::jsonb)','r-three',(select op from r_ops where label='r-three' and n=1),
  pg_temp.ev('r-three',(select op from r_ops where label='r-three' and n=1),'{"providerPaymentId":"1"}'))) ~ 'replay mismatch','R2 conflicting replay refused');
-- R3 attempts 2 and 3 through the normal authority path; the fourth is refused before any claim.
insert into r_ops select 'r-three',2,pg_temp.unsigned('r-three','10051');
select pg_temp.ok(pg_temp.close('r-three',(select op from r_ops where label='r-three' and n=2),pg_temp.ev('r-three',(select op from r_ops where label='r-three' and n=2)))='report_declined','R3 attempt 2 closed');
insert into r_ops select 'r-three',3,pg_temp.unsigned('r-three','10051');
select pg_temp.ok(pg_temp.close('r-three',(select op from r_ops where label='r-three' and n=3),pg_temp.ev('r-three',(select op from r_ops where label='r-three' and n=3)))='report_declined','R3 attempt 3 closed');
select pg_temp.ok(pg_temp.ops('r-three')=3 and (select max(attempt_no)=3 from public.t143_additional_payment_authorities a join t143_fixture f on f.case_id=a.case_id where f.label='r-three'),'R3 three attempts, authorities 1..3');
select pg_temp.ok((select count(*)=1 from public.operational_events e join t143_fixture f on f.request_id=e.service_request_id
  where f.label='r-three' and e.event_type='additional_cost.direct_payment_attempts_exhausted'),'R3 exhaustion announced once');
select pg_temp.ok(pg_temp.err(format('select public.t143_authorize_additional_payment(%L,%L,%L)',
  (select additional_intent_id from t143_fixture where label='r-three'),(select customer_id from t143_fixture where label='r-three'),'r-three-fourth-op'))
  ~ 'attempt limit reached','R3 fourth authority refused');
select pg_temp.ok(pg_temp.err(format($q$select public.finance_iyzico_claim_operation(%L,%L,%L,null,'direct_charge','r-fourth-claim-op','r-fourth-claim-op','r-fourth-claim-op',repeat('d',64),500,'TRY',%L,null,null,null)$q$,
  (select additional_intent_id from t143_fixture where label='r-three'),(select request_id from t143_fixture where label='r-three'),
  (select customer_id from t143_fixture where label='r-three'),(select request_id::text from t143_fixture where label='r-three'))) is not null,'R3 fourth provider claim refused');
select pg_temp.ok(pg_temp.ops('r-three')=3 and pg_temp.ftx('r-three')=3,'R3 still three attempts and three failed transactions');

-- R4 negatives: every mismatch keeps the attempt unknown with no transaction.
insert into r_ops select 'r-neg',1,pg_temp.unsigned('r-neg','10051');
select pg_temp.ok(pg_temp.err(format('select pg_temp.close(%L,%L,%L::jsonb)','r-neg',(select op from r_ops where label='r-neg'),pg_temp.ev('r-neg',(select op from r_ops where label='r-neg'),x)))
  is not null,'R4 refused: '||x::text)
 from unnest(array['{"paymentStatus":"1"}','{"amountMinor":"49999"}','{"currency":"USD"}','{"conversationId":"other-conv-0001"}',
  '{"directErrorCode":"10054"}','{"evidenceLevel":"provider_report_dual_unsigned"}','{"providerPaymentId":"abc"}','{"transactionDates":[]}']::jsonb[]) x;
select pg_temp.ok((select state='unknown' from public.finance_iyzico_operations where operation_id=(select op from r_ops where label='r-neg'))
  and pg_temp.ftx('r-neg')=0 and pg_temp.st('r-neg')='additional_payment_unknown','R4 attempt still unknown, no transaction');
select pg_temp.t143_make_fixture('r-timeout',true);
select pg_temp.t143_capture_initial('r-timeout');
insert into r_ops select 'r-timeout',1,pg_temp.unsigned('r-timeout','iyzico_transport_unknown');
select pg_temp.ok(pg_temp.err(format('select pg_temp.close(%L,%L,%L::jsonb)','r-timeout',(select op from r_ops where label='r-timeout'),pg_temp.ev('r-timeout',(select op from r_ops where label='r-timeout'))))
  ~ 'operation mismatch','R4 timeout/lost response is never report-declined');
select pg_temp.ok(pg_temp.err($q$update public.finance_iyzico_operations set state='report_declined' where operation_id in(select op from r_ops where label='r-timeout')$q$) is not null,
  'R4 check constraint: report_declined requires the 10051 failure');
select pg_temp.ok(not has_function_privilege('authenticated','public.t154_close_reported_decline(uuid,text,jsonb)','EXECUTE')
  and not has_function_privilege('anon','public.t154_close_reported_decline(uuid,text,jsonb)','EXECUTE')
  and has_function_privilege('service_role','public.t154_close_reported_decline(uuid,text,jsonb)','EXECUTE'),'R4 only service_role may close');

-- R5 a report-declined attempt followed by a successful attempt; nothing more afterwards.
insert into r_ops select 'r-success',1,pg_temp.unsigned('r-success','10051');
select pg_temp.close('r-success',(select op from r_ops where label='r-success'),pg_temp.ev('r-success',(select op from r_ops where label='r-success')));
select pg_temp.attempt('r-success','succeeded');
select pg_temp.ok(pg_temp.st('r-success')='ready_to_continue','R5 second attempt captured, service may continue');
select pg_temp.ok((select count(*)=1 from public.finance_transactions t join t143_fixture f on f.additional_intent_id=t.intent_id where f.label='r-success' and t.status='succeeded'),'R5 exactly one capture');
select pg_temp.ok(pg_temp.err(format('select public.t143_authorize_additional_payment(%L,%L,%L)',
  (select additional_intent_id from t143_fixture where label='r-success'),(select customer_id from t143_fixture where label='r-success'),'r-success-third-op')) is not null,
  'R5 no attempt after success');
select pg_temp.ok((select sum(case when direction='debit'then amount else -amount end)=0 from public.finance_ledger_entries l join t143_fixture f on f.additional_intent_id=l.intent_id where f.label='r-success'),'R5 ledger balanced');

-- R6 the signed path is unchanged: a signed decline still re-opens; a report close on it is refused.
insert into r_ops select 'r-signed',1,pg_temp.attempt('r-signed','declined');
select pg_temp.ok(pg_temp.st('r-signed')='additional_payment_failed','R6 signed decline unchanged');
select pg_temp.ok(pg_temp.err(format('select pg_temp.close(%L,%L,%L::jsonb)','r-signed',(select op from r_ops where label='r-signed'),pg_temp.ev('r-signed',(select op from r_ops where label='r-signed'))))
  is not null,'R6 report close never rewrites a signed result');

select 'T154_G13_REPORT_DECLINE_INTEGRATION|PASS' as result;
rollback;
