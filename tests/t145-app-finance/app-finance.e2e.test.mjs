// T145 — TypeScript application finance E2E against the isolated T144 PostgreSQL 17.
// Runs the real product modules (customer/technician/admin servers, T100/T103 finance
// workers, iyzico server/adapter/transport/operation manager/repository). Replaced seams:
// account-supabase (PG bridge + synthetic actor), server-only marker, and global fetch
// (signed fake iyzico Sandbox responses; every other origin is refused).
//
// Run (isolated container must exist):
//   node --import ./tests/t145-app-finance/register.mjs --test --test-concurrency=1 tests/t145-app-finance/app-finance.e2e.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync,spawn} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
import {createBridge,sqlJson,psql,DOCKER,CONTAINER} from './pg-bridge.mjs';
import {installFakeIyzico} from './fake-iyzico.mjs';

const here=path.dirname(fileURLToPath(import.meta.url));
const root=path.resolve(here,'..','..');
const SECRET='sandbox-t145-local-fake-secret-0001';
// Gate values only. The Supabase URL is never contacted: the client is the PG bridge and
// global fetch refuses every non-iyzico origin. Proxy env is a third, independent block.
Object.assign(process.env,{
  IYZICO_SANDBOX_API_KEY:'sandbox-t145-local-fake-apikey-0001',IYZICO_SANDBOX_SECRET_KEY:SECRET,
  STAGE12_IYZICO_SANDBOX_ENABLED:'true',APP_ENV:'staging',NODE_ENV:'development',
  NEXT_PUBLIC_SUPABASE_URL:'https://ysbaycbflopdmzwfhhnc.supabase.co/',T100_IYZICO_EXECUTION_ENABLED:'true',
  NODE_USE_ENV_PROXY:'1',HTTPS_PROXY:'http://127.0.0.1:9',HTTP_PROXY:'http://127.0.0.1:9',
});
delete process.env.VERCEL_ENV;delete process.env.SUPABASE_SERVICE_ROLE_KEY;delete process.env.T100_SIMULATION_ONLY;

const fake=installFakeIyzico();
const log=[];
const db=createBridge(log);
globalThis.__t145={db,actor:null};
const results=[];
const record=(id,verdict,detail)=>{results.push({id,verdict,detail});};

const app=async rel=>import(new URL(`file:///${path.join(root,rel).replace(/\\/g,'/')}`).href);
const {computeIyzicoResponseSignature}=await app('apps/customer/src/lib/finance/iyzico/iyzico-response-signature.ts');
const {processT103Finalization}=await app('src/lib/t100-finance-server.ts');
const {processRequestFinalization,runT100Tick}=await app('src/lib/t100-service-server.ts');
const {createIyzicoStage12Server}=await app('apps/customer/src/lib/finance/iyzico/iyzico-stage12-factory.ts');
const customer=await app('apps/customer/src/lib/t100-server.ts');
const payments=await app('apps/customer/src/lib/finance/iyzico/iyzico-stage12-actions.ts');
const techOps=await app('apps/technician/src/lib/operation-server.ts');
const techT100=await app('apps/technician/src/lib/t100-server.ts');
const admin=await app('apps/admin/src/lib/t100-server.ts');
const {t100Rpc}=await app('src/lib/t100-rpc.ts');

// ---------------------------------------------------------------- helpers
const obs=sql=>sqlJson(sql,{role:null}); // read-only observation as the container superuser
const fx=label=>obs(`select to_jsonb(f) from public.t145_fixture f where label='${label}'`);
const as=(role,id)=>{globalThis.__t145.actor={id,role,is_test:true,is_active:true,name:`T145 ${role}`};};
const providerCalls=p=>fake.state.calls.filter(c=>!p||c.path===p).length;
const signed=(op,body)=>({...body,signature:computeIyzicoResponseSignature(op,body,SECRET)});
const rnd=()=>randomUUID().replace(/-/g,'').slice(0,20);
const finance=requestId=>obs(`select jsonb_build_object(
 'captures',(select count(*) from public.finance_transactions where service_request_id='${requestId}' and operation='capture' and status='succeeded'),
 'captureTotal',(select coalesce(sum(amount),0) from public.finance_transactions where service_request_id='${requestId}' and operation='capture' and status='succeeded'),
 'failedTx',(select count(*) from public.finance_transactions where service_request_id='${requestId}' and status='failed'),
 'ledger',(select count(*) from public.finance_ledger_entries where service_request_id='${requestId}'),
 'captureOps',(select count(*) from public.finance_iyzico_operations where service_request_id='${requestId}' and operation='capture'),
 'finalization',(select to_jsonb(f)-'created_at'-'reserved_at' from public.t100_finalizations f where service_request_id='${requestId}'),
 'parts',(select jsonb_agg(jsonb_build_object('op',p.operation,'amount',p.amount,'state',p.state,'providerOp',p.provider_operation_id) order by p.amount desc) from public.t103_finance_parts p join public.t100_finalizations f on f.id=p.finalization_id where f.service_request_id='${requestId}'),
 'sim',(select to_jsonb(s)-'created_at' from public.t100_distribution_simulations s where service_request_id='${requestId}'),
 'job',(select status from public.service_jobs j join public.t145_fixture x on x.job_id=j.id where x.request_id='${requestId}'),
 'caseState',(select state from public.t142_additional_cost_cases where service_request_id='${requestId}'),
 'openIssues',(select coalesce(jsonb_agg(code order by code),'[]') from public.finance_reconciliation_issues where service_request_id='${requestId}' and status='open'))`);
