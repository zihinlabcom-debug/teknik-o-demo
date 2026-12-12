// T154 A6 — sub-merchant onboarding against a LOCAL, NETWORK-LESS Postgres replica (real A3 RPCs, fake provider).
// Not part of `npm test`. Usage:
//   T154_REPLICA_CONTAINER=<container> node --import ./tests/register-typescript.mjs tests/t154-submerchant-onboarding.replica.mjs
// The container must run with --network none; the script refuses anything else. It writes to that replica only.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {
  SubmerchantError,platformExternalId,
} from '../apps/customer/src/lib/finance/marketplace/submerchant-contract.ts';
import {SupabaseSubmerchantRepository} from '../apps/customer/src/lib/finance/marketplace/submerchant-repository.ts';
import {SubmerchantService} from '../apps/customer/src/lib/finance/marketplace/submerchant-service.ts';
import {runPlatformOperator} from '../apps/customer/src/lib/finance/marketplace/platform-submerchant-operator.ts';

const DOCKER=process.env.T154_DOCKER??'docker';
const C=process.env.T154_REPLICA_CONTAINER;
if(!C||!/^[a-z0-9-]{3,80}$/.test(C))throw new Error('T154_REPLICA_CONTAINER required');
const net=spawnSync(DOCKER,['inspect','-f','{{.HostConfig.NetworkMode}}',C],{encoding:'utf8'});
if(net.stdout.trim()!=='none')throw new Error(`replica must run with --network none (got ${net.stdout.trim()||net.stderr.trim()})`);

function psql(sql,role='postgres'){
  const r=spawnSync(DOCKER,['exec','-i',C,'psql','-U','postgres','-d','postgres','-v','ON_ERROR_STOP=1','-tA','-q'],
    {input:`${role==='postgres'?'':`set role ${role};\n`}${sql}`,encoding:'utf8'});
  return {ok:r.status===0,out:r.stdout.trim(),err:r.stderr.trim()};
}
const lit=v=>v===null||v===undefined?'NULL':typeof v==='number'?String(v):`'${String(v).replace(/'/g,"''")}'`;
const rpcClient={async rpc(name,args){
  if(!/^t154_[a-z_]+$/.test(name))throw new Error('rpc name');
  const named=Object.entries(args).map(([k,v])=>`${k}=>${lit(v)}`).join(',');
  const r=psql(`select to_jsonb(public.${name}(${named}));`,'service_role');
  if(!r.ok)return {data:null,error:{message:r.err}};
  return {data:r.out===''?null:JSON.parse(r.out),error:null};
}};
const repo=new SupabaseSubmerchantRepository(rpcClient);

function fakeProvider(plan){
  const calls={create:0,detail:0};
  const res=(op,input,over)=>({provider:'iyzico',operation:op,operationId:input.operationId,conversationId:input.conversationId,
    signatureVerified:false,retryable:false,...over});
  const ok=(input,type)=>({outcome:'accepted_unverified',errorCode:'unsigned_submerchant_response',
    submerchant:{subMerchantKey:`replica-key-${input.subMerchantExternalId}`,subMerchantExternalId:input.subMerchantExternalId,
      subMerchantType:type,ibanLast4:plan.ibanLast4}});
  return {calls,
    async submerchantCreate(input){calls.create+=1;await new Promise(r=>setTimeout(r,50));
      return res('submerchant_create',input,plan.create==='unknown'?{outcome:'unknown',errorCode:'transport_timeout'}:ok(input,plan.type));},
    async submerchantRetrieve(input){calls.detail+=1;
      return res('submerchant_retrieve',input,plan.detail==='unknown'?{outcome:'unknown',errorCode:'transport_timeout'}:ok(input,plan.type));},
  };
}
function syntheticIban(account){
  const bban=`000000${account.padStart(16,'0')}`;
  const numeric=(bban+'TR00').replace(/[A-Z]/g,c=>String(c.charCodeAt(0)-55));
  let r=0;for(const d of numeric)r=(r*10+Number(d))%97;
  return `TR${String(98-r).padStart(2,'0')}${bban}`;
}
function syntheticTckn(prefix9){
  const d=[...prefix9].map(Number);const odd=d[0]+d[2]+d[4]+d[6]+d[8],even=d[1]+d[3]+d[5]+d[7];
  const d10=((odd*7-even)%10+10)%10;const d11=(d.reduce((a,b)=>a+b,0)+d10)%10;return prefix9+d10+d11;
}
const IBAN=syntheticIban('7777');
const company={subMerchantType:'PRIVATE_COMPANY',name:'Sentetik Platform',email:'replica.platform@example.invalid',
  gsmNumber:'+905000000007',address:'Sentetik adres 7',iban:IBAN,taxOffice:'Sentetik VD',legalCompanyTitle:'Sentetik Platform Tic.'};
