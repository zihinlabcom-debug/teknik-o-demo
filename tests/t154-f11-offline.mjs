// Explicit local suite. Only synthetic fixtures in a fresh, networkless F1.1 container.
import {execFileSync,execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {readFileSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import {registerHooks} from 'node:module';
import assert from 'node:assert/strict';
import test from 'node:test';
import ts from 'typescript';

const container='hp-g4-f11';
const [target]=JSON.parse(execFileSync('docker',['inspect',container],{encoding:'utf8'}));
assert.equal(target.HostConfig.NetworkMode,'none');
assert.equal(target.Config.Image,'t154-g1-base:tmp');
assert.equal(target.Config.Labels['hizmetpey.task'],'t154-g1');
assert.equal(Object.keys(target.HostConfig.PortBindings??{}).length,0);
globalThis.fetch=()=>{throw Error('no network')};
registerHooks({
 resolve(s,c,next){
  if(s==='server-only')return {url:'data:text/javascript,export {}',shortCircuit:true};
  if(s==='@/lib/account-supabase')return {url:'data:text/javascript,export function adminSupabase(){throw Error()}',shortCircuit:true};
  if(s.endsWith('/iyzico-stage12-factory'))return {url:'data:text/javascript,export const createIyzicoStage12Server=()=>globalThis.localF11',shortCircuit:true};
  return next(s.startsWith('.')&&c.parentURL?.split('?')[0].endsWith('.ts')&&!s.endsWith('.ts')?s+'.ts':s,c);
 },
 load(url,c,next){
  if(url.endsWith('iyzico-stage12-server.ts?legacy')){
   const source=execFileSync('git',['show','fc89e3aa:apps/customer/src/lib/finance/iyzico/iyzico-stage12-server.ts'],{encoding:'utf8'});
   return {format:'module',shortCircuit:true,source:ts.transpileModule(source,{
    compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}
   }).outputText};
  }
  if(!url.endsWith('.ts'))return next(url,c);
  return {format:'module',shortCircuit:true,source:ts.transpileModule(readFileSync(new URL(url),'utf8'),{
   compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}
  }).outputText};
 }
});
const {processT100Finalization}=await import('../src/lib/t100-finance-server.ts');
const {IyzicoStage12Server}=await import('../apps/customer/src/lib/finance/iyzico/iyzico-stage12-server.ts');
const {IyzicoStage12Repository}=await import('../apps/customer/src/lib/finance/iyzico/iyzico-stage12-repository.ts');
process.env.T100_IYZICO_EXECUTION_ENABLED='true';
const env={STAGE12_IYZICO_SANDBOX_ENABLED:'true',APP_ENV:'staging',VERCEL_ENV:'preview',NEXT_PUBLIC_SUPABASE_URL:'https://ysbaycbflopdmzwfhhnc.supabase.co/'};
const args=['exec','-i',container,'psql','-XqAt','-v','ON_ERROR_STOP=1','-v','t154_disposable=network-none-replica','-U','supabase_admin','-d','postgres'];
function sql(input){return execFileSync('docker',args,{input,encoding:'utf8',stdio:'pipe'}).trim().split('\n').at(-1)}
const fixture=readFileSync(new URL('../supabase/tests/t154_r2_c01_lower_final_price_integration.sql',import.meta.url),'utf8')
 .split("select pg_temp.t143_make_fixture('final-price-main'")[0].replaceAll('2000','5000');
