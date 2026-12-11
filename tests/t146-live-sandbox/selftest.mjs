// T146 harness self-tests (no network, no database, no product code).
// Run: node --test tests/t146-live-sandbox/selftest.mjs
// Deliberately NOT named *.test.mjs so the product `npm test` glob does not pick it up.
import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {evaluateGuard,assertDbFingerprint,presence,TEST_URL,TEST_REF,SANDBOX_ORIGIN,PREVIEW_ORIGIN} from './guard.mjs';
import {installNetwork,NetworkRefused,INVALID_PROBE_AUTH} from './net.mjs';

const here=path.dirname(fileURLToPath(import.meta.url));
const PROD='dvrjwsbfircyngjggdxx',OLD_STAGING='ygrvtndujbmeatexjdej';
const jwt=payload=>['eyJhbGciOiJIUzI1NiJ9',Buffer.from(JSON.stringify(payload)).toString('base64url'),'c2lnbmF0dXJl'].join('.');
const UUIDS=['11111111-1111-4111-8111-111111111111','22222222-2222-4222-8222-222222222222','33333333-3333-4333-8333-333333333333','44444444-4444-4444-8444-444444444444'];
// Synthetic, obviously fake values that only satisfy the *format* checks.
const base=()=>({NODE_ENV:'development',APP_ENV:'staging',NEXT_PUBLIC_SUPABASE_URL:TEST_URL,T100_SIMULATION_ONLY:'false',
  STAGE12_FAKE_FINANCE_ENABLED:'false',STAGE12_IYZICO_SANDBOX_ENABLED:'true',T100_IYZICO_EXECUTION_ENABLED:'true',
  IYZICO_SANDBOX_API_KEY:'sandbox-selftestFAKEapikey',IYZICO_SANDBOX_SECRET_KEY:'sandbox-selftestFAKEsecret',
  SUPABASE_SERVICE_ROLE_KEY:jwt({ref:TEST_REF,role:'service_role'}),
  T146_CUSTOMER_ID:UUIDS[0],T146_CUSTOMER2_ID:UUIDS[1],T146_TECHNICIAN_ID:UUIDS[2],T146_ADMIN_ID:UUIDS[3]});

test('G01 well-formed TEST/Sandbox configuration passes the live guard',()=>{
  const g=evaluateGuard(base(),'live');assert.equal(g.ok,true,g.violations.join(','));
});
test('G02 Production project reference is refused (URL, key or any variable)',()=>{
  for(const env of [{...base(),NEXT_PUBLIC_SUPABASE_URL:`https://${PROD}.supabase.co`},{...base(),SUPABASE_SERVICE_ROLE_KEY:jwt({ref:PROD,role:'service_role'})},{...base(),SOME_OTHER:`x-${PROD}`}]){
    const g=evaluateGuard(env,'live');assert.equal(g.ok,false);assert.ok(g.violations.some(v=>v.startsWith('forbidden_project_reference')||v.startsWith('supabase_url')||v==='service_role_key_not_for_test_project'),g.violations.join());
  }
});
test('G03 old Staging project reference is refused',()=>{
  const g=evaluateGuard({...base(),NEXT_PUBLIC_SUPABASE_URL:`https://${OLD_STAGING}.supabase.co`},'live');
  assert.equal(g.ok,false);assert.ok(g.violations.some(v=>v.startsWith('forbidden_project_reference')));
});
test('G04 TEST URL variants (trailing slash, http) are refused',()=>{
  for(const u of [`${TEST_URL}/`,TEST_URL.replace('https','http'),`https://${TEST_REF}.supabase.in`])
    assert.ok(evaluateGuard({...base(),NEXT_PUBLIC_SUPABASE_URL:u},'live').violations.includes('supabase_url_not_test_project'),u);
});
test('G05 non-Sandbox iyzico host and non-sandbox key format are refused',()=>{
  assert.ok(evaluateGuard({...base(),IYZICO_BASE_URL:'https://api.iyzipay.com'},'live').violations.includes('iyzico_base_url_not_sandbox'));
  assert.ok(evaluateGuard({...base(),IYZICO_SANDBOX_API_KEY:'live-key-format'},'live').violations.includes('iyzico_api_key_not_sandbox_format'));
  assert.ok(evaluateGuard({...base(),IYZICO_SANDBOX_SECRET_KEY:'x'},'live').violations.includes('iyzico_secret_key_not_sandbox_format'));
});
test('G06 wrong service key (anon role / other project) is refused',()=>{
  assert.ok(evaluateGuard({...base(),SUPABASE_SERVICE_ROLE_KEY:jwt({ref:TEST_REF,role:'anon'})},'live').violations.includes('service_role_key_wrong_role'));
  assert.ok(evaluateGuard({...base(),SUPABASE_SERVICE_ROLE_KEY:jwt({ref:'abcdefghijklmnopqrst',role:'service_role'})},'live').violations.includes('service_role_key_not_for_test_project'));
});
test('G07 runtime gates: fake finance, simulation-only, Vercel runtime, production NODE_ENV are refused',()=>{
  const cases={STAGE12_FAKE_FINANCE_ENABLED:['true','fake_finance_must_be_false'],T100_SIMULATION_ONLY:['true','simulation_only_must_be_false'],
    VERCEL_ENV:['production','vercel_runtime_not_allowed'],NODE_ENV:['production','node_env_must_be_development'],APP_ENV:['production','app_env_must_be_staging'],
    STAGE12_IYZICO_SANDBOX_ENABLED:['false','iyzico_sandbox_flag_must_be_true'],T100_IYZICO_EXECUTION_ENABLED:['false','iyzico_execution_flag_must_be_true']};
  for(const [k,[val,code]] of Object.entries(cases))assert.ok(evaluateGuard({...base(),[k]:val},'live').violations.includes(code),k);
});
test('G08 live mode requires every credential; dry mode only warns',()=>{
  const env=base();delete env.IYZICO_SANDBOX_SECRET_KEY;delete env.T146_ADMIN_ID;
  assert.deepEqual(evaluateGuard(env,'live').violations.filter(v=>v.startsWith('missing')).sort(),['missing:IYZICO_SANDBOX_SECRET_KEY','missing:T146_ADMIN_ID']);
  const d=evaluateGuard(env,'dry');assert.equal(d.ok,true);assert.ok(d.warnings.includes('missing:T146_ADMIN_ID'));
});
test('G09 local mode refuses real keys and any service-role key',()=>{
  const env={...base()};const g=evaluateGuard(env,'local');
  assert.ok(g.violations.includes('local_mode_refuses_real_keys'));assert.ok(g.violations.includes('local_mode_refuses_service_role_key'));
});
test('G10 presence() never returns values',()=>{
  const p=presence(base(),['IYZICO_SANDBOX_SECRET_KEY','MISSING_ONE']);
  assert.deepEqual(p,{IYZICO_SANDBOX_SECRET_KEY:'VAR',MISSING_ONE:'YOK'});
});