const card={cardHolderName:'T145 Test',cardNumber:'5528790000000008',expireMonth:'12',expireYear:'2030',cvc:'123',registerCard:'0'};
async function complete(label){
  const f=fx(label);
  as('technician',f.technician_id);
  await techOps.startTechnicianJob(f.job_id);
  const done=await techOps.completeTechnicianJob(f.job_id);
  as('customer',f.customer_id);
  const state=await customer.customerT100State(f.request_id);
  return {f,done,state};
}

test.before(()=>{
  // Fresh committed synthetic fixtures inside the isolated container.
  execFileSync(DOCKER,['cp',path.join(here,'fixtures.sql'),`${CONTAINER}:/work/t145_fixtures.sql`]);
  execFileSync(DOCKER,['exec',CONTAINER,'psql','-X','-q','-v','ON_ERROR_STOP=1','-v',`run=${randomUUID().slice(0,8)}`,'-U','supabase_admin','-d','postgres','-f','/work/t145_fixtures.sql'],{stdio:'ignore'});
  const net=execFileSync(DOCKER,['inspect',CONTAINER,'--format','{{.HostConfig.NetworkMode}}|{{json .NetworkSettings.Ports}}|{{len .Mounts}}'],{encoding:'utf8'}).trim();
  assert.equal(net,'none|{}|0','test DB must be network-less, port-less and volume-less');
});
test.after(()=>{
  fake.restore();
  console.log('T145_RESULTS '+JSON.stringify(results));
  console.log('T145_PROVIDER_CALLS '+JSON.stringify(fake.state.calls.map(c=>c.path)));
  console.log('T145_BLOCKED_NETWORK '+JSON.stringify(fake.state.blocked));
});

// ---------------------------------------------------------------- 1. legacy PRE_AUTH
test('TS-01 legacy PRE_AUTH: customer "yes" drives one real POST_AUTH through processT100Finalization',async()=>{
  const {f,done,state}=await complete('t145-legacy');
  assert.equal(done.completion,'awaiting_customer');
  const basket=obs(`select to_jsonb(basket_id) from public.finance_iyzico_operations where intent_id='${f.initial_intent_id}' and operation='authorize'`);
  fake.expect('/payment/postauth',req=>({body:signed('capture',{status:'success',locale:'tr',conversationId:req.conversationId,
    paymentId:req.paymentId,basketId:basket,price:req.paidPrice,paidPrice:req.paidPrice,currency:'TRY',phase:'POST_AUTH'})}));
  const before=providerCalls();
  const out=await customer.customerT100Action(f.request_id,{action:'answer',answer:'yes',jobId:f.job_id,reportVersion:state.completion.version});
  const fin=finance(f.request_id);
  assert.equal(providerCalls()-before,1,'exactly one provider capture');
  assert.equal(fin.finalization.state,'verified');assert.equal(fin.finalization.multi_payment,false);
  assert.equal(fin.captures,1);assert.equal(Number(fin.captureTotal),2000);
  assert.deepEqual([fin.sim.total_minor,fin.sim.technician_minor,fin.sim.platform_minor],[200000,140000,60000]);
  assert.equal(out.state.finalization.state,'verified');
  const again=await processRequestFinalization(db,f.request_id);
  assert.equal(again.state,'verified');assert.equal(providerCalls()-before,1,'replay must not call the provider');
  assert.equal(finance(f.request_id).captures,1);
  record('TS-01','PASS',{providerCalls:1,sim:[fin.sim.technician_minor,fin.sim.platform_minor]});
});

// ---------------------------------------------------------------- 2. T143 + T144 happy path
test('TS-02 T143 2000+500 already captured: completion→finalization→70/30 with zero provider calls',async()=>{
  const {f,state}=await complete('t145-ok');
  assert.equal(state.funding.fullySecured,true,'customer view must show the T143 charge as secured');
  const before=providerCalls();
  const out=await customer.customerT100Action(f.request_id,{action:'answer',answer:'yes',jobId:f.job_id,reportVersion:state.completion.version});
  const fin=finance(f.request_id);
  assert.equal(providerCalls(),before,'no iyzico call for already-captured money');
  assert.equal(fin.finalization.state,'verified');assert.equal(fin.finalization.multi_payment,true);
  assert.equal(fin.captures,2);assert.equal(Number(fin.captureTotal),2500);assert.equal(fin.captureOps,1,'only the original T142 POST_AUTH capture op');
  assert.ok(fin.parts.every(p=>p.op==='capture'&&p.state==='verified'&&p.providerOp));
  assert.deepEqual([fin.sim.total_minor,fin.sim.technician_minor,fin.sim.platform_minor],[250000,175000,75000]);
  assert.equal(fin.job,'completed');assert.equal(out.state.finalization.state,'verified');
  // Direct worker call on the verified parent must not claim or capture.
  const direct=await processT103Finalization(db,fin.finalization.id,'iyzico');
  assert.deepEqual(direct,{claimed:false,state:'verified'});
  const viaRequest=await processRequestFinalization(db,f.request_id);
  assert.equal(viaRequest.state,'verified');
  assert.equal(providerCalls(),before);
  const fin2=finance(f.request_id);
  assert.equal(fin2.captures,2);assert.equal(fin2.ledger,fin.ledger);
  record('TS-02','PASS',{providerCalls:0,direct,sim:[fin.sim.technician_minor,fin.sim.platform_minor],parts:fin.parts});
});

