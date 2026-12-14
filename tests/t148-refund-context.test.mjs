// T148 / B5 — refund context for directly charged additional costs.
// Static checks always run. Database checks run against the isolated local T144/T145 PostgreSQL
// container only (never a hosted database); every case runs inside a transaction that is rolled
// back, and they are skipped when the container or a captured fixture is not available.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {T154_CONTAINER,useT154Target,assertT154Target} from './t154-finance-target.mjs';

const dir=new URL('../supabase/migrations/',import.meta.url);
const T148='20261211120000_t148_refund_context_direct_charge.sql';
const sql=readFileSync(new URL(T148,dir),'utf8').replace(/\r\n/g,'\n');
const body=sql.slice(sql.indexOf('create or replace function public.finance_iyzico_refund_context'),sql.indexOf('revoke all'));

test('B5 migration is forward-only and ordered after T147',()=>{
  const files=readdirSync(dir).filter(f=>f.endsWith('.sql')).sort();
  assert.ok(files.indexOf(T148)>files.indexOf('20261211090000_t147_refund_context_volatility_regression.sql'));
});

test('B5 migration keeps the security and volatility contract',()=>{
  assert.match(body,/returns jsonb\s+language plpgsql\s+volatile\s+security definer\s+set search_path = ''/);
  assert.match(sql,/revoke all on function public\.finance_iyzico_refund_context\(uuid,uuid\) from public, anon, authenticated;/);
  assert.match(sql,/grant execute on function public\.finance_iyzico_refund_context\(uuid,uuid\) to service_role;/);
  assert.match(sql,/T147 must be applied first/);
});

test('B5 migration keeps ownership, status, lock and remaining-balance rules',()=>{
  assert.match(body,/where id=p_intent_id and customer_id=p_customer_id[\s\S]*for share;/);
  assert.match(body,/v_intent\.status not in \('captured','partially_refunded'\)/);
  assert.match(body,/role='customer' and is_active and is_test/);
  assert.match(body,/v_remaining:=v_intent\.captured_amount-v_intent\.refunded_amount;\s*if v_remaining<=0 then raise exception 'No refundable iyzico balance'/);
});