// ---------------------------------------------------------------- DB fingerprint
const fakeDb=(status,users)=>({rpc:async()=>({data:status,error:null}),
  from:()=>{let id;const b={select:()=>b,eq:(_k,v)=>{id=v;return b;},maybeSingle:async()=>({data:users[id]??null,error:null})};return b;}});
const OK_STATUS={enabled:true,gateMode:'test_only',provider:'iyzico',environment:'sandbox'};
test('D01 fingerprint accepts active is_test actors with the right roles',async()=>{
  await assertDbFingerprint(fakeDb(OK_STATUS,{a:{role:'customer',is_test:true,is_active:true}}),[['customer','a']]);
});
test('D02 fingerprint refuses non-test, inactive, wrong-role or missing actors',async()=>{
  for(const [u,code] of [[{role:'customer',is_test:false,is_active:true},'actor_not_active_test_account:customer'],[{role:'customer',is_test:true,is_active:false},'actor_not_active_test_account:customer'],
    [{role:'technician',is_test:true,is_active:true},'actor_role_mismatch:customer'],[null,'actor_missing:customer']])
    await assert.rejects(assertDbFingerprint(fakeDb(OK_STATUS,{a:u}),[['customer','a']]),new RegExp(code));
});
test('D03 fingerprint refuses a database whose gate is not test_only/iyzico/sandbox',async()=>{
  for(const s of [{...OK_STATUS,enabled:false},{...OK_STATUS,gateMode:'all'},{...OK_STATUS,environment:'production'},{...OK_STATUS,provider:'fake'}])
    await assert.rejects(assertDbFingerprint(fakeDb(s,{}),[]),/db_runtime_gate_not_test_sandbox/);
});