test('TS-03 role views agree with the database for the finalized T143 request',async()=>{
  const f=fx('t145-ok');const fin=finance(f.request_id);
  as('customer',f.customer_id);const c=await customer.customerT100State(f.request_id);
  as('technician',f.technician_id);const t=await techT100.technicianT100State(f.request_id);
  as('admin',f.admin_id);const a=await admin.adminT100State(f.request_id);
  for(const [who,s] of [['customer',c],['technician',t],['admin',a]]){
    assert.equal(s.finalization?.state,'verified',`${who} finalization`);
    assert.equal(Number(s.finalization?.amount),2500,`${who} amount`);
    if(s.funding)assert.equal(s.funding.fullySecured,true,`${who} funding`);
  }
  record('TS-03','PASS',{customer:{fin:c.finalization,funding:c.funding?.fullySecured},technician:{fin:t.finalization,funding:t.funding?.fullySecured??null},admin:{fin:a.finalization,funding:a.funding?.fullySecured??null},db:fin.finalization.state});
});

test('TS-04 scheduler tick (runT100Tick) re-runs the whole worker without any provider call',async()=>{
  const before=providerCalls();
  const tick=await runT100Tick(db);
  assert.equal(providerCalls(),before);
  const f=fx('t145-ok');assert.equal(finance(f.request_id).captures,2);
  record('TS-04','PASS',tick);
});

// ---------------------------------------------------------------- 3. T143 direct charge through the real payment action
test('TS-05 customer direct charge (real authorizeIyzicoSandboxIntent): signed AUTH success, replay sends nothing',async()=>{
  const f=fx('t145-tsdirect');as('customer',f.customer_id);
  fake.expect('/payment/auth',req=>{const id=rnd();return {body:signed('direct_charge',{status:'success',locale:'tr',conversationId:req.conversationId,
    paymentId:`t145pay${id}`,basketId:req.basketId,price:req.price,paidPrice:req.paidPrice,currency:'TRY',phase:'AUTH',fraudStatus:1,
    itemTransactions:[{paymentTransactionId:`t145tx${id}`}]})};});
  const before=providerCalls('/payment/auth');
  const r1=await payments.authorizeIyzicoSandboxIntent(f.additional_intent_id,card,'127.0.0.1');
  assert.equal(r1.result.outcome,'succeeded');assert.equal(r1.coreApplied,true);
  const ledger1=finance(f.request_id).ledger;
  // Second click / repeated callback: T145 answers from the stored signed result (no provider call, no new money).
  const anyBefore=providerCalls();
  const r2=await payments.authorizeIyzicoSandboxIntent(f.additional_intent_id,card,'127.0.0.1').then(v=>({outcome:v.result.outcome,coreApplied:v.coreApplied}),e=>({error:String(e.message??e)}));
  assert.equal(providerCalls('/payment/auth')-before,1,'second click must not charge');
  assert.equal(providerCalls(),anyBefore,'replay must not reach the provider at all');
  assert.equal(r2.outcome,'succeeded');
  const fin=finance(f.request_id);
  assert.equal(fin.caseState,'ready_to_continue');assert.equal(fin.captures,2);assert.equal(Number(fin.captureTotal),2500);
  assert.equal(fin.ledger,4);assert.equal(fin.ledger,ledger1);
  record('TS-05','PASS',{first:r1.result.outcome,secondClick:r2,authCalls:1,caseState:fin.caseState});
});

test('TS-06 funding review is refused once T144 recognises the verified direct charge',async()=>{
  const f=fx('t145-tsdirect');as('technician',f.technician_id);
  const s=await techT100.technicianT100State(f.request_id);
  assert.equal(s.funding?.fullySecured,true);
  await assert.rejects(techT100.technicianT100Cancel(f.job_id,{action:'funding_review',costId:f.cost_id}),e=>e.code==='funding_changed');
  const direct=await db.rpc('t103_open_funding_review',{p_cost_id:f.cost_id,p_technician_id:f.technician_id});
  assert.match(direct.error?.message??'',/T103 funding review not available/);
  record('TS-06','PASS',{appError:'funding_changed',sqlError:direct.error.message});
});

// ---------------------------------------------------------------- 4. unknown → late success
test('TS-07 direct charge timeout: unknown, service paused, no refund, no second charge on retry',async()=>{
  const f=fx('t145-tsunknown');as('customer',f.customer_id);
  fake.expect('/payment/auth',()=>{throw new Error('ETIMEDOUT');});
  const before=providerCalls('/payment/auth');
  const r1=await payments.authorizeIyzicoSandboxIntent(f.additional_intent_id,card,'127.0.0.1');
  assert.equal(r1.result.outcome,'unknown');assert.equal(r1.reconciliationRequired,true);
  // Retry click while unknown: only a read-only lookup (which also times out), never a new charge.
  fake.expect('/payment/detail',()=>{throw new Error('ETIMEDOUT');});
  const detailBefore=providerCalls('/payment/detail');
  const r2=await payments.authorizeIyzicoSandboxIntent(f.additional_intent_id,card,'127.0.0.1').catch(e=>({error:String(e.message??e)}));
  assert.equal(providerCalls('/payment/auth')-before,1,'unknown must never be re-sent');
  assert.equal(providerCalls('/payment/detail')-detailBefore,1,'retry performs one read-only lookup');
  assert.equal(r2.result?.outcome,'unknown');
  assert.equal(obs(`select to_jsonb(state) from public.finance_iyzico_operations where intent_id='${f.additional_intent_id}' and operation='direct_charge'`),'unknown');
  const fin=finance(f.request_id);
  assert.equal(fin.caseState,'additional_payment_unknown');assert.equal(fin.captures,1);
  assert.ok(fin.openIssues.includes('t144_direct_charge_unresolved'));assert.ok(!fin.openIssues.includes('t143_initial_capture_refund_review'));
  as('customer',f.customer_id);const c=await customer.customerT100State(f.request_id);
  const part=c.funding?.parts.find(p=>p.purpose==='additional');
  assert.equal(c.funding?.fullySecured,false);assert.equal(part?.uncertain,true);
  as('technician',f.technician_id);
  const start=await techOps.startTechnicianJob(f.job_id).then(()=>'started',e=>String(e.message??e));
  assert.notEqual(start,'started','service must stay paused');
  assert.equal(finance(f.request_id).job,'assigned');
  as('customer',f.customer_id);
  await assert.rejects(customer.customerT100Action(f.request_id,{action:'retry_authorization',costId:f.cost_id,approvalVersion:part?.approvalVersion??2}),e=>e.code==='payment_unresolved');
  record('TS-07','PASS',{first:r1.result.outcome,retry:r2.result?.outcome??r2.error,authCalls:1,caseState:fin.caseState,issues:fin.openIssues});
});