let seq=0;const newId=()=>`11111111-0000-4000-8000-${String(++seq).padStart(12,'0')}`;
const audit=[];
const deps=provider=>({repository:repo,provider,marketplaceEnabled:true,newId,now:()=>new Date(),audit:async e=>{audit.push(e);}});
const steps=[];const step=(name,fn)=>steps.push([name,fn]);
const CONFIRM=platformExternalId('sandbox');

// ---- replica setup: mirror TEST's runtime row (provider iyzico / sandbox / standard) -------------------------------
step('R0 replica runtime mirrors TEST and has no sub-merchants',async()=>{
  const r=psql(`update public.finance_runtime_config set provider='iyzico',gate_mode='test_only',environment='sandbox',
    iyzico_sandbox_enabled=true where id=1 and merchant_model='standard';
    select provider||'/'||environment||'/'||merchant_model from public.finance_runtime_config where id=1;
    select count(*) from public.finance_submerchants;`);
  assert.ok(r.ok,r.err);assert.deepEqual(r.out.split('\n'),['iyzico/sandbox/standard','0']);
});
step('R1 privileges: anon/authenticated cannot reserve; service_role can read',async()=>{
  for(const role of ['anon','authenticated']){
    const r=psql(`select public.t154_submerchant_reserve('sandbox','platform',null,'PRIVATE_COMPANY');`,role);
    assert.equal(r.ok,false);assert.match(r.err,/permission denied/);
  }
  assert.equal((await repo.get('sandbox','platform',null)),null);
});
step('R2 two concurrent registers with an unknown provider answer: one create, row submitted',async()=>{
  const p=fakeProvider({create:'unknown',detail:'unknown',type:'PRIVATE_COMPANY',ibanLast4:IBAN.slice(-4)});
  const results=await Promise.allSettled([runPlatformOperator('register',{confirm:CONFIRM,application:company},deps(p)),
    runPlatformOperator('register',{confirm:CONFIRM,application:company},deps(p))]);
  assert.equal(p.calls.create,1,'exactly one provider create');
  const row=await repo.get('sandbox','platform',null);
  assert.equal(row.status,'submitted');assert.equal(row.externalId,'hp-platform-sandbox');assert.equal(row.submerchantKey,null);
  assert.ok(results.some(r=>r.status==='fulfilled'&&r.value.outcome==='pending'));
});
step('R3 register again is refused (reconcile required); no provider call',async()=>{
  const p=fakeProvider({type:'PRIVATE_COMPANY',ibanLast4:IBAN.slice(-4)});
  await assert.rejects(runPlatformOperator('register',{confirm:CONFIRM,application:company},deps(p)),
    e=>e instanceof SubmerchantError&&e.code==='platform_reconcile_required');
  assert.deepEqual(p.calls,{create:0,detail:0});
});
step('R4 reconcile with an unknown detail read changes nothing',async()=>{
  const before=await repo.get('sandbox','platform',null);
  const p=fakeProvider({detail:'unknown',type:'PRIVATE_COMPANY',ibanLast4:IBAN.slice(-4)});
  const r=await runPlatformOperator('reconcile',{},deps(p));
  assert.equal(r.outcome,'pending');assert.deepEqual(p.calls,{create:0,detail:1});
  assert.equal((await repo.get('sandbox','platform',null)).revision,before.revision);
});
step('R5 reconcile with a matching detail read activates via the real RPCs; platform ready',async()=>{
  const p=fakeProvider({type:'PRIVATE_COMPANY',ibanLast4:IBAN.slice(-4)});
  const r=await runPlatformOperator('reconcile',{},deps(p));
  assert.equal(r.outcome,'active');assert.equal(r.platformReady,true);assert.deepEqual(p.calls,{create:0,detail:1});
  const db=psql(`select status, submerchant_key is not null, last_verified_at is not null, verified_evidence_operation_id like 'sm-detail-%',
    iban_last4 from public.finance_submerchants where role='platform';`);
  assert.equal(db.out,`active|t|t|t|${IBAN.slice(-4)}`);
});
step('R6 register when active: already_active, no provider call, still one row',async()=>{
  const p=fakeProvider({type:'PRIVATE_COMPANY',ibanLast4:IBAN.slice(-4)});
  const r=await runPlatformOperator('register',{confirm:CONFIRM,application:company},deps(p));
  assert.equal(r.outcome,'already_active');assert.deepEqual(p.calls,{create:0,detail:0});
  assert.equal(psql(`select count(*) from public.finance_submerchants where role='platform';`).out,'1');
});
step('R7 technician path (same service as /api/technician/odeme-hesabi) on a real active technician',async()=>{
  const t=psql(`select u.id from auth.users u where public.stage10_active_role(u.id,'technician') order by u.created_at limit 1;`);
  assert.ok(t.ok&&/^[0-9a-f-]{36}$/.test(t.out),'an active technician exists in the replica');
  const iban=syntheticIban('8888');
  const p=fakeProvider({type:'PERSONAL',ibanLast4:iban.slice(-4)});
  const svc=new SubmerchantService(repo,p,{environment:'sandbox',marketplaceEnabled:true,newId});
  const r=await svc.registerTechnician(t.out,{subMerchantType:'PERSONAL',name:'Sentetik Usta',email:'replica.tech@example.invalid',
    gsmNumber:'+905000000008',address:'Sentetik adres 8',iban,contactName:'Sentetik',contactSurname:'Usta',identityNumber:syntheticTckn('100000008')});
  assert.equal(r.outcome,'active');assert.deepEqual(p.calls,{create:1,detail:1});
  const again=await svc.registerTechnician(t.out,{subMerchantType:'PERSONAL',name:'Sentetik Usta',email:'replica.tech@example.invalid',
    gsmNumber:'+905000000008',address:'Sentetik adres 8',iban,contactName:'Sentetik',contactSurname:'Usta',identityNumber:syntheticTckn('100000008')});
  assert.equal(again.outcome,'already_active');assert.equal(p.calls.create,1);
  const elig=await repo.eligibility('sandbox',t.out);assert.equal(elig.eligible,true);
  // marketplace flag off in the route process: no reservation, no provider call
  const off=new SubmerchantService(repo,p,{environment:'sandbox',marketplaceEnabled:false,newId});
  const before=p.calls.create+p.calls.detail;
  await assert.rejects(off.registerTechnician(t.out,{subMerchantType:'PERSONAL',name:'Sentetik Usta',email:'replica.tech@example.invalid',
    gsmNumber:'+905000000008',address:'Sentetik adres 8',iban,contactName:'Sentetik',contactSurname:'Usta',identityNumber:syntheticTckn('100000008')}),
    e=>e.code==='marketplace_disabled');
  assert.equal(p.calls.create+p.calls.detail,before);
});
step('R8 audit and results never contain the key or the application',async()=>{
  const text=JSON.stringify(audit);
  for(const p of ['replica-key-',IBAN,'replica.platform@example.invalid','+905000000007'])assert.ok(!text.includes(p),p);
  assert.ok(audit.length>=8);
});
step('R9 model stays standard; no finance rows touched',async()=>{
  const r=psql(`select merchant_model from public.finance_runtime_config where id=1;
    select count(*) from public.finance_payment_items; select count(*) from public.finance_payout_assignments;`);
  assert.deepEqual(r.out.split('\n'),['standard','0','0']);
});

let failed=0;
for(const [name,fn] of steps){
  try{await fn();process.stdout.write(`ok   ${name}\n`);}
  catch(e){failed+=1;process.stdout.write(`FAIL ${name}: ${e.message.split('\n')[0]}\n`);}
}
process.stdout.write(`\n${steps.length-failed}/${steps.length} passed\n`);
process.exitCode=failed?1:0;