// ---------------------------------------------------------------- network fence
function withFence(opts,fn){
  const original=globalThis.fetch;const real=[];
  globalThis.fetch=async(input)=>{real.push(String(input?.url??input));return new Response('{"status":"success"}',{status:200});};
  const net=installNetwork(opts);
  return Promise.resolve(fn(net,real)).finally(()=>{net.restore();globalThis.fetch=original;});
}
const post=(u,h={})=>fetch(u,{method:'POST',headers:h,body:'{}'});
test('N01 dry-run blocks every iyzico call and every TEST write',()=>withFence({mode:'dry'},async(net,real)=>{
  await assert.rejects(post(`${SANDBOX_ORIGIN}/payment/preauth`),NetworkRefused);
  await assert.rejects(post(`${TEST_URL}/rest/v1/rpc/create_iyzico_payment_pending_service_request_v3`),{code:'supabase_write_blocked_in_dry_run'});
  await assert.rejects(fetch(`${TEST_URL}/rest/v1/users`,{method:'PATCH',body:'{}'}),{code:'supabase_write_blocked_in_dry_run'});
  await post(`${TEST_URL}/rest/v1/rpc/finance_iyzico_integration_status`);await fetch(`${TEST_URL}/rest/v1/users?select=id`);
  assert.equal(real.length,2);assert.equal(net.state.providerCalls.length,0);
}));
test('N02 production, old staging and unknown hosts are refused in every mode',async()=>{
  for(const mode of ['dry','live','local'])await withFence({mode,budget:{'/payment/preauth':5}},async(_n,real)=>{
    for(const u of [`https://${PROD}.supabase.co/rest/v1/users`,`https://${OLD_STAGING}.supabase.co/rest/v1/users`,'https://api.iyzipay.com/payment/preauth','https://example.com/'])
      await assert.rejects(fetch(u),{code:'origin_not_allowed'});
    assert.equal(real.length,0);
  });
});
test('N03 provider budget is hard: the call after the budget aborts the run',()=>withFence({mode:'live',budget:{'/payment/preauth':1}},async(net,real)=>{
  await post(`${SANDBOX_ORIGIN}/payment/preauth`);
  await assert.rejects(post(`${SANDBOX_ORIGIN}/payment/preauth`),{code:'provider_budget_exhausted'});
  await assert.rejects(post(`${SANDBOX_ORIGIN}/payment/detail`),{code:'run_aborted'});
  assert.equal(real.length,1);assert.match(net.state.aborted,/budget_exhausted/);
}));
test('N04 unknown iyzico paths are refused even with budget',()=>withFence({mode:'live',budget:{'/payment/preauth':3}},async(_n,real)=>{
  await assert.rejects(post(`${SANDBOX_ORIGIN}/v2/subscription/products`),{code:'provider_path_not_allowed'});assert.equal(real.length,0);
}));
test('N05 Preview accepts only credential-less or deliberately invalid probes',()=>withFence({mode:'live'},async(_n,real)=>{
  await assert.rejects(post(`${PREVIEW_ORIGIN}/api/internal/t100/tick`,{authorization:'Bearer real-looking-secret'}),{code:'preview_credentials_not_allowed'});
  await assert.rejects(post(`${PREVIEW_ORIGIN}/api/payments`,{cookie:'sb=1'}),{code:'preview_credentials_not_allowed'});
  await post(`${PREVIEW_ORIGIN}/api/internal/t100/tick`,{authorization:INVALID_PROBE_AUTH});await post(`${PREVIEW_ORIGIN}/api/internal/t100/tick`);
  assert.equal(real.length,2);
}));
test('N06 local mode never reaches the real Sandbox or Supabase TEST',()=>withFence({mode:'local',budget:{'/payment/preauth':1},fake:async()=>({body:{status:'success'}})},async(net,real)=>{
  await post(`${SANDBOX_ORIGIN}/payment/preauth`);
  await assert.rejects(fetch(`${TEST_URL}/rest/v1/users`),{code:'supabase_blocked_in_local'});
  assert.equal(real.length,0);assert.equal(net.state.providerCalls.length,1);
}));
test('N07 provider log never contains request bodies, card data or headers',()=>withFence({mode:'local',budget:{'/payment/preauth':1},fake:async()=>({body:{status:'success',paymentId:'1234567890'}})},async(net)=>{
  await fetch(`${SANDBOX_ORIGIN}/payment/preauth`,{method:'POST',headers:{authorization:'IYZWSv2 secret'},body:JSON.stringify({paymentCard:{cardNumber:'5170410000000004',cvc:'123'}})});
  const log=JSON.stringify(net.state);assert.ok(!log.includes('5170410000000004')&&!log.includes('secret')&&!log.includes('1234567890'));
}));