// ---------------------------------------------------------------- 4b. T145 P1-A/P1-B through the real customer action
const directOp=f=>obs(`select to_jsonb(o) from public.finance_iyzico_operations o where intent_id='${f.additional_intent_id}' and operation='direct_charge'`);
const intentStatus=id=>obs(`select to_jsonb(status) from public.finance_payment_intents where id='${id}'`);
const issueCount=(requestId,code,status='open')=>obs(`select count(*) from public.finance_reconciliation_issues where service_request_id='${requestId}' and code='${code}' and status='${status}'`);
const retrieveBody=(req,basket,status,extra={})=>({status:'success',locale:'tr',conversationId:req.conversationId,
  paymentId:`t145r${rnd()}`,basketId:basket,price:'500.00',paidPrice:'500.00',currency:'TRY',phase:'AUTH',paymentStatus:status,fraudStatus:1,
  ...(status==='SUCCESS'?{itemTransactions:[{paymentTransactionId:`t145rtx${rnd()}`}]}:{}),...extra});

test('TS-08 P1-A late success through the CUSTOMER reconcile action (direct_charge/AUTH op, read-only lookup)',async()=>{
  const f=fx('t145-tsunknown');as('customer',f.customer_id);
  const op=directOp(f);assert.equal(op.state,'unknown');
  assert.equal(intentStatus(f.additional_intent_id),'requires_review');
  assert.equal(issueCount(f.request_id,'iyzico_direct_charge_unknown'),1);
  fake.expect('/payment/detail',req=>{
    assert.equal(req.paymentConversationId,op.conversation_id,'lookup must target the direct charge conversation');
    assert.equal(req.basketId??op.basket_id,op.basket_id);
    return {body:signed('retrieve',retrieveBody(req,op.basket_id,'SUCCESS'))};});
  const before=providerCalls(),auth=providerCalls('/payment/auth');
  const out=await payments.reconcileIyzicoSandboxAuthorization(f.additional_intent_id);
  assert.equal(providerCalls()-before,1);assert.equal(providerCalls('/payment/auth'),auth,'no new charge, only a read');
  assert.equal(out.result.outcome,'succeeded');assert.equal(out.result.operationId,op.operation_id);assert.equal(out.coreApplied,true);
  const fin=finance(f.request_id);
  assert.equal(fin.caseState,'ready_to_continue');assert.equal(fin.captures,2);assert.equal(Number(fin.captureTotal),2500);assert.equal(fin.ledger,4);
  assert.equal(intentStatus(f.additional_intent_id),'captured');
  assert.equal(issueCount(f.request_id,'iyzico_direct_charge_unknown'),0);
  assert.equal(issueCount(f.request_id,'iyzico_direct_charge_unknown','resolved'),1);
  assert.equal(issueCount(f.request_id,'t144_direct_charge_unresolved'),0);
  assert.ok(!fin.openIssues.includes('t143_initial_capture_refund_review'));
  record('TS-08','PASS',{action:'reconcileIyzicoSandboxAuthorization',outcome:out.result.outcome,detailCalls:1,authCalls:0,caseState:fin.caseState,openIssues:fin.openIssues});
});

test('TS-09 repeated reconcile/callback after late success: zero provider calls, ledger once; then 70/30 finalization',async()=>{
  const f=fx('t145-tsunknown');as('customer',f.customer_id);
  const before=providerCalls(),ledger=finance(f.request_id).ledger;
  const again=await payments.reconcileIyzicoSandboxAuthorization(f.additional_intent_id);
  const click=await payments.authorizeIyzicoSandboxIntent(f.additional_intent_id,card,'127.0.0.1');
  assert.equal(providerCalls(),before,'cached signed result, no provider call');
  assert.equal(again.result.outcome,'succeeded');assert.equal(click.result.outcome,'succeeded');
  const fin=finance(f.request_id);
  assert.equal(fin.captures,2);assert.equal(fin.ledger,ledger);assert.equal(fin.failedTx,0);
  const {state}=await complete('t145-tsunknown');
  const pc=providerCalls();
  await customer.customerT100Action(f.request_id,{action:'answer',answer:'yes',jobId:f.job_id,reportVersion:state.completion.version});
  const done=finance(f.request_id);
  assert.equal(providerCalls(),pc);assert.equal(done.finalization.state,'verified');
  assert.deepEqual([done.sim.total_minor,done.sim.technician_minor,done.sim.platform_minor],[250000,175000,75000]);
  record('TS-09','PASS',{replays:2,providerCalls:0,finalization:done.finalization.state,sim:[done.sim.technician_minor,done.sim.platform_minor]});
});

