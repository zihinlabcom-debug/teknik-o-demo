// T154 G12 F08 6.6: unsigned provider REPORT evidence next to an ambiguous refund, on a disposable network-less
// replica with the committed A5/R2 fixture. The evidence is stored and shown; it never changes the refund operation,
// the progress stage or lock, the ledger or the payout state, and it is refused outside a dispatched, unanswered refund.
// Usage: node supabase/tests/t154-g12-report.mjs hizmetpey-t151-g7-08N
import {readFileSync} from 'node:fs';
import {execFile,execFileSync} from 'node:child_process';
import assert from 'node:assert/strict';
const c=process.argv[2];
assert.match(c,/^hizmetpey-t151-g7-08[0-9]+$/);
assert.equal(execFileSync('docker',['inspect','-f','{{.HostConfig.NetworkMode}} {{.Config.Image}}',c],{encoding:'utf8'}).trim(),'none t154-g1-base:tmp');
const psql=input=>new Promise((ok,ko)=>{const p=execFile('docker',['exec','-i',c,'psql','-X','-qAt','-U','supabase_admin',
 '-d','postgres','-v','ON_ERROR_STOP=1','-v','t154_disposable=network-none-replica'],(e,out,err)=>e?ko(Object.assign(e,{message:err||e.message})):ok(out.trim()));p.stdin.end(input);});
const base=readFileSync('supabase/tests/t154_a5_marketplace_payout_integration.sql','utf8').split('-- §2.5 gates')[0];
const fixture=readFileSync('supabase/tests/t154-r2-journal.mjs','utf8').split('const checks=`')[1].split('set local session_replication_role=origin;')[0];
const admin='15450000-0000-4000-8000-0000000000a1',id='15450000-0000-4000-8000-000000000201';
const helpers=`
create function pg_temp.st(s text,d uuid,i jsonb default '{}') returns jsonb language sql as $f$ select public.t154_review_step(s,d,'${admin}',i)$f$;
create function pg_temp.ev(d uuid,i jsonb) returns text language sql as $f$ select public.t154_refund_report_evidence(d,i)$f$;
create function pg_temp.proof(op text,amount text) returns jsonb language sql as $f$
 select jsonb_build_object('operationId',op,'conversationId',op,'paymentId','pay-r1','paymentTransactionId','ptx-r1','provider','iyzico',
  'operation','refund','signatureVerified',true,'outcome','succeeded','money',jsonb_build_object('amount',amount,'currency','TRY'))$f$;
`;
const q=s=>psql(helpers+s);
const one=async s=>(await q(s)).split('\n').pop();
const fingerprint=d=>one(`select concat_ws('|',(select state from finance_iyzico_operations where intent_id='${id}' and operation='refund'),
 (select stage||':'||coalesce(lock_reason,'-')||':'||coalesce(share_after::text,'-') from t100_private.g10_refund_progress where decision_id='${d}'),
 (select count(*) from t154_marketplace_adjustments),(select count(*) from finance_marketplace_ledger_entries),(select count(*) from finance_ledger_entries),
 (select string_agg(state||coalesce(approved_at::text,''),',') from finance_payout_assignments where item_id in (select id from finance_payment_items where intent_id='${id}')))`);

assert.equal(await one('select count(*) from finance_payment_intents'),'0');
await psql(base+'end $$;'+fixture+'set local session_replication_role=origin; end $$; commit;');
const d=await one(`select public.t154_decide_reviewed('${admin}',(select id from service_complaints where idempotency_key='r2-test-complaint'),'${id}',2000,'Synthetic refund',0,false)`);
const op=await one(`select pg_temp.st('open','${d}','{"writeAhead":true}')->>'operationId'`);
const tok=await one(`select pg_temp.st('claim','${d}')->>'claimToken'`);
const ok=extra=>`jsonb_build_object('operationId','${op}','state','reported_success','refundTxId','3809012','amountMinor',2000,'currency','TRY','refundStatus','1','reportedAt','2026-12-18T17:54:03Z')||'${JSON.stringify(extra??{})}'::jsonb`;

// 1. Not dispatched yet: no report evidence is accepted (a report cannot stand in for the write-ahead gate).
await q(`select pg_temp.st('mark','${d}','{"stage":"share_updating","before":"7000"}'); select pg_temp.st('mark','${d}','{"stage":"share_confirmed","share":"5000"}')`);
await assert.rejects(q(`select pg_temp.ev('${d}',${ok()})`),/G12 report scope/);
await q(`select pg_temp.st('mark','${d}','{"stage":"dispatching"}'); select pg_temp.st('mark','${d}','{"stage":"review","reason":"TEST_signed_reply_interrupted_before_apply"}')`);
const before=await fingerprint(d);
assert.equal(before.split('|')[0],'in_flight');
console.log('Report refused before dispatch PASS');