test('B5 transaction reference is bound to this intent, customer, payment and a signed success',()=>{
  for(const rule of [/o\.intent_id=v_intent\.id/,/o\.customer_id=v_intent\.customer_id/,/o\.service_request_id=v_intent\.service_request_id/,
    /o\.state='succeeded' and o\.signature_verified/,/o\.payment_transaction_id is not null/,/o\.payment_id=v_intent\.provider_reference/,
    /o\.amount>=v_intent\.captured_amount/,/o\.operation='direct_charge' and o\.provider_phase='AUTH' and v_intent\.purpose='additional'/,
    /if v_candidates>1 then raise exception 'Ambiguous/,/o\.intent_id<>v_intent\.id\) then\s*raise exception 'iyzico transaction reference belongs to another intent'/])
    assert.match(body,rule);
  assert.doesNotMatch(body,/order by created_at limit 1/,'no silent pick among several references');
});

// ---------------------------------------------------------------- local database (rolled back)
const DOCKER=process.env.T145_DOCKER??'D:\\DockerDesktop-T111\\app\\resources\\bin\\docker.exe';
const CONTAINER=useT154Target?T154_CONTAINER:'hizmetpey-t145-final-20261210';
if(useT154Target)assertT154Target(DOCKER);
function psql(script){
  return execFileSync(DOCKER,['exec','-i',CONTAINER,'psql','-X','-q','-At','-v','ON_ERROR_STOP=1','-U','supabase_admin','-d','postgres'],
    {input:script,encoding:'utf8',stdio:['pipe','pipe','pipe'],timeout:60000}).replace(/\r/g,'').trim();
}
let dbReady=false;
try{dbReady=psql("select 1")==='1';}catch{}

// Each case runs in its own sub-block; the closing RAISE always rolls the tampering back.
const CASES=String.raw`
begin;
set local session_replication_role=replica;
create temp table t148_r(name text,outcome text) on commit drop;
do $t$
declare a record; i record; other record; r jsonb; d public.finance_iyzico_operations%rowtype;
begin
  select o.intent_id,o.customer_id,o.payment_transaction_id tx,o.id op into a
  from public.finance_iyzico_operations o join public.finance_payment_intents p on p.id=o.intent_id
  where p.purpose='additional' and p.status='captured' and p.refunded_amount=0 and o.operation='direct_charge' and o.state='succeeded'
    and o.signature_verified and o.payment_transaction_id is not null order by o.created_at desc limit 1;
  select o.intent_id,o.customer_id,o.payment_transaction_id tx into i
  from public.finance_iyzico_operations o join public.finance_payment_intents p on p.id=o.intent_id
  where p.purpose='initial' and p.status='captured' and p.refunded_amount=0 and o.operation='authorize' and o.state='succeeded'
    and o.signature_verified and o.payment_transaction_id is not null order by o.created_at desc limit 1;
  select o.intent_id,o.payment_transaction_id tx into other from public.finance_iyzico_operations o
  where o.operation='authorize' and o.state='succeeded' and o.intent_id<>a.intent_id limit 1;
  if a.intent_id is null or i.intent_id is null then insert into t148_r values('fixture','missing');return;end if;

  -- 1. additional direct charge: its own reference, remaining = captured - refunded
  begin r:=public.finance_iyzico_refund_context(a.intent_id,a.customer_id);
    insert into t148_r values('additional_direct_charge',case when r->>'paymentTransactionId'=a.tx then 'ok:'||(r->>'remainingAmount') else 'wrong_reference' end);
  exception when others then insert into t148_r values('additional_direct_charge','error:'||sqlerrm);end;
  -- 2. initial authorize: unchanged behaviour
  begin r:=public.finance_iyzico_refund_context(i.intent_id,i.customer_id);
    insert into t148_r values('initial_authorize',case when r->>'paymentTransactionId'=i.tx then 'ok' else 'wrong_reference' end);
  exception when others then insert into t148_r values('initial_authorize','error:'||sqlerrm);end;
  -- 3. another customer cannot read this intent's reference
  begin r:=public.finance_iyzico_refund_context(a.intent_id,i.customer_id);
    insert into t148_r values('foreign_customer','returned:'||(r->>'paymentTransactionId'));
  exception when others then insert into t148_r values('foreign_customer','error:'||sqlerrm);end;
  if i.customer_id=a.customer_id then update t148_r set outcome='skipped_same_customer' where name='foreign_customer';end if;
  -- 4..10 tampered evidence (each rolled back by the final RAISE)
  begin update public.finance_payment_intents set provider_reference='t148-other-payment' where id=a.intent_id;
    r:=public.finance_iyzico_refund_context(a.intent_id,a.customer_id);raise exception 'T148CASE:returned';
  exception when others then insert into t148_r values('payment_id_mismatch',replace(sqlerrm,'T148CASE:',''));end;
  begin update public.finance_iyzico_operations set provider_phase='PRE_AUTH' where id=a.op;
    r:=public.finance_iyzico_refund_context(a.intent_id,a.customer_id);raise exception 'T148CASE:returned';
  exception when others then insert into t148_r values('direct_charge_not_auth_phase',replace(sqlerrm,'T148CASE:',''));end;
  begin drop index public.finance_one_initial;
    update public.finance_payment_intents set purpose='initial',additional_cost_id=null,approval_version=null,attempt_no=1 where id=a.intent_id;
    r:=public.finance_iyzico_refund_context(a.intent_id,a.customer_id);raise exception 'T148CASE:returned';
  exception when others then insert into t148_r values('direct_charge_on_initial_intent',replace(sqlerrm,'T148CASE:',''));end;
  begin update public.finance_iyzico_operations set state='unknown',signature_verified=false,claim_token=null where id=a.op;
    r:=public.finance_iyzico_refund_context(a.intent_id,a.customer_id);raise exception 'T148CASE:returned';
  exception when others then insert into t148_r values('unverified_charge',replace(sqlerrm,'T148CASE:',''));end;
  begin update public.finance_iyzico_operations set amount=amount/2 where id=a.op;
    r:=public.finance_iyzico_refund_context(a.intent_id,a.customer_id);raise exception 'T148CASE:returned';
  exception when others then insert into t148_r values('charge_below_captured',replace(sqlerrm,'T148CASE:',''));end;
  begin update public.finance_iyzico_operations set payment_transaction_id=a.tx where intent_id=other.intent_id and operation='authorize' and state='succeeded';
    r:=public.finance_iyzico_refund_context(a.intent_id,a.customer_id);raise exception 'T148CASE:returned';
  exception when others then insert into t148_r values('reference_shared_with_other_intent',replace(sqlerrm,'T148CASE:',''));end;
  begin
    select * into d from public.finance_iyzico_operations where id=a.op;
    d.id:=gen_random_uuid();d.operation_id:='t148-dup-'||left(md5(a.op::text),20);d.business_operation_key:=d.operation_id;
    d.conversation_id:=d.operation_id;d.payment_transaction_id:='t148-second-tx';
    insert into public.finance_iyzico_operations select d.*;
    r:=public.finance_iyzico_refund_context(a.intent_id,a.customer_id);raise exception 'T148CASE:returned';
  exception when others then insert into t148_r values('ambiguous_reference',replace(sqlerrm,'T148CASE:',''));end;
  begin update public.finance_payment_intents set refunded_amount=captured_amount,status='refunded' where id=a.intent_id;
    r:=public.finance_iyzico_refund_context(a.intent_id,a.customer_id);raise exception 'T148CASE:returned';
  exception when others then insert into t148_r values('fully_refunded',replace(sqlerrm,'T148CASE:',''));end;
  begin update public.finance_payment_intents set refunded_amount=captured_amount/2,status='partially_refunded' where id=a.intent_id;
    r:=public.finance_iyzico_refund_context(a.intent_id,a.customer_id);
    raise exception 'T148CASE:%',case when (r->>'remainingAmount')::numeric=(select captured_amount-refunded_amount from public.finance_payment_intents where id=a.intent_id) and r->>'paymentTransactionId'=a.tx then 'ok' else 'wrong:'||r::text end;
  exception when others then insert into t148_r values('partial_refund_remaining',replace(sqlerrm,'T148CASE:',''));end;
end
$t$;
select coalesce(json_object_agg(name,outcome),'{}') from t148_r;
rollback;
select json_build_object('anon',has_function_privilege('anon','public.finance_iyzico_refund_context(uuid,uuid)','execute'),
  'authenticated',has_function_privilege('authenticated','public.finance_iyzico_refund_context(uuid,uuid)','execute'),
  'service_role',has_function_privilege('service_role','public.finance_iyzico_refund_context(uuid,uuid)','execute'),
  'volatile',(select provolatile='v' and prosecdef from pg_proc where oid='public.finance_iyzico_refund_context(uuid,uuid)'::regprocedure));
`;

let results=null;
function run(){
  if(results)return results;
  const out=psql(CASES).split('\n').filter(Boolean);
  results={cases:JSON.parse(out[0]),acl:JSON.parse(out.at(-1))};
  if(process.env.T148_PRINT)console.log(JSON.stringify(results));
  return results;
}
const dbTest=(name,fn)=>test(name,{skip:!dbReady&&'isolated local container not available'},t=>{
  const r=run();if(r.cases.fixture==='missing')return t.skip('no captured initial/additional fixture (run the T146 local scenarios first)');
  fn(r);
});

dbTest('B5 DB: additional-cost direct charge yields its own signed transaction reference',r=>{
  assert.match(r.cases.additional_direct_charge,/^ok:\d+(\.\d+)?$/);
});
dbTest('B5 DB: initial PRE_AUTH refund context is unchanged',r=>assert.equal(r.cases.initial_authorize,'ok'));
dbTest('B5 DB: another customer cannot obtain the reference',r=>{
  if(r.cases.foreign_customer==='skipped_same_customer')return;
  assert.match(r.cases.foreign_customer,/^error:Refundable iyzico Sandbox intent not found/);
});
dbTest('B5 DB: tampered or mismatching evidence never yields a reference',r=>{
  const required=/Verified iyzico transaction reference required/;
  assert.match(r.cases.payment_id_mismatch,required);
  assert.match(r.cases.direct_charge_not_auth_phase,required);
  assert.match(r.cases.direct_charge_on_initial_intent,required);
  assert.match(r.cases.unverified_charge,required);
  assert.match(r.cases.charge_below_captured,required);
  assert.match(r.cases.reference_shared_with_other_intent,/belongs to another intent/);
  assert.match(r.cases.ambiguous_reference,/Ambiguous iyzico transaction reference/);
});
dbTest('B5 DB: refunded and partially refunded balances are enforced',r=>{
  assert.match(r.cases.fully_refunded,/Refundable iyzico Sandbox intent not found|No refundable iyzico balance/);
  assert.equal(r.cases.partial_refund_remaining,'ok');
});
dbTest('B5 DB: still VOLATILE SECURITY DEFINER and service-role only',r=>{
  assert.deepEqual(r.acl,{anon:false,authenticated:false,service_role:true,volatile:true});
});