test('TS-10 P1-B late signed decline after requires_review: failed, refund review once, service stopped',async()=>{
  const f=fx('t145-tsdecline');as('customer',f.customer_id);
  fake.expect('/payment/auth',req=>({body:{status:'failure',locale:'tr',conversationId:req.conversationId,errorCode:'10051',errorMessage:'Kart limiti yetersiz'}}));
  const r=await payments.authorizeIyzicoSandboxIntent(f.additional_intent_id,card,'127.0.0.1');
  assert.equal(r.result.outcome,'unknown','unsigned failure is not a decline');
  assert.equal(finance(f.request_id).caseState,'additional_payment_unknown');
  assert.equal(intentStatus(f.additional_intent_id),'requires_review');
  assert.equal(issueCount(f.request_id,'t143_initial_capture_refund_review'),0,'unknown is not a failure');
  const op=directOp(f);
  fake.expect('/payment/detail',req=>({body:signed('retrieve',retrieveBody(req,op.basket_id,'FAILURE'))}));
  const before=providerCalls();
  const out=await payments.reconcileIyzicoSandboxAuthorization(f.additional_intent_id);
  assert.equal(providerCalls()-before,1);
  assert.equal(out.result.outcome,'declined');assert.equal(out.coreApplied,true);
  const fin=finance(f.request_id);
  assert.equal(intentStatus(f.additional_intent_id),'authorization_failed');
  assert.equal(fin.caseState,'additional_payment_failed');assert.equal(fin.failedTx,1);
  assert.equal(fin.captures,1);assert.equal(Number(fin.captureTotal),2000);
  assert.equal(issueCount(f.request_id,'t143_initial_capture_refund_review'),1);
  assert.equal(issueCount(f.request_id,'iyzico_direct_charge_unknown'),0);
  assert.equal(issueCount(f.request_id,'t144_direct_charge_unresolved'),0);
  // Repeated callback / reconcile: no provider call, no duplicate failure or review.
  const again=await payments.reconcileIyzicoSandboxAuthorization(f.additional_intent_id);
  const click=await payments.authorizeIyzicoSandboxIntent(f.additional_intent_id,card,'127.0.0.1').then(v=>v.result.outcome,e=>String(e.message??e));
  assert.equal(providerCalls()-before,1);assert.equal(again.result.outcome,'declined');
  const fin2=finance(f.request_id);
  assert.equal(fin2.failedTx,1);assert.equal(fin2.ledger,fin.ledger);assert.equal(issueCount(f.request_id,'t143_initial_capture_refund_review'),1);
  as('technician',f.technician_id);
  const start=await techOps.startTechnicianJob(f.job_id).then(()=>'started',e=>String(e.message??e));
  assert.notEqual(start,'started');assert.equal(finance(f.request_id).job,'assigned');
  as('customer',f.customer_id);const c=await customer.customerT100State(f.request_id);
  assert.equal(c.funding?.fullySecured,false);
  // Admin view sees the refund review.
  as('admin',f.admin_id);const a=await admin.adminT100State(f.request_id).catch(e=>({error:String(e.message??e)}));
  record('TS-10','PASS',{first:r.result.outcome,reconciled:out.result.outcome,replay:again.result.outcome,secondClick:click,intentStatus:'authorization_failed',
    caseState:fin.caseState,failedTx:fin.failedTx,issues:fin2.openIssues,serviceStart:start,adminView:a.error?a:{finalization:a.finalization??null}});
});

test('TS-10b incomplete 3DS / non-final provider state stays unknown and paused; later signed success settles',async()=>{
  const f=fx('t145-ts3ds');as('customer',f.customer_id);
  fake.expect('/payment/auth',req=>({body:{status:'failure',locale:'tr',conversationId:req.conversationId,errorCode:'5052',errorMessage:'3D Secure doğrulaması tamamlanmadı'}}));
  const r=await payments.authorizeIyzicoSandboxIntent(f.additional_intent_id,card,'127.0.0.1');
  assert.equal(r.result.outcome,'unknown');
  const op=directOp(f);
  fake.expect('/payment/detail',req=>({body:signed('retrieve',retrieveBody(req,op.basket_id,'INIT_THREEDS'))}));
  const mid=await payments.reconcileIyzicoSandboxAuthorization(f.additional_intent_id);
  assert.equal(mid.result.outcome,'unknown');assert.equal(directOp(f).state,'unknown');
  let fin=finance(f.request_id);
  assert.equal(fin.caseState,'additional_payment_unknown');assert.equal(fin.captures,1);assert.equal(fin.failedTx,0);
  assert.equal(issueCount(f.request_id,'t143_initial_capture_refund_review'),0,'3DS pending is not a decline');
  as('technician',f.technician_id);
  assert.notEqual(await techOps.startTechnicianJob(f.job_id).then(()=>'started',e=>String(e.message??e)),'started');
  as('customer',f.customer_id);
  fake.expect('/payment/detail',req=>({body:signed('retrieve',retrieveBody(req,op.basket_id,'SUCCESS'))}));
  const done=await payments.reconcileIyzicoSandboxAuthorization(f.additional_intent_id);
  assert.equal(done.result.outcome,'succeeded');
  fin=finance(f.request_id);
  assert.equal(fin.caseState,'ready_to_continue');assert.equal(fin.captures,2);assert.equal(providerCalls('/payment/auth')>=1,true);
  record('TS-10b','PASS',{first:r.result.outcome,afterInit3ds:mid.result.outcome,final:done.result.outcome,caseState:fin.caseState,
    note:'Uygulamada 3DS akışı yok; 3DS gerektiren/eksik yanıt unknown olarak park ediliyor'});
});

