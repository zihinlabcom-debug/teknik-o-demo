// T154 G1 — real concurrent sessions against the network-less current-schema replica (hizmetpey-t154-g1-finance).
// Skipped (reported as skipped, never as passed) when that target is not running.
import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {targetReady,sql,sqlAsync,job} from './t154-g1-load/db.mjs';
const ready=targetReady();
const skip=!ready&&'T154 finance target not running (output/t154-g1/finance-target.sh)';
const cancelSql=f=>`select public.t100_customer_cancel('${f.request}','${f.c}',(public.t100_cancellation_policy('${f.request}','${f.c}')->>'version'),'G1 concurrent cancel')`;
const completeYesSql=f=>`select public.complete_service_job('${f.job}','${f.t}');select public.t100_answer_completion('${f.job}','${f.c}','yes',public.t100_completion_version('${f.job}'))`;

test('G1-CC1 concurrent customer cancel and completion+YES reserve exactly one finalization direction',{skip},async()=>{
  for(let i=0;i<5;i++){
    const f=job(1500,'cc1-'+randomUUID());
    const r=await Promise.all([sqlAsync(cancelSql(f)),sqlAsync(completeYesSql(f))]);
    // Exactly one direction is reserved. A cancel creates its cancellation and cancel finalization at once; a
    // completion+YES records the YES answer and the T100 tick prepares the distribute finalization later (G11: the
    // round fails only when YES wins, because no finalization exists yet at this point).
    const dir=sql(`select coalesce((select string_agg(action,',') from public.t100_finalizations where service_request_id='${f.request}'),'')
      ||'|'||(select count(*) from public.t100_cancellations where service_request_id='${f.request}')
      ||'|'||(select count(*) from public.t100_completion_reports where job_id='${f.job}' and voided_at is null and response='yes')`);
    assert.ok(['cancel|1|0','distribute|0|1','|0|1'].includes(dir),`round ${i}: direction=${dir} results=${JSON.stringify(r.map(x=>x.ok))}`);
    assert.equal(r.filter(x=>x.ok).length>=1,true);
    assert.equal(sql(`select count(*) from public.finance_transactions where service_request_id='${f.request}' and operation='capture'`),'0','no capture before the worker');
  }
});

test('G1-CC2 duplicate concurrent customer cancellations create one cancellation and one finalization',{skip},async()=>{
  const f=job(1500,'cc2-'+randomUUID());
  await Promise.all([sqlAsync(cancelSql(f)),sqlAsync(cancelSql(f)),sqlAsync(cancelSql(f))]);
  assert.equal(sql(`select count(*) from public.t100_cancellations where service_request_id='${f.request}'`),'1');
  assert.equal(sql(`select count(*)||':'||max(amount) from public.t100_finalizations where service_request_id='${f.request}'`),'1:100.00');
});

test('G1-CC3 concurrent cancel and additional-cost acceptance never leave both a cancel finalization and a finance case',{skip},async()=>{
  for(let i=0;i<20;i++){
    const f=job(2000,'cc3-'+randomUUID());
    const cost=sql(`select public.stage10_create_additional_cost('${f.job}','${f.t}',500,'G1 synthetic additional scope for concurrency','g1-cost-${randomUUID()}','[]')`);
    sql(`select public.stage10_admin_review_additional_cost('${cost}','${f.admin}',true,'G1 approved synthetic scope',1)`);
    await Promise.all([sqlAsync(cancelSql(f)),sqlAsync(`select public.stage10_customer_decide_additional_cost('${cost}','${f.c}',true,2)`)]);
    const both=sql(`select (exists(select 1 from public.t100_finalizations where job_id='${f.job}' and action='cancel'))::text||':'||(exists(select 1 from public.t142_additional_cost_cases where job_id='${f.job}'))::text`);
    assert.notEqual(both,'true:true',`round ${i}`);
  }
});

// Current-model equivalent of the legacy T111 "forged or missing multi-part metadata" case (its fixture used the
// additional PRE_AUTH model that T143 removed): a pending cancellation never lets a privileged writer insert a capture.
test('G1-SEC1 forged or missing finalization metadata cannot insert a capture for a pending cancellation',{skip},()=>{
  const f=job(3000,'sec1-'+randomUUID());
  sql(cancelSql(f));
  const fin=sql(`select id from public.t100_finalizations where service_request_id='${f.request}'`);
  for(const meta of ['{}',JSON.stringify({provider:'iyzico',finalizationId:fin,partId:randomUUID()}),JSON.stringify({provider:'fake',finalizationId:randomUUID()})])
    assert.throws(()=>sql(`insert into public.finance_transactions(intent_id,service_request_id,operation,status,amount,currency,idempotency_key,metadata)values('${f.intent}','${f.request}','capture','succeeded',100,'TRY','g1-forged:${randomUUID()}','${meta}')`),/T111|T10[0-9]|T14[0-9]/);
  assert.equal(sql(`select count(*) from public.finance_transactions where service_request_id='${f.request}' and operation='capture'`),'0');
  assert.equal(sql(`select captured_amount from public.finance_payment_intents where id='${f.intent}'`),'0.00');
});
