// T154 kalan işler §3 (O1): closing a never-sent second partial refund recorded before the single-partial rule.
// Legacy second-partial rows are fixture data (the rule now refuses creating them). Every scenario rolls back.
import {readFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import assert from 'node:assert/strict';
const c=process.argv[2];
assert.match(c,/^hizmetpey-t151-g7-08[0-9]+$/);
assert.match(execFileSync('docker',['inspect','-f','{{.HostConfig.NetworkMode}} {{.Config.Image}}',c],{encoding:'utf8'}).trim(),/^none (t154-kalan:snap|t154-g1-base:tmp)$/);
const sql=input=>execFileSync('docker',['exec','-i',c,'psql','-X','-qAt','-U','supabase_admin','-d','postgres','-v','ON_ERROR_STOP=1','-v','t154_disposable=network-none-replica'],{input,stdio:['pipe','pipe','inherit']}).toString();
const base=readFileSync('supabase/tests/t154_a5_marketplace_payout_integration.sql','utf8').split('-- §2.5 gates')[0];
const fixture=readFileSync('supabase/tests/t154-r2-journal.mjs','utf8').split('const checks=`')[1].split('set local session_replication_role=origin;')[0];
const admin='15450000-0000-4000-8000-0000000000a1',id='15450000-0000-4000-8000-000000000201',customer='15450000-0000-4000-8000-000000000001';
assert.equal(sql('select count(*) from finance_payment_intents').trim(),'0');
const helpers=`
create function pg_temp.dec(p_n bigint,p_prior bigint,p_full boolean) returns uuid language sql as $f$
 select public.t154_decide_reviewed('${admin}',(select id from service_complaints where idempotency_key='r2-test-complaint'),'${id}',p_n,'Synthetic refund',p_prior,p_full)$f$;
create function pg_temp.st(s text,d uuid,i jsonb default '{}') returns jsonb language sql as $f$ select public.t154_review_step(s,d,'${admin}',i)$f$;
create function pg_temp.age(d uuid) returns void language sql as $f$
 update t100_private.g10_refund_progress set updated_at=clock_timestamp()-interval '3 minutes' where decision_id=d$f$;
create function pg_temp.proof(op text,amount text,outcome text default 'succeeded',signed boolean default true) returns jsonb language sql as $f$
 select jsonb_build_object('operationId',op,'conversationId',op,'paymentId','pay-r1','paymentTransactionId','ptx-r1','provider','iyzico',
  'operation','refund','signatureVerified',signed,'outcome',outcome,'money',jsonb_build_object('amount',amount,'currency','TRY'))$f$;
create function pg_temp.stage(d uuid) returns text language sql as $f$ select stage from t100_private.g10_refund_progress where decision_id=d$f$;
create function pg_temp.book(d uuid,op text,remaining bigint) returns jsonb language sql as $f$
 select pg_temp.st('book',d,jsonb_build_object('operation',op,'item','ptx-r1','deduction',0,'transfer','not_approved','reference','signed-item-'||op,'remaining',remaining))$f$;
`;
const setup=(pre='',mid='')=>pre+base+'end $$;'+mid+fixture+'set local session_replication_role=origin; end $$;'+helpers;
const scenario=(name,body,pre='',mid='')=>{sql(setup(pre,mid)+`do $$ declare d uuid; d2 uuid; v jsonb; cl jsonb; op text; op2 text; r jsonb; tok text; asg uuid; begin
 ${body}
end $$; rollback;`);console.log(name+' PASS');};
const legacy=`
create function pg_temp.legacy2(p_minor bigint,p_first uuid) returns uuid language plpgsql as $f$
declare d2 uuid:=gen_random_uuid(); c2 uuid:=gen_random_uuid(); f public.t154_refund_decisions; k text;
begin
 set local session_replication_role=replica;
 select * into f from public.t154_refund_decisions where id=p_first;
 insert into public.t154_refund_decisions(id,complaint_id,intent_id,assignment_id,admin_id,amount_minor,prior_minor,allocation,reason,created_at,g7_full)
 values(d2,f.complaint_id,f.intent_id,f.assignment_id,f.admin_id,p_minor,2000,
  jsonb_build_object('decision','deduct_technician','technicianMinor',5000-p_minor,'platformMinor',0),'Legacy second partial',clock_timestamp(),false);
 k:=t100_private.t154_refund_key(f.intent_id,d2);
 insert into public.finance_iyzico_operations(intent_id,service_request_id,customer_id,job_id,provider,environment,operation,operation_id,
  business_operation_key,conversation_id,fingerprint,state,amount,currency,payment_id,payment_transaction_id,signature_verified,claim_token,lease_expires_at)
 select intent_id,service_request_id,customer_id,job_id,provider,environment,'refund',k,'bk-'||replace(d2::text,'-',''),'cv-'||replace(d2::text,'-',''),
  encode(sha256(convert_to(k,'utf8')),'hex'),'in_flight',p_minor/100.0,currency,payment_id,payment_transaction_id,false,gen_random_uuid(),clock_timestamp()-interval '1 hour'
 from public.finance_iyzico_operations where operation_id=t100_private.t154_refund_key(f.intent_id,f.id);
 insert into t100_private.g10_refund_progress(decision_id,stage,write_ahead,share_before,checks,last_checked_at,lock_reason,created_at,updated_at)
 values(d2,'share_updating',true,5000,12,clock_timestamp()-interval '50 minutes','update_refused:unknown:5221',clock_timestamp()-interval '1 hour',clock_timestamp()-interval '50 minutes');
 set local session_replication_role=origin;
 return d2;
end $f$;
-- a signed item_retrieve of the decision's assignment (what the payout worker records after a signed /payment/detail)
create function pg_temp.evidence(p_decision uuid,p_share bigint,p_signed boolean default true) returns text language plpgsql as $f$
declare d public.t154_refund_decisions; it public.finance_payment_items; k text:='t154r-kalan-'||substr(md5(random()::text),1,12);
begin
 set local session_replication_role=replica;
 select * into d from public.t154_refund_decisions where id=p_decision;
 select t.* into it from public.finance_payment_items t join public.finance_payout_assignments a on a.item_id=t.id where a.id=d.assignment_id;
 insert into public.finance_marketplace_operations(intent_id,item_id,assignment_id,environment,operation,operation_id,business_operation_key,conversation_id,
  fingerprint,attempt,state,lease_expires_at,signature_verified,observed_payment_transaction_id,observed_submerchant_price_minor,observed_payout_minor,
  observed_transaction_status,observed_phase,observed_price_minor,observed_paid_minor,created_at,updated_at)
 values(d.intent_id,it.id,d.assignment_id,'sandbox','item_retrieve',k,k,k,encode(sha256(convert_to(k,'utf8')),'hex'),1,case when p_signed then 'succeeded' else 'unknown' end,clock_timestamp(),
  p_signed,it.payment_transaction_id,p_share,p_share,1,'POST_AUTH',it.item_price_minor,it.paid_price_minor,clock_timestamp(),clock_timestamp());
 set local session_replication_role=origin;
 return k;
end $f$;
create function pg_temp.first() returns uuid language plpgsql as $f$
declare d uuid; v jsonb; op text; tok text;
begin
 d:=pg_temp.dec(2000,0,false); v:=pg_temp.st('open',d,'{"writeAhead":true}'); op:=v->>'operationId';
 tok:=pg_temp.st('claim',d)->>'claimToken';
 perform pg_temp.st('mark',d,'{"stage":"share_updating","before":"7000"}');
 perform pg_temp.st('mark',d,'{"stage":"share_confirmed","share":"5000"}');
 perform pg_temp.st('mark',d,'{"stage":"dispatching"}');
 perform pg_temp.st('apply',d,jsonb_build_object('token',tok,'proof',pg_temp.proof(op,'20.00')));
 perform pg_temp.book(d,op,5000);
 return d;
end $f$;
create function pg_temp.snap() returns text language sql as $f$
 select md5(concat_ws('|',(select count(*) from public.finance_ledger_entries),(select count(*) from public.t154_marketplace_adjustments),
  (select sum(total_minor) from public.t154_marketplace_adjustments),(select string_agg(id::text||refunded_amount::text||status,',') from public.finance_payment_intents),
  (select count(*) from public.finance_iyzico_operations),(select count(*) from public.t154_refund_decisions)))$f$;
`;
const reason="'Kurucu kararı: ikinci kısmi iade yasak, gönderilmedi'";
const sc=(name,body)=>{sql(setup()+legacy+`do $$ declare d uuid; d2 uuid; v jsonb; op2 text; ev text; s0 text; r jsonb; a public.finance_payout_assignments; begin
 d:=pg_temp.first(); d2:=pg_temp.legacy2(1000,d); op2:=t100_private.t154_refund_key('${id}',d2);
 ${body}
end $$; rollback;`);console.log(name+' PASS');};
const refused=(pattern)=>`perform pg_temp.expect_error(format('select public.t154_close_unsent_second_partial(%L,%L,%L)','${admin}',d2,${reason}),'${pattern}');
 perform pg_temp.assert_true(pg_temp.snap()=s0,'nothing changed');
 perform pg_temp.assert_true((select state='in_flight' from finance_iyzico_operations where operation_id=op2),'reservation kept');
 perform pg_temp.assert_true((select stage='share_updating' from t100_private.g10_refund_progress where decision_id=d2),'decision still open');`;

sc('legacy row is listed as second_partial_blocked and blocks a new decision',`
 perform pg_temp.assert_true((select safe_action='second_partial_blocked' and customer_refunded='no' from public.t154_refund_recovery where decision_id=d2),'listed');
 perform pg_temp.assert_true((public.t154_refund_balance('${admin}','${id}'))->>'pending'='true','pending');`);

sc('close: signed unchanged share, write-ahead never dispatched -> declined, not_sent, no money or ledger change',`
 s0:=pg_temp.snap(); ev:=pg_temp.evidence(d2,5000);
 r:=public.t154_close_unsent_second_partial('${admin}',d2,${reason});
 perform pg_temp.assert_true(r->>'closed'='true' and r->>'replayed'='false' and r->>'evidence'=ev and (r->>'shareMinor')::int=5000,'closed');
 perform pg_temp.assert_true(pg_temp.snap()=s0,'no ledger, adjustment, intent, decision or operation count change');
 perform pg_temp.assert_true((select state='not_sent' and claim_token is null and not signature_verified and error_code='g13_unsent_policy_closed'
   from finance_iyzico_operations where operation_id=op2),'operation terminal not_sent, still unsigned');
 perform pg_temp.assert_true((select stage='declined' and share_restored and share_after=5000 and provider_outcome='not_sent'
   and lock_reason='g13_policy_second_partial_closed' and dispatched_at is null from t100_private.g10_refund_progress where decision_id=d2),'decision closed');
 perform pg_temp.assert_true(exists(select from t100_private.g10_refund_audit where decision_id=d2 and event='policy_close' and detail->>'evidence'=ev),'audit');
 perform pg_temp.assert_true((select count(*)=1 from operational_events where event_type='finance.second_partial_closed_unsent' and entity_id=d2),'event');
 perform pg_temp.assert_true(exists(select from t154_refund_decisions where id=d2),'history kept');
 perform pg_temp.assert_true(not exists(select from public.t154_refund_recovery where decision_id=d2),'off the recovery list');
 r:=public.t154_refund_balance('${admin}','${id}');
 perform pg_temp.assert_true(r->>'pending'='false' and r->>'partialUsed'='true' and (r->>'remainingMinor')::int=(r->>'capturedMinor')::int-2000,'only remaining full refund left');
 perform pg_temp.assert_true(not exists(select from finance_iyzico_operations where state in ('in_flight','unknown') and operation_id=op2),'not in flight');
 r:=public.t154_close_unsent_second_partial('${admin}',d2,${reason});
 perform pg_temp.assert_true(r->>'replayed'='true','replay');
 perform pg_temp.assert_true((select count(*)=1 from operational_events where event_type='finance.second_partial_closed_unsent' and entity_id=d2),'replay adds nothing');
 perform pg_temp.expect_error(format('update finance_iyzico_operations set state=%L,claim_token=gen_random_uuid(),error_code=null where operation_id=%L','in_flight',op2),'not_sent is terminal');
 perform pg_temp.expect_error($q$select pg_temp.dec(500,2000,false)$q$,'T154 decision exists');`);

sc('net payout: g8_effective nets only the booked refund once the unsent decision is closed',`
 insert into t100_private.g8_scope(intent_id,deduction_checked,evidence_reference,enrolled_by) values('${id}',true,'kalan-o1-test','manual') on conflict (intent_id) do update set deduction_checked=true;
 select * into a from finance_payout_assignments where id=(select assignment_id from t154_refund_decisions where id=d);
 perform pg_temp.assert_true((t100_private.g8_effective(a)).technician_minor=a.technician_minor,'open unsent decision: not netted (held)');
 ev:=pg_temp.evidence(d2,5000);
 perform public.t154_close_unsent_second_partial('${admin}',d2,${reason});
 perform pg_temp.assert_true((t100_private.g8_effective(a)).technician_minor=a.technician_minor-2000,'netted by the booked 20 TL only, not by the closed 10 TL');`);

sc('refused without signed evidence newer than the last attempt',`
 s0:=pg_temp.snap(); ${refused('signed share evidence missing')}`);
sc('refused when the signed evidence is unsigned',`
 ev:=pg_temp.evidence(d2,5000,false); s0:=pg_temp.snap(); ${refused('signed share evidence missing')}`);
sc('refused when the provider share shows the second deduction',`
 ev:=pg_temp.evidence(d2,4000); s0:=pg_temp.snap(); ${refused('signed share evidence missing')}`);
sc('refused when the refund was dispatched',`
 ev:=pg_temp.evidence(d2,5000);
 set local session_replication_role=replica; update t100_private.g10_refund_progress set dispatched_at=clock_timestamp()-interval '40 minutes' where decision_id=d2; set local session_replication_role=origin;
 s0:=pg_temp.snap(); ${refused('refund may have been sent')}`);
sc('refused when the refund operation is unknown (ambiguous)',`
 ev:=pg_temp.evidence(d2,5000);
 set local session_replication_role=replica; update finance_iyzico_operations set state='unknown',claim_token=null where operation_id=op2; set local session_replication_role=origin;
 s0:=pg_temp.snap();
 perform pg_temp.expect_error(format('select public.t154_close_unsent_second_partial(%L,%L,%L)','${admin}',d2,${reason}),'not a write-ahead row');
 perform pg_temp.assert_true(pg_temp.snap()=s0,'nothing changed');`);
sc('refused for a non-admin, a short reason, the first partial and a direct not_sent update',`
 ev:=pg_temp.evidence(d2,5000); s0:=pg_temp.snap();
 perform pg_temp.expect_error(format('select public.t154_close_unsent_second_partial(%L,%L,%L)','${customer}',d2,${reason}),'T154 forbidden');
 perform pg_temp.expect_error(format('select public.t154_close_unsent_second_partial(%L,%L,%L)','${admin}',d2,'kısa'),'reason required');
 perform pg_temp.expect_error(format('select public.t154_close_unsent_second_partial(%L,%L,%L)','${admin}',d,${reason}),'not a blocked second partial');
 perform pg_temp.expect_error(format('update finance_iyzico_operations set state=%L,claim_token=null,error_code=%L where operation_id=%L','not_sent','g13_unsent_policy_closed',op2),'requires a recorded closure');
 perform pg_temp.assert_true(pg_temp.snap()=s0,'nothing changed');
 perform pg_temp.assert_true(not has_function_privilege('authenticated','public.t154_close_unsent_second_partial(uuid,uuid,text)','execute')
   and has_function_privilege('service_role','public.t154_close_unsent_second_partial(uuid,uuid,text)','execute'),'service role only');`);
console.log('ALL PASS');