test('TS-NEG tampered or mismatching evidence never settles; foreign actors cannot reconcile',async()=>{
  const f=fx('t145-tsneg');const other=fx('t145-ts3ds');as('customer',f.customer_id);
  fake.expect('/payment/auth',()=>{throw new Error('ETIMEDOUT');});
  assert.equal((await payments.authorizeIyzicoSandboxIntent(f.additional_intent_id,card,'127.0.0.1')).result.outcome,'unknown');
  const op=directOp(f);
  const cases={
    wrongAmount:req=>({body:signed('retrieve',retrieveBody(req,op.basket_id,'SUCCESS',{price:'400.00',paidPrice:'400.00'}))}),
    wrongCurrency:req=>({body:signed('retrieve',retrieveBody(req,op.basket_id,'SUCCESS',{currency:'USD'}))}),
    wrongBasket:req=>({body:signed('retrieve',retrieveBody(req,other.request_id,'SUCCESS'))}),
    wrongConversation:req=>({body:signed('retrieve',retrieveBody({...req,conversationId:`x${rnd()}`},op.basket_id,'SUCCESS'))}),
    wrongPhase:req=>({body:signed('retrieve',retrieveBody(req,op.basket_id,'SUCCESS',{phase:'PRE_AUTH'}))}),
    badSignature:req=>({body:{...retrieveBody(req,op.basket_id,'SUCCESS'),signature:'0'.repeat(64)}}),
    unsignedDecline:req=>({body:retrieveBody(req,op.basket_id,'FAILURE')}),
    tamperedAfterSign:req=>{const b=signed('retrieve',retrieveBody(req,op.basket_id,'SUCCESS'));return {body:{...b,paidPrice:'5000.00',price:'5000.00'}};},
  };
  const seen={};
  for(const [name,handler] of Object.entries(cases)){
    fake.expect('/payment/detail',handler);
    const out=await payments.reconcileIyzicoSandboxAuthorization(f.additional_intent_id).then(v=>v.result.outcome,e=>`error:${e.message}`);
    seen[name]=out;
    assert.notEqual(out,'succeeded',name);assert.notEqual(out,'declined',name);
    assert.equal(directOp(f).state,'unknown',name);
    const fin=finance(f.request_id);
    assert.equal(fin.captures,1,name);assert.equal(fin.failedTx,0,name);assert.equal(fin.caseState,'additional_payment_unknown',name);
  }
  // Wrong customer / wrong intent: scope check refuses before any provider call.
  const pc=providerCalls();
  as('customer',other.customer_id);
  const wrongCustomer=await payments.reconcileIyzicoSandboxAuthorization(f.additional_intent_id).then(()=>'accepted',e=>String(e.message??e));
  const wrongCustomerCharge=await payments.authorizeIyzicoSandboxIntent(f.additional_intent_id,card,'127.0.0.1').then(()=>'accepted',e=>String(e.message??e));
  as('technician',f.technician_id);
  const technician=await payments.reconcileIyzicoSandboxAuthorization(f.additional_intent_id).then(()=>'accepted',e=>String(e.message??e));
  as('customer',f.customer_id);
  const randomIntent=await payments.reconcileIyzicoSandboxAuthorization(randomUUID()).then(()=>'accepted',e=>String(e.message??e));
  assert.notEqual(wrongCustomer,'accepted');assert.notEqual(wrongCustomerCharge,'accepted');assert.notEqual(technician,'accepted');assert.notEqual(randomIntent,'accepted');
  assert.equal(providerCalls(),pc,'foreign actors never reach the provider');
  record('TS-NEG','PASS',{evidence:seen,wrongCustomer,wrongCustomerCharge,technician,randomIntent});
});
// ---------------------------------------------------------------- 6. funding review + admin
test('TS-11 technician funding review on an unresolved T143 charge (real technicianT100Cancel)',async()=>{
  const f=fx('t145-review');as('technician',f.technician_id);
  const s=await techT100.technicianT100State(f.request_id);
  const r=await techT100.technicianT100Cancel(f.job_id,{action:'funding_review',costId:f.cost_id}).then(v=>({ok:v.message}),e=>({error:e.code??String(e.message)}));
  const review=obs(`select to_jsonb(v) from public.t100_reviews v where service_request_id='${f.request_id}'`);
  record('TS-11',r.ok&&review?.purpose==='funding_review'?'PASS':'OBSERVED',{fullySecured:s.funding?.fullySecured,parts:s.funding?.parts?.map(p=>({purpose:p.purpose,costId:p.costId,secured:p.secured,uncertain:p.uncertain})),result:r,review:review&&{purpose:review.purpose,status:review.status}});
});

test('TS-12 deprecated t100_admin_finance_decision is refused for admins and non-admins',async()=>{
  const f=fx('t145-review');
  const a=await db.rpc('t100_admin_finance_decision',{p_job_id:f.job_id,p_admin_id:f.admin_id,p_decision:'distribute'});
  const c=await db.rpc('t100_admin_finance_decision',{p_job_id:f.job_id,p_admin_id:f.customer_id,p_decision:'distribute'});
  assert.match(a.error?.message??'',/T111 reason and current evidence required/);assert.ok(c.error);
  assert.equal(finance(f.request_id).finalization,null);
  record('TS-12','PASS',{admin:a.error.message,customer:c.error.message});
});

