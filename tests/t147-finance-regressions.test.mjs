// T147 regression tests for the two finance defects found by the T146 automated run.
//  B1: a function that takes row locks (SELECT ... FOR SHARE/UPDATE) must end up VOLATILE after
//      *all* migrations are replayed in order (T103 silently re-created refund_context as STABLE).
//  B2: T142 additional-cost actions must bind the provider claim to the server-claimed job id.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readdirSync,readFileSync} from 'node:fs';
import {registerHooks} from 'node:module';

registerHooks({
  resolve(specifier,context,nextResolve){
    if(specifier==='server-only')return {url:'data:text/javascript,export%20{}',shortCircuit:true};
    return nextResolve(specifier,context);
  },
});

const migrationsDir=new URL('../supabase/migrations/',import.meta.url);
const T147='20261211090000_t147_refund_context_volatility_regression.sql';

/** Replays CREATE [OR REPLACE] FUNCTION / ALTER FUNCTION ... VOLATILE|STABLE|IMMUTABLE in file order. */
export function replayFunctionVolatility(files){
  const fns=new Map();
  const createRe=/create\s+(?:or\s+replace\s+)?function\s+((?:"?[\w]+"?\.)?"?[\w]+"?)\s*\(/gi;
  const alterRe=/alter\s+function\s+((?:[\w]+\.)?[\w]+)\s*\([^)]*\)\s+(volatile|stable|immutable)\b/gi;
  const key=name=>{const n=name.replace(/"/g,'').toLowerCase();return n.includes('.')?n:`public.${n}`;};
  for(const file of files){
    const sql=readFileSync(new URL(file,migrationsDir),'utf8');
    const events=[];
    for(const m of sql.matchAll(createRe)){
      const after=sql.slice(m.index);
      const open=after.match(/\bas\s+(\$[\w]*\$)/i);if(!open)continue;
      const tag=open[1];const bodyStart=open.index+open[0].length;
      const bodyEnd=after.indexOf(tag,bodyStart);if(bodyEnd<0)continue;
      const header=after.slice(0,open.index);
      const tail=after.slice(bodyEnd+tag.length,after.indexOf(';',bodyEnd+tag.length)+1||undefined);
      const vol=(`${header} ${tail}`.match(/\b(volatile|stable|immutable)\b/i)?.[1]??'volatile').toLowerCase();
      events.push({at:m.index,kind:'create',name:key(m[1]),vol,body:after.slice(bodyStart,bodyEnd),file});
    }
    for(const m of sql.matchAll(alterRe))events.push({at:m.index,kind:'alter',name:key(m[1]),vol:m[2].toLowerCase(),file});
    for(const e of events.sort((a,b)=>a.at-b.at)){
      if(e.kind==='create')fns.set(e.name,{vol:e.vol,body:e.body,file:e.file});
      else if(fns.has(e.name))fns.set(e.name,{...fns.get(e.name),vol:e.vol,alteredIn:e.file});
    }
  }
  return fns;
}
const LOCKS=/\bfor\s+(share|update|no\s+key\s+update|key\s+share)\b/i;
const lockingNonVolatile=fns=>[...fns].filter(([,f])=>f.vol!=='volatile'&&LOCKS.test(f.body.replace(/--[^\n]*/g,''))).map(([n,f])=>`${n} (${f.vol}, ${f.alteredIn??f.file})`);
const allMigrations=()=>readdirSync(migrationsDir).filter(f=>f.endsWith('.sql')).sort();

test('B1 replay: no row-locking function is left STABLE/IMMUTABLE after all migrations',()=>{
  assert.deepEqual(lockingNonVolatile(replayFunctionVolatility(allMigrations())),[]);
});

test('B1 replay detector catches the T103 regression when the T147 repair is absent',()=>{
  // State just before T147 (later repairs such as T148 also re-create the function as VOLATILE).
  const fns=replayFunctionVolatility(allMigrations().filter(f=>f<T147));
  const bad=lockingNonVolatile(fns);
  assert.ok(bad.some(x=>x.startsWith('public.finance_iyzico_refund_context')),bad.join('; '));
  assert.equal(fns.get('public.finance_iyzico_refund_context').file,'20261025192501_t103_provider_parts_and_review.sql');
});

test('B1 migration keeps the security contract and only changes volatility',()=>{
  const sql=readFileSync(new URL(T147,migrationsDir),'utf8');
  assert.match(sql,/alter function public\.finance_iyzico_refund_context\(uuid,uuid\) volatile;/i);
  assert.match(sql,/p\.prosecdef/);assert.match(sql,/search_path=""/);
  assert.match(sql,/revoke all on function public\.finance_iyzico_refund_context\(uuid,uuid\)\s*from public,anon,authenticated;/i);
  assert.match(sql,/grant execute on function public\.finance_iyzico_refund_context\(uuid,uuid\)\s*to service_role;/i);
  assert.doesNotMatch(sql,/create\s+(or\s+replace\s+)?function|security\s+invoker|owner\s+to|grant[^;]*\b(anon|authenticated)\b/i);
  assert.match(sql,/still not VOLATILE/);
});

// ------------------------------------------------------------------------------------------- B2
const {IyzicoStage12Server}=await import('../apps/customer/src/lib/finance/iyzico/iyzico-stage12-server.ts');
const {SupabaseIyzicoOperationStore}=await import('../apps/customer/src/lib/finance/iyzico/supabase-iyzico-operation-store.ts');
const {InMemoryIyzicoOperationStore}=await import('../apps/customer/src/lib/finance/iyzico/iyzico-operation-store.ts');
const {canonicalTryAmount}=await import('../apps/customer/src/lib/finance/iyzico/iyzico-money.ts');

const JOB='14700000-0000-4000-8000-0000000000aa';
const scope=Object.freeze({intentId:'14700000-0000-4000-8000-000000000001',serviceRequestId:'14700000-0000-4000-8000-000000000002',
  customerId:'14700000-0000-4000-8000-000000000003',quoteId:'14700000-0000-4000-8000-000000000004',amount:canonicalTryAmount('100.00'),
  currency:'TRY',basketId:'14700000-0000-4000-8000-000000000002',intentStatus:'authorized',paymentId:'t147-payment-1'});
const env={STAGE12_IYZICO_SANDBOX_ENABLED:'true',APP_ENV:'staging',VERCEL_ENV:'preview',NODE_ENV:'production',
  NEXT_PUBLIC_SUPABASE_URL:'https://ysbaycbflopdmzwfhhnc.supabase.co'};

function fixture({durable=false}={}){
  const storeCalls=[],adapterInputs=[],rpc=[];
  const db={async rpc(name,args){rpc.push({name,args});throw new Error('t147_stop_after_claim');}};
  const adapter=Object.fromEntries(['authorize','directCharge','capture','cancel','refund','retrieve'].map(op=>[op,async input=>{
    adapterInputs.push({op,input});
    return {provider:'iyzico',operation:op==='directCharge'?'direct_charge':op,operationId:input.operationId,conversationId:input.conversationId,
      outcome:'unknown',money:{amount:input.amount??'100.00',currency:'TRY'},signatureVerified:false,retryable:false,errorCode:'t147_fixture'};
  }]));
  const repository={
    async assertEnabled(){},async scope(){return scope;},
    store(s,jobId){storeCalls.push({scope:s,jobId});
      return durable?new SupabaseIyzicoOperationStore(db,{intentId:s.intentId,serviceRequestId:s.serviceRequestId,customerId:s.customerId,...(jobId?{jobId}:{})})
        :new InMemoryIyzicoOperationStore();},
    async apply(){},async release(){return {distributionStarted:false};},async issue(){},
  };
  return {server:new IyzicoStage12Server(adapter,repository,env),storeCalls,adapterInputs,rpc};
}

test('B2 captureDecision binds the operation store to the server-claimed job id',async()=>{
  const f=fixture();
  await f.server.captureDecision(scope.intentId,scope.customerId,{decisionId:'14700000-0000-4000-8000-0000000000dd',jobId:JOB,amount:canonicalTryAmount('30.00'),ip:'127.0.0.1'});
  assert.deepEqual(f.storeCalls.map(c=>c.jobId),[JOB]);
  assert.equal(f.adapterInputs.length,1);assert.equal(f.adapterInputs[0].op,'capture');
  assert.equal(f.adapterInputs[0].input.amount,'30.00');assert.equal('jobId' in f.adapterInputs[0].input,false);
});

test('B2 finance_iyzico_claim_operation receives p_job_id for a T142 decision capture',async()=>{
  const f=fixture({durable:true});
  await assert.rejects(f.server.captureDecision(scope.intentId,scope.customerId,{decisionId:'14700000-0000-4000-8000-0000000000dd',jobId:JOB,amount:canonicalTryAmount('100.00'),ip:'127.0.0.1'}));
  assert.equal(f.rpc[0].name,'finance_iyzico_claim_operation');assert.equal(f.rpc[0].args.p_job_id,JOB);
  assert.equal(f.rpc[0].args.p_operation,'capture');assert.equal(f.rpc[0].args.p_amount,'100.00');
  assert.equal(f.adapterInputs.length,0,'no provider call when the durable claim fails');
});

test('B2 captureDecision refuses a missing or malformed job id before any claim or provider call',async()=>{
  for(const jobId of [undefined,'',null,'not-a-uuid',`${JOB} `,"x' or '1'='1"]){
    const f=fixture({durable:true});
    await assert.rejects(f.server.captureDecision(scope.intentId,scope.customerId,{decisionId:'14700000-0000-4000-8000-0000000000dd',jobId,amount:canonicalTryAmount('10.00'),ip:'127.0.0.1'}),/iyzico_stage12_job_scope_invalid/);
    assert.equal(f.storeCalls.length,0);assert.equal(f.rpc.length,0);assert.equal(f.adapterInputs.length,0);
  }
});

test('B2 operation identity is unchanged by the job binding (same deterministic decision key)',async()=>{
  const a=fixture(),b=fixture();
  await a.server.captureDecision(scope.intentId,scope.customerId,{decisionId:'14700000-0000-4000-8000-0000000000dd',jobId:JOB,amount:canonicalTryAmount('30.00'),ip:'127.0.0.1'});
  await b.server.captureDecision(scope.intentId,scope.customerId,{decisionId:'14700000-0000-4000-8000-0000000000dd',jobId:'14700000-0000-4000-8000-0000000000bb',amount:canonicalTryAmount('30.00'),ip:'127.0.0.1'});
  assert.equal(a.adapterInputs[0].input.operationId,b.adapterInputs[0].input.operationId);
  assert.equal(a.adapterInputs[0].input.conversationId,b.adapterInputs[0].input.conversationId);
});

test('B2 T142 cancel passes the job id to the store but never into the provider request',async()=>{
  const f=fixture({durable:true});
  await assert.rejects(f.server.cancel(scope.intentId,scope.customerId,{ip:'127.0.0.1',reason:'BUYER_REQUEST',description:'t147',jobId:JOB}));
  assert.equal(f.rpc[0].args.p_job_id,JOB);assert.equal(f.rpc[0].args.p_operation,'cancel');
  const g=fixture();
  await g.server.cancel(scope.intentId,scope.customerId,{ip:'127.0.0.1',reason:'BUYER_REQUEST',jobId:JOB});
  assert.deepEqual(g.storeCalls.map(c=>c.jobId),[JOB]);assert.equal('jobId' in g.adapterInputs[0].input,false);
});

test('B2 T100/T103 cancel without a job id keeps the previous unscoped store',async()=>{
  const f=fixture({durable:true});
  await assert.rejects(f.server.cancel(scope.intentId,scope.customerId,{ip:'127.0.0.1',reason:'BUYER_REQUEST'}));
  assert.equal(f.rpc[0].args.p_job_id,null);
  const g=fixture();await assert.rejects(g.server.cancel(scope.intentId,scope.customerId,{ip:'127.0.0.1',jobId:'bad'}),/iyzico_stage12_job_scope_invalid/);
  assert.equal(g.adapterInputs.length,0);
});

test('B2 processT142AdditionalFinanceAction takes the job id only from the server claim',()=>{
  const src=readFileSync(new URL('../src/lib/t100-finance-server.ts',import.meta.url),'utf8').replace(/\r\n/g,'\n');
  const fn=src.slice(src.indexOf('export async function processT142AdditionalFinanceAction'));
  const body=fn.slice(0,fn.indexOf('\n}\n')+2);
  assert.match(body,/server\.cancel\([^;]*jobId:claim\.jobId\}\)/);
  assert.match(body,/server\.captureDecision\([^;]*jobId:claim\.jobId,/);
  // A failure is never reported as success: the catch path records 'unknown' only.
  assert.match(body,/catch\{\s*if\(operationId\)await t100Rpc\(db,'t142_record_additional_finance_result',\{[^}]*p_outcome:'unknown'\}/);
  assert.doesNotMatch(body,/p_outcome:'succeeded'/);
});

test('B2b T103 refund part binds the provider claim to the finalization job (p_job_id)',async()=>{
  const f=fixture({durable:true});
  await assert.rejects(f.server.refund(scope.intentId,scope.customerId,{refundKey:'14700000-0000-4000-8000-0000000000ee',amount:canonicalTryAmount('100.00'),paymentTransactionId:'t147tx',ip:'127.0.0.1',reason:'BUYER_REQUEST',jobId:JOB}));
  assert.equal(f.rpc[0].name,'finance_iyzico_claim_operation');assert.equal(f.rpc[0].args.p_job_id,JOB);
  assert.equal(f.rpc[0].args.p_operation,'refund');assert.equal(f.adapterInputs.length,0,'no provider call when the durable claim fails');
  const g=fixture();
  await g.server.refund(scope.intentId,scope.customerId,{refundKey:'14700000-0000-4000-8000-0000000000ee',amount:canonicalTryAmount('100.00'),paymentTransactionId:'t147tx',ip:'127.0.0.1',jobId:JOB});
  assert.deepEqual(g.storeCalls.map(c=>c.jobId),[JOB]);assert.equal('jobId' in g.adapterInputs[0].input,false);
  const h=fixture();
  await assert.rejects(h.server.refund(scope.intentId,scope.customerId,{refundKey:'k',amount:canonicalTryAmount('1.00'),paymentTransactionId:'t',ip:'127.0.0.1',jobId:'bad'}),/iyzico_stage12_job_scope_invalid/);
  assert.equal(h.adapterInputs.length,0);
  const u=fixture({durable:true});
  await assert.rejects(u.server.refund(scope.intentId,scope.customerId,{refundKey:'k',amount:canonicalTryAmount('1.00'),paymentTransactionId:'t',ip:'127.0.0.1'}));
  assert.equal(u.rpc[0].args.p_job_id,null,'callers without a job keep the previous unscoped claim');
});

test('B2b processT100Finalization passes the T103 part claim job to refund and cancel',()=>{
  const src=readFileSync(new URL('../src/lib/t100-finance-server.ts',import.meta.url),'utf8').replace(/\r\n/g,'\n');
  assert.match(src,/server\.cancel\(claim\.intentId,claim\.customerId,\{[^}]*description:'T103 authorization closure',jobId:claim\.jobId\}\)/);
  assert.match(src,/server\.refund\(claim\.intentId,claim\.customerId,\{refundKey:part\.id,[^}]*jobId:claim\.jobId\}\)/);
});