assert.ok(!fixture.includes('rollback;'));
function make(full){
 const label=randomUUID();
 return JSON.parse(sql(fixture+`
 select pg_temp.t143_make_fixture('${label}',null);
 select ${full?'public.complete_service_job(job_id,technician_id)':"public.t154_complete_service_job_with_final_price(job_id,technician_id,3500,'Lower price synthetic fixture')"} from t143_fixture;
 select public.t100_answer_completion(f.job_id,f.customer_id,'yes',r.report_version::text)
 from t143_fixture f join public.t100_completion_reports r using(job_id);
 select json_build_object('id',public.t100_prepare_finalization(job_id),'intent',initial_intent_id,'job',job_id) from t143_fixture;
 commit;`));
}
const literal=v=>v==null?'null':"'"+(typeof v==='object'?JSON.stringify(v):String(v)).replaceAll("'","''")+"'";
const ident=s=>{assert.match(s,/^[a-z_0-9]+$/);return s};
const asyncExec=promisify(execFile);
async function rpc(name,params){
 const list=Object.entries(params).map(([k,v])=>ident(k)+'=>'+literal(v)).join(',');
 const q='select coalesce(to_jsonb(public.'+ident(name)+'('+list+'))::text,\'null\')';
 const {stdout}=await asyncExec('docker',[...args,'-c',q]);
 return {data:JSON.parse(stdout),error:null};
}
function snapshot(f){
 return JSON.parse(sql(`select json_build_object('amount',f.amount,'state',f.state,'bound',f.provider_operation_id is not null,
 'price',coalesce(p.final_amount,i.amount),'approved',r.response,'captured',i.captured_amount,
  'ops',(select count(*) from public.finance_iyzico_operations where intent_id=i.id and operation='capture'),
  'captureState',(select state from public.finance_iyzico_operations where intent_id=i.id and operation='capture'),
 'debit',(select coalesce(sum(amount),0) from public.finance_ledger_entries where intent_id=i.id and direction='debit'),
 'credit',(select coalesce(sum(amount),0) from public.finance_ledger_entries where intent_id=i.id and direction='credit'))
 from public.t100_finalizations f join public.finance_payment_intents i on i.id=f.intent_id
 join public.t100_completion_reports r on r.job_id=f.job_id
 left join public.t154_final_price_reports p on p.job_id=r.job_id and p.report_version=r.report_version
 where f.id='${f.id}'`));
}
for(const mode of ['partial','full','zero','negative','over','mismatch','race','repeat','lost','crash','historical','token']){
 test(mode,async()=>{
  const f=make(mode==='full'),sent=[],errors=[],returned=[],claims=[];
  const price=mode==='full'?5000:3500;
  const bad={zero:'0.00',negative:'-1.00',over:'5000.01',mismatch:'5000.00'};
  const db={async rpc(name,args){
   try{
    if(name==='finance_iyzico_claim_operation')claims.push(args.p_amount);
    if(name==='g3_capture_amount'&&mode==='token')args.p_reservation=randomUUID();
    const r=await rpc(name,args);
    if(name==='t100_claim_finalization'&&r.data.claimed&&bad[mode])r.data.amount=bad[mode];
    return r;
   }catch(e){errors.push([name,e.stderr?.split('\n')[0]??e.message]);throw e}
  }};
  const repo=new IyzicoStage12Repository(db);
  const adapter={async capture(i){
   sent.push(i.amount);
   if(mode==='lost')throw Error('response lost');
   returned.push(i.amount);
   return {operation:'capture',provider:'iyzico',operationId:i.operationId,conversationId:i.conversationId,
    outcome:'succeeded',money:{amount:i.amount,currency:'TRY'},paymentId:i.paymentId,paymentTransactionId:'f11-'+randomUUID(),
    providerPhase:'POST_AUTH',signatureVerified:true,retryable:false};
  }};
  globalThis.localF11=new IyzicoStage12Server(adapter,repo,env);
  const call=()=>processT100Finalization(db,f.id,'iyzico');
  if(mode==='historical'){
   const {data:c}=await rpc('t100_claim_finalization',{p_id:f.id});
   const {stage12IyzicoOperationKeys}=await import('../apps/customer/src/lib/finance/iyzico/iyzico-stage12-contract.ts');
   const {IyzicoStage12Server:Legacy}=await import('../apps/customer/src/lib/finance/iyzico/iyzico-stage12-server.ts?legacy');
   const op=stage12IyzicoOperationKeys(await repo.scope(c.intentId,c.customerId),'capture',c.jobId).operationId;
   await rpc('t100_bind_finance_operation',{p_id:f.id,p_reservation:c.reservation,p_operation_id:op});
   await assert.rejects(new Legacy(adapter,repo,env).capture(c.intentId,c.customerId,{jobId:c.jobId,ip:'127.0.0.1'}));
   console.log('legacy claim failure',errors);
   assert.equal(errors.length,1);
   assert.deepEqual(claims,['5000.00']);
   assert.deepEqual(errors.shift(),['finance_iyzico_claim_operation','ERROR:  T100 finance operation outside reserved purpose']);
   await rpc('t100_record_finance_result',{p_id:f.id,p_reservation:c.reservation,p_operation_id:op,p_outcome:'unknown'});
  }
  if(mode==='crash'){
   const real=db.rpc;
   db.rpc=async(n,a)=>{
    if(n==='finance_iyzico_finalize_operation'||n==='t100_record_finance_result')throw Error('process interrupted');
    return real(n,a);
   };
  }
  if(mode==='race')await Promise.all([call(),call()]);else await call();
  if(mode==='crash'||mode==='repeat'||mode==='lost'||mode==='historical'){
   globalThis.localF11=new IyzicoStage12Server(adapter,new IyzicoStage12Repository({rpc}),env);
   await processT100Finalization({rpc},f.id,'iyzico');
  }
  const s=snapshot(f);
  console.log(mode,{claims,sent,returned},JSON.stringify(s),errors);
  assert.deepEqual(errors,[]);
  assert.equal(s.price,price);assert.equal(s.amount,price);assert.equal(s.approved,'yes');assert.ok(s.bound);
  const blocked=!!bad[mode]||['historical','token'].includes(mode);
  const paid=!blocked&&!['lost','crash'].includes(mode);
  assert.deepEqual(sent,blocked?[]:[price.toFixed(2)]);
  assert.equal(s.ops,blocked?0:1);
  if(mode==='lost')assert.equal(s.captureState,'unknown');
  if(paid){
   assert.equal(s.captureState,'succeeded');
   assert.deepEqual(returned,[price.toFixed(2)]);
  }
  assert.equal(s.state,paid?'verified':mode==='crash'?'running':'unknown');
  for(const v of [s.captured,s.debit,s.credit])assert.equal(v,paid?price:0);
 });
}