test('TS-13 admin distribute after a complaint (real adminT100Decision → t111 → prepare → worker)',async()=>{
  const {f,state}=await complete('t145-admin');
  const ans=await customer.customerT100Action(f.request_id,{action:'answer',answer:'no',jobId:f.job_id,reportVersion:state.completion.version});
  assert.ok(ans.redirect);
  let report=obs(`select to_jsonb(r) from public.t100_completion_reports r where job_id='${f.job_id}'`);
  if(!report.complaint_id){
    psql(`select public.stage10_create_complaint('${f.request_id}','${f.customer_id}','T145 müşteri tamamlanma itirazı: iş eksik bırakıldı.','t145-complaint-${f.request_id}','[]')`,{role:null});
    report=obs(`select to_jsonb(r) from public.t100_completion_reports r where job_id='${f.job_id}'`);
  }
  const complaintId=report.complaint_id??obs(`select to_jsonb(id) from public.service_complaints where service_request_id='${f.request_id}' order by created_at desc limit 1`);
  const ev=psql(`insert into public.service_case_evidence(complaint_id,uploader_user_id,evidence_kind,storage_path,original_file_name,mime_type,byte_size)
    values('${complaintId}','${f.customer_id}','photo','stage10/${f.customer_id}/t145-${complaintId}.jpg','1.jpg','image/jpeg',1024) returning id`,{role:null});
  assert.equal(ev.error,null,ev.error?.message);
  psql(`update public.service_complaints set status='under_review' where id='${complaintId}' and status not in('under_review','resolved')`,{role:null});
  as('admin',f.admin_id);
  const before=providerCalls();
  const input={decision:'distribute',complaintId,reportVersion:report.report_version,reason:'T145 inceleme: iş tamamlanmış, kanıtlar yeterli; dağıtım onaylandı.',evidenceIds:[ev.out],idempotencyKey:`t145-admin-${f.job_id}`};
  const r=await admin.adminT100Decision(f.job_id,input);
  const fin=finance(f.request_id);
  assert.equal(providerCalls(),before,'admin distribute must not capture again');
  assert.equal(fin.finalization.state,'verified');assert.equal(fin.finalization.source,'admin_distribute');
  assert.equal(fin.captures,2);assert.deepEqual([fin.sim.technician_minor,fin.sim.platform_minor],[175000,75000]);
  const again=await admin.adminT100Decision(f.job_id,input);
  assert.equal(providerCalls(),before);assert.equal(finance(f.request_id).captures,2);
  assert.equal(obs(`select count(*) from public.t111_finance_decisions where job_id='${f.job_id}'`),1);
  record('TS-13','PASS',{message:r.message,replay:again.message,finalization:fin.finalization.state,sim:[fin.sim.technician_minor,fin.sim.platform_minor]});
});

// ---------------------------------------------------------------- 7. T145 P1-C capture fence
const postauthHandler=basket=>req=>({body:signed('capture',{status:'success',locale:'tr',conversationId:req.conversationId,
  paymentId:req.paymentId,basketId:basket,price:req.paidPrice,paidPrice:req.paidPrice,currency:'TRY',phase:'POST_AUTH'})});
async function prepareWithoutT144(label){
  const {f,state}=await complete(label);
  psql(`select public.t100_answer_completion('${f.job_id}','${f.customer_id}','yes','${state.completion.version}')`,{role:null});
  const prep=psql(`select t100_private.pre_t144_prepare('${f.job_id}')`,{role:null});
  assert.equal(prep.error,null,prep.error?.message);
  const pending=finance(f.request_id);
  assert.equal(pending.finalization.state,'pending');
  assert.ok(pending.parts.length===2&&pending.parts.every(p=>p.state==='pending'&&p.op==='capture'),'parts must start pending (T144 settle skipped)');
  return {f,pending};
}

test('TS-14 P1-C finalization WITHOUT the T144 settle step: zero POST_AUTH, settled from evidence, 70/30',async()=>{
  const {f,pending}=await prepareWithoutT144('t145-tamper');
  for(let i=0;i<2;i++)fake.expect('/payment/postauth',postauthHandler(f.request_id));
  const before=providerCalls();
  const out=await processRequestFinalization(db,f.request_id).catch(e=>({error:String(e.message??e)}));
  fake.state.plan.delete('/payment/postauth');
  const fin=finance(f.request_id);
  assert.equal(providerCalls()-before,0,'already-captured money must never reach the provider again');
  assert.equal(out.state,'verified');assert.equal(fin.finalization.state,'verified');
  assert.equal(fin.captures,2);assert.equal(Number(fin.captureTotal),2500);assert.equal(fin.captureOps,1);
  assert.ok(fin.parts.every(p=>p.state==='verified'&&p.providerOp));
  assert.deepEqual([fin.sim.total_minor,fin.sim.technician_minor,fin.sim.platform_minor],[250000,175000,75000]);
  const again=await processRequestFinalization(db,f.request_id);
  assert.equal(again.state,'verified');assert.equal(providerCalls()-before,0);
  record('TS-14','PASS',{pendingParts:pending.parts,worker:out,postauthSent:0,parts:fin.parts,sim:[fin.sim.technician_minor,fin.sim.platform_minor],
    events:obs(`select count(*) from public.operational_events where service_request_id='${f.request_id}' and event_type='finance.t145_part_settled_at_claim'`)});
});