// 2. Dispatched and unanswered: a matching unsigned report is stored as evidence, nothing else moves.
assert.equal(await one(`select pg_temp.ev('${d}',${ok()})`),'reported_success');
assert.equal(await fingerprint(d),before,'operation, stage, lock, books and payout unchanged');
assert.equal(await one(`select concat_ws('|',report_state,report_refund_tx_id,report_amount_minor,report_conflict,customer_refunded,safe_action,lock_reason)
 from public.t154_refund_recovery where decision_id='${d}'`),'reported_success|3809012|2000|f|unknown|recheck_only|TEST_signed_reply_interrupted_before_apply');
assert.equal(await one(`update t100_private.g10_refund_progress set updated_at=clock_timestamp()-interval '3 minutes' where decision_id='${d}'; select public.t154_review_step('next')->>'mode'`),'ambiguous','still ambiguous; nothing is resumed or booked');
assert.equal(await one(`select evidence_level from t100_private.g12_refund_report where decision_id='${d}'`),'provider_report_unsigned');
console.log('Unsigned report stored next to the lock; refund, ledger and payout untouched PASS');

// 3. The database re-checks a reported success, and refuses foreign or malformed input.
await assert.rejects(q(`select pg_temp.ev('${d}',${ok({amountMinor:1999})})`),/G12 report mismatch/);
await assert.rejects(q(`select pg_temp.ev('${d}',${ok({currency:'USD'})})`),/G12 report mismatch/);
await assert.rejects(q(`select pg_temp.ev('${d}',${ok({refundStatus:'2'})})`),/G12 report mismatch/);
await assert.rejects(q(`select pg_temp.ev('${d}',${ok({operationId:'hp-refund-someone-else'})})`),/G12 report scope/);
await assert.rejects(q(`select pg_temp.ev('${d}',${ok({state:'refunded'})})`),/G12 report state/);
await assert.rejects(q(`select pg_temp.ev('${d}',${ok({refundTxId:'x1'})})`),/G12 report row|check/);
await assert.rejects(q(`select pg_temp.ev('${d}',${ok({amountMinor:'2e3'})})`),/G12 report row/);
console.log('Mismatch, foreign operation and malformed rows refused PASS');

// 4. Repeated reads do not repeat the audit; a failed read never overwrites; a changed answer is flagged.
const audits=()=>one(`select count(*) from t100_private.g10_refund_audit where decision_id='${d}' and event like 'report:%'`);
assert.equal(await audits(),'1');
assert.equal(await one(`select pg_temp.ev('${d}',${ok()})`),'reported_success');
assert.equal(await audits(),'1','identical read: counter only');
assert.equal(await one(`select pg_temp.ev('${d}',jsonb_build_object('operationId','${op}','state','unreadable'))`),'reported_success','a failed read keeps the last evidence');
assert.equal(await one(`select reads||':'||state||':'||conflict from t100_private.g12_refund_report where decision_id='${d}'`),'3:reported_success:false');
assert.equal(await one(`select pg_temp.ev('${d}',jsonb_build_object('operationId','${op}','state','not_reported'))`),'not_reported');
assert.equal(await one(`select conflict from t100_private.g12_refund_report where decision_id='${d}'`),'t','contradicting reports are flagged');
assert.equal(await audits(),'2');
assert.equal(await fingerprint(d),before);
console.log('Repeated, failed and contradicting reads PASS');

// 5. Only the service role can write evidence; nobody can read the table directly.
assert.equal(await one(`select has_function_privilege('service_role','public.t154_refund_report_evidence(uuid,jsonb)','execute')||':'||
 has_function_privilege('authenticated','public.t154_refund_report_evidence(uuid,jsonb)','execute')||':'||
 has_function_privilege('anon','public.t154_refund_report_evidence(uuid,jsonb)','execute')||':'||
 has_table_privilege('service_role','t100_private.g12_refund_report','select')||':'||has_table_privilege('authenticated','t100_private.g12_refund_report','select')`),'true:false:false:false:false');
assert.equal(await one(`set role service_role; select count(*) from public.t154_refund_recovery where report_state is not null`),'1','the admin view reads it as service_role');
console.log('Privileges PASS');

// 6. Once the signed answer is applied the evidence path closes; the booking follows the signed proof only.
await q(`select pg_temp.st('apply','${d}',jsonb_build_object('token','${tok}','proof',pg_temp.proof('${op}','20.00')))`);
await assert.rejects(q(`select pg_temp.ev('${d}',${ok()})`),/G12 report scope/);
assert.equal(await one(`select state from finance_iyzico_operations where operation_id='${op}'`),'succeeded');
console.log('Evidence refused after the signed answer PASS');