// ---------------------------------------------------------------- runner end-to-end refusals
const runner=(args,env)=>spawnSync(process.execPath,[path.join(here,'run.mjs'),...args],{encoding:'utf8',env:{PATH:process.env.PATH,SystemRoot:process.env.SystemRoot,...env},timeout:60000});
test('R01 default mode is dry-run and makes no provider call',()=>{
  const r=runner(['--scenario','T02'],{});assert.equal(r.status,0,r.stderr);assert.match(r.stdout,/mode=dry/);assert.match(r.stdout,/T02\s+NOT RUN/);
});
test('R02 --confirm-live with a Production URL is refused before any product code loads',()=>{
  const r=runner(['--scenario','T02','--confirm-live'],{...base(),NEXT_PUBLIC_SUPABASE_URL:`https://${PROD}.supabase.co`,T146_LIVE_APPROVED_SCENARIOS:'T02'});
  assert.equal(r.status,3);assert.match(r.stdout,/guard=refused/);assert.match(r.stdout,/T02\s+BLOCKED/);
});
test('R03 --confirm-live without per-scenario approval is refused',()=>{
  const r=runner(['--scenario','T02','--confirm-live'],{...base()});assert.equal(r.status,3);assert.match(r.stdout,/live_scenarios_not_approved:T02/);
});
test('R04 --confirm-live for "all" is refused even if approved',()=>{
  const r=runner(['--scenario','all','--confirm-live'],{...base(),T146_LIVE_APPROVED_SCENARIOS:'T01,T02'});assert.equal(r.status,3);assert.match(r.stdout,/live_mode_requires_explicit_scenario/);
});
test('R05 dry-run with an old-Staging service key in the environment is refused',()=>{
  const r=runner(['--scenario','T02'],{SUPABASE_SERVICE_ROLE_KEY:jwt({ref:OLD_STAGING,role:'service_role'})});
  assert.match(r.stdout,/guard=refused/);assert.match(r.stdout,/service_role_key_not_for_test_project/);
});
test('R06 local mode refuses real-looking credentials in the environment',()=>{
  const r=runner(['--scenario','T02','--local'],{IYZICO_SANDBOX_API_KEY:'sandbox-realLookingKey1'});
  assert.equal(r.status,3);assert.match(r.stdout,/local_mode_refuses_real_credentials_in_environment/);
});

// T149: permanent check — verified finance and the service's terminal state must not drift apart.
const {terminalCoupling,integrity}=await import('./evidence.mjs');
const refunded=()=>({request:'cancelled',jobs:[{status:'cancelled'}],
  fin:[{action:'refund',state:'verified',multi_payment:true}],
  parts:[{operation:'refund',state:'verified'},{operation:'refund',state:'verified'}],
  intents:[{id:'a',status:'refunded',amount:'100.00',authorized_amount:'100.00',captured_amount:'100.00',refunded_amount:'100.00'},
           {id:'b',status:'refunded',amount:'50.00',authorized_amount:'50.00',captured_amount:'50.00',refunded_amount:'50.00'}],
  ops:[{operation:'refund',state:'succeeded',signature_verified:true,intent_id:'a'},{operation:'refund',state:'succeeded',signature_verified:true,intent_id:'b'}],
  tx:[],ledger:[],sim:[]});
test('C01 terminal coupling accepts a fully refunded and closed service',()=>{
  assert.deepEqual(terminalCoupling(refunded()),[]);
});
test('C02 B6 shape: money refunded but finalization unknown and job active is a FAIL',()=>{
  const s=refunded();s.fin[0].state='unknown';s.parts[1].state='unknown';s.jobs=[{status:'in_progress'}];s.request='created';
  const p=terminalCoupling(s);
  assert.ok(p.includes('terminal_decoupled:money_refunded_finalization_unknown'),p.join(','));
  assert.ok(integrity(s).some(x=>x.startsWith('terminal_decoupled:')),'integrity() runs the coupling check');
});
test('C03 all parts verified but finalization not verified is a FAIL',()=>{
  const s=refunded();s.fin[0].state='running';
  assert.ok(terminalCoupling(s).includes('terminal_decoupled:parts_verified_finalization_running'));
});
test('C04 verified refund with an active job or open request is a FAIL',()=>{
  const s=refunded();s.jobs=[{status:'in_progress'}];s.request='in_progress';
  const p=terminalCoupling(s);
  assert.ok(p.includes('terminal_decoupled:verified_refund_job_in_progress'));assert.ok(p.includes('terminal_decoupled:verified_refund_request_in_progress'));
});
test('C05 verified distribution without a completed job is a FAIL',()=>{
  const s={jobs:[{status:'in_progress'}],fin:[{action:'distribute',state:'verified'}],parts:[],intents:[],ops:[]};
  assert.ok(terminalCoupling(s).includes('terminal_decoupled:verified_distribute_job_not_completed'));
});
test('C06 a partial or unknown refund is not treated as complete (no false coupling demand)',()=>{
  const s=refunded();s.fin[0].state='unknown';s.parts[1].state='unknown';s.jobs=[{status:'in_progress'}];s.request='created';
  s.intents[1]={...s.intents[1],status:'captured',refunded_amount:'0.00'};s.ops[1]={...s.ops[1],state:'unknown',signature_verified:false};
  assert.deepEqual(terminalCoupling(s),[]);
});