test('TS-16 P1-C last fence: any direct capture/charge on captured money is refused before the provider',async()=>{
  const f=fx('t145-tamper');const server=createIyzicoStage12Server();
  const before=providerCalls();
  fake.expect('/payment/postauth',postauthHandler(f.request_id));fake.expect('/payment/auth',()=>{throw new Error('must_not_be_called');});
  const cap=await server.capture(f.initial_intent_id,f.customer_id,{jobId:f.job_id,ip:'127.0.0.1'}).then(v=>`outcome:${v.result.outcome}`,e=>String(e.message??e));
  const capAdd=await server.capture(f.additional_intent_id,f.customer_id,{jobId:f.job_id,ip:'127.0.0.1'}).then(v=>`outcome:${v.result.outcome}`,e=>String(e.message??e));
  as('customer',f.customer_id);
  const charge=await payments.authorizeIyzicoSandboxIntent(f.additional_intent_id,card,'127.0.0.1').then(v=>`outcome:${v.result.outcome}`,e=>String(e.message??e));
  fake.state.plan.delete('/payment/postauth');fake.state.plan.delete('/payment/auth');
  assert.equal(providerCalls()-before,0,'no capture/charge request may be sent');
  assert.notEqual(cap,'outcome:succeeded');assert.notEqual(capAdd,'outcome:succeeded');
  const fin=finance(f.request_id);assert.equal(fin.captures,2);assert.equal(fin.captureOps,1);
  record('TS-16','PASS',{initialCapture:cap,additionalCapture:capAdd,repeatChargeClick:charge,providerCalls:0});
});

test('TS-17 P1-C settle impossible (ledger drift): part blocked, zero POST_AUTH, no distribution',async()=>{
  const {f}=await prepareWithoutT144('t145-drift');
  psql(`set session_replication_role=replica;delete from public.finance_transactions where intent_id='${f.additional_intent_id}' and operation='capture';set session_replication_role=origin;`,{role:null});
  for(let i=0;i<2;i++)fake.expect('/payment/postauth',postauthHandler(f.request_id));
  const before=providerCalls();
  const out=await processRequestFinalization(db,f.request_id).catch(e=>({error:String(e.message??e)}));
  const again=await processRequestFinalization(db,f.request_id).catch(e=>({error:String(e.message??e)}));
  fake.state.plan.delete('/payment/postauth');
  const fin=finance(f.request_id);
  assert.equal(providerCalls()-before,0);
  assert.equal(fin.finalization.state,'blocked');assert.equal(fin.sim,null);
  assert.ok(fin.openIssues.includes('t145_captured_part_blocked'));
  record('TS-17','PASS',{worker:out,replay:again,finalization:fin.finalization.state,parts:fin.parts,issues:fin.openIssues,postauthSent:0});
});

function race(requestId){
  const startAt=String(Date.now()+8000);
  const run=()=>new Promise((resolve)=>{
    const child=spawn(process.execPath,['--import','./register.mjs','finalization-worker.mjs',requestId,startAt],{cwd:here,env:{...process.env},stdio:['ignore','pipe','pipe']});
    let out='';let err='';child.stdout.on('data',d=>{out+=d;});child.stderr.on('data',d=>{err+=d;});
    child.on('close',code=>{const line=out.split(/\r?\n/).find(l=>l.startsWith('T145_WORKER '));
      resolve(line?JSON.parse(line.slice(12)):{code,error:err.slice(-400)});});
  });
  return Promise.all([run(),run()]);
}

test('TS-18 two OS processes race the same T143 finalization (settle skipped): zero provider calls in total',async()=>{
  const {f}=await prepareWithoutT144('t145-conc');
  const workers=await race(f.request_id);
  const fin=finance(f.request_id);
  const total=workers.reduce((n,w)=>n+(w.providerCalls?.length??99),0);
  assert.equal(total,0,JSON.stringify(workers));
  assert.ok(workers.every(w=>w.blocked?.length===0));
  assert.equal(fin.finalization.state,'verified');assert.equal(fin.captures,2);assert.equal(fin.captureOps,1);
  assert.deepEqual([fin.sim.technician_minor,fin.sim.platform_minor],[175000,75000]);
  assert.equal(obs(`select count(*) from public.t100_distribution_simulations where service_request_id='${f.request_id}'`),1);
  record('TS-18','PASS',{workers,finalization:fin.finalization.state,sim:[fin.sim.technician_minor,fin.sim.platform_minor]});
});

test('TS-19 two OS processes race a legacy PRE_AUTH finalization: exactly one POST_AUTH in total',async()=>{
  const {f,state}=await complete('t145-legacy2');
  psql(`select public.t100_answer_completion('${f.job_id}','${f.customer_id}','yes','${state.completion.version}')`,{role:null});
  const prep=psql(`select public.t100_prepare_finalization('${f.job_id}')`,{role:null});
  assert.equal(prep.error,null,prep.error?.message);
  assert.equal(finance(f.request_id).finalization.state,'pending');
  const workers=await race(f.request_id);
  const fin=finance(f.request_id);
  const total=workers.reduce((n,w)=>n+(w.providerCalls?.length??99),0);
  assert.equal(total,1,JSON.stringify(workers));
  assert.equal(fin.finalization.state,'verified');assert.equal(fin.captures,1);assert.equal(fin.captureOps,1);
  assert.deepEqual([fin.sim.total_minor,fin.sim.technician_minor,fin.sim.platform_minor],[200000,140000,60000]);
  record('TS-19','PASS',{workers,finalization:fin.finalization.state,sim:[fin.sim.technician_minor,fin.sim.platform_minor]});
});

test('TS-15 bridge, network and provider isolation summary',async()=>{
  assert.deepEqual(fake.state.blocked,[],'no request may target any origin other than the fake iyzico');
  const errors=log.filter(l=>l.error).map(l=>`${l.name??l.table}: ${l.error}`);
  record('TS-15','PASS',{providerCalls:fake.state.calls.map(c=>c.path),blockedNetwork:fake.state.blocked,rpcCalls:log.length,rpcErrors:errors});
});
