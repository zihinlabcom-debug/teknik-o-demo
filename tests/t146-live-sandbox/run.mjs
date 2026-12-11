#!/usr/bin/env node
// T146 runner.
//   node tests/t146-live-sandbox/run.mjs --scenario T02            (default: --dry-run)
//   node tests/t146-live-sandbox/run.mjs --scenario all --local     (offline: isolated PG + simulated Sandbox)
//   node --env-file=<outside-repo>.env tests/t146-live-sandbox/run.mjs --scenario T02 --confirm-live
// Live mode additionally requires T146_LIVE_APPROVED_SCENARIOS to list every scenario id.
import {mkdirSync,writeFileSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {evaluateGuard,assertDbFingerprint,presence,TEST_URL,PREVIEW_ORIGIN,FORBIDDEN_REFS} from './guard.mjs';
import {installNetwork,INVALID_PROBE_AUTH} from './net.mjs';

const here=path.dirname(fileURLToPath(import.meta.url));
const root=path.resolve(here,'..','..');
const argv=process.argv.slice(2);
const flag=n=>argv.includes(n);
const opt=(n,d)=>{const i=argv.indexOf(n);return i>=0&&argv[i+1]&&!argv[i+1].startsWith('--')?argv[i+1]:d;};
const mode=flag('--confirm-live')?'live':flag('--local')?'local':'dry';
if(flag('--confirm-live')&&flag('--local')){console.error('t146: --confirm-live and --local are exclusive');process.exit(2);}
const runId=`t146-${new Date().toISOString().replace(/[-:T]/g,'').slice(0,12)}-${randomUUID().slice(0,6)}`;
const outDir=path.join(root,'output','t146',runId);

// -------------------------------------------------------------- environment
const raw={...process.env};
const preViolations=[];
for(const [k,v] of Object.entries(raw))if(typeof v==='string')for(const ref of FORBIDDEN_REFS)if(v.includes(ref))preViolations.push(`forbidden_project_reference:${k}`);
if(raw.NEXT_PUBLIC_SUPABASE_URL!==undefined&&raw.NEXT_PUBLIC_SUPABASE_URL!==TEST_URL)preViolations.push('supabase_url_not_test_project');
if(raw.VERCEL_ENV!==undefined)preViolations.push('vercel_runtime_not_allowed');
// Product gate values for THIS local process (same as the Preview configuration).
Object.assign(process.env,{NODE_ENV:'development',APP_ENV:'staging',NEXT_PUBLIC_SUPABASE_URL:TEST_URL,T100_SIMULATION_ONLY:'false',
  STAGE12_FAKE_FINANCE_ENABLED:'false',STAGE12_IYZICO_SANDBOX_ENABLED:'true',T100_IYZICO_EXECUTION_ENABLED:'true',T146_BACKEND:mode});
let local=null;
if(mode==='local'){
  const {LOCAL_APIKEY,LOCAL_SECRET}=await import('./fake-sandbox.mjs');
  if(raw.IYZICO_SANDBOX_API_KEY||raw.IYZICO_SANDBOX_SECRET_KEY||raw.SUPABASE_SERVICE_ROLE_KEY)preViolations.push('local_mode_refuses_real_credentials_in_environment');
  Object.assign(process.env,{IYZICO_SANDBOX_API_KEY:LOCAL_APIKEY,IYZICO_SANDBOX_SECRET_KEY:LOCAL_SECRET});
  delete process.env.SUPABASE_SERVICE_ROLE_KEY;
}
const guard=evaluateGuard(process.env,mode);
guard.violations.unshift(...preViolations);guard.ok=guard.violations.length===0;
const credentialPresence=presence(raw,['IYZICO_SANDBOX_API_KEY','IYZICO_SANDBOX_SECRET_KEY','SUPABASE_SERVICE_ROLE_KEY','T146_CUSTOMER_ID','T146_CUSTOMER2_ID','T146_TECHNICIAN_ID','T146_ADMIN_ID']);

const {SCENARIOS,STATIC_RESULTS}=await import('./scenarios.mjs');
const want=(opt('--scenario','all')).toUpperCase();
const ALIAS={T09:'T08',T10:'T08',T12:'T11',T13:'T11',T19:'T11',T07:'T06',T15:'T14',T17:'T16'};
const selected=want==='ALL'?SCENARIOS:SCENARIOS.filter(s=>s.id===(ALIAS[want]??want));
if(!selected.length&&!STATIC_RESULTS.some(s=>s.id===want)){console.error(`t146: unknown scenario ${want}`);process.exit(2);}
const totalBudget={};for(const s of selected)for(const [p,n] of Object.entries(s.budget))totalBudget[p]=(totalBudget[p]??0)+n;

const report={runId,mode,startedAt:new Date().toISOString(),guard,credentialPresence,selected:selected.map(s=>s.id),budget:totalBudget,
  preflight:null,results:[],network:null,protectedBefore:null,protectedAfter:null,countsBefore:null,countsAfter:null};
function finish(code){
  mkdirSync(outDir,{recursive:true});
  writeFileSync(path.join(outDir,'result.json'),JSON.stringify(report,null,1));
  const rows=report.results.map(r=>`| ${r.id} | ${r.verdict} | ${r.level??''} | ${(r.note??'').replace(/\|/g,'/')} |`).join('\n');
  writeFileSync(path.join(outDir,'summary.md'),`# ${runId} (${mode})\n\nGuard: ${guard.ok?'OK':'REFUSED '+guard.violations.join(', ')}\n\n| ID | Sonuç | Seviye | Not |\n|---|---|---|---|\n${rows}\n`);
  console.log(`T146_RUN ${runId} mode=${mode} guard=${guard.ok?'ok':'refused'} out=${path.relative(root,outDir)}`);
  for(const r of report.results)console.log(`  ${r.id.padEnd(4)} ${r.verdict.padEnd(8)} ${r.level??''} ${r.note?'- '+r.note.slice(0,110):''}`);
  process.exit(code);
}

// -------------------------------------------------------------- live approval
if(mode==='live'){
  const approved=(raw.T146_LIVE_APPROVED_SCENARIOS??'').split(',').map(s=>s.trim().toUpperCase()).filter(Boolean);
  const missing=selected.map(s=>s.id).filter(id=>!approved.includes(id));
  if(want==='ALL')guard.violations.push('live_mode_requires_explicit_scenario');
  if(missing.length)guard.violations.push(`live_scenarios_not_approved:${missing.join(',')}`);
  guard.ok=guard.violations.length===0;
}
if(!guard.ok){
  report.results=[...selected.map(s=>({id:s.id,verdict:'BLOCKED',level:'none',note:`guard: ${guard.violations.join(', ')}`}))];
  finish(mode==='dry'?0:3);
}

// -------------------------------------------------------------- network fence + seams
let fake=null;
if(mode==='local'){
  const sig=await (async()=>{await import('./register.mjs');return import(new URL(`file:///${path.join(root,'apps/customer/src/lib/finance/iyzico/iyzico-response-signature.ts').replace(/\\/g,'/')}`).href);})();
  const {createFakeSandbox,LOCAL_SECRET}=await import('./fake-sandbox.mjs');
  fake=createFakeSandbox((op,body)=>sig.computeIyzicoResponseSignature(op,body,LOCAL_SECRET));
}
const net=installNetwork({mode,budget:mode==='dry'?{}:totalBudget,fake:fake?.handle});
globalThis.__t146={guardPassed:true,actor:null,bridgeLog:[]};
if(mode!=='local')await import('./register.mjs');
const {loadProduct,createFlows}=await import('./flows.mjs');
const {globalCounts,protectedRows,snapshot,integrity}=await import('./evidence.mjs');
const P=await loadProduct();
const db=()=>P.account.adminSupabase();

// -------------------------------------------------------------- actors
let actors;
if(mode==='local'){
  const {setupLocalActors}=await import('./local-setup.mjs');
  actors=setupLocalActors(runId);
}else actors={customer:raw.T146_CUSTOMER_ID,customer2:raw.T146_CUSTOMER2_ID,technician:raw.T146_TECHNICIAN_ID,admin:raw.T146_ADMIN_ID};

const PROTECTED={intents:(raw.T146_PROTECTED_INTENTS??'').split(',').filter(Boolean),issues:(raw.T146_PROTECTED_ISSUES??'').split(',').filter(Boolean)};
try{
  if(mode==='dry'&&!raw.SUPABASE_SERVICE_ROLE_KEY){
    report.preflight={database:'NOT CHECKED (SUPABASE_SERVICE_ROLE_KEY YOK)'};
  }else{
    const status=await assertDbFingerprint(db(),[['customer',actors.customer],['customer',actors.customer2],['technician',actors.technician],['admin',actors.admin]]);
    const {data:addr}=await db().from('customer_addresses').select('id,city_id').eq('customer_id',actors.customer).eq('is_default',true);
    const {data:prof}=await db().from('users').select('phone,email').eq('id',actors.customer).maybeSingle();
    report.countsBefore=await globalCounts(db());
    report.protectedBefore=await protectedRows(db(),PROTECTED);
    const {data:techProfile}=await db().from('technician_profiles').select('approval_status,is_available').eq('user_id',actors.technician).maybeSingle();
    const {data:techCats}=await db().from('technician_service_categories').select('category_id,approval_status').eq('technician_id',actors.technician);
    const {data:techAreas}=await db().from('technician_service_areas').select('city_id').eq('technician_id',actors.technician);
    const city=addr?.[0]?.city_id;
    report.preflight={runtime:status,customerDefaultAddress:(addr??[]).length===1,customerPhone:Boolean(prof?.phone),customerEmail:Boolean(prof?.email),
      technicianApprovedAvailable:techProfile?.approval_status==='approved'&&techProfile?.is_available===true,
      technicianApprovedCategories:(techCats??[]).filter(c=>c.approval_status==='approved').length,
      technicianCoversCustomerCity:(techAreas??[]).some(a=>a.city_id===city),
      inFlight:'service_role cannot read finance_iyzico_operations; checked per request via finance_iyzico_get_operation'};
    if(!report.preflight.customerDefaultAddress||!report.preflight.customerPhone||!report.preflight.customerEmail)throw new Error('preflight_customer_checkout_profile_incomplete');
  }
}catch(e){
  report.preflight={...(report.preflight??{}),error:String(e.message)};
  report.results=selected.map(s=>({id:s.id,verdict:'BLOCKED',level:'none',note:`preflight: ${e.message}`}));
  report.network=net.state;finish(3);
}

if(mode==='dry'){
  report.results=selected.map(s=>({id:s.id,verdict:'NOT RUN',level:'none',note:`dry-run plan; budget ${JSON.stringify(s.budget)}`,plan:s.plan}));
  report.network=net.state;finish(0);
}

// -------------------------------------------------------------- execute
const S={mode,P,db,actors,flows:null,amount:raw.T146_AMOUNT??'100.00',
  additionalAmount:raw.T146_ADDITIONAL_AMOUNT??'50.00',partialAmount:raw.T146_PARTIAL_AMOUNT??'30.00',shared:{},fake,level:mode==='live'?'provider':'simulated',
  base:0,calls:()=>net.state.providerCalls.length,callsOn:p=>net.state.providerCalls.slice(S.base).filter(c=>c.path===p).length,
  async httpProbes(){const out=[];for(const [name,headers] of [['tick_no_auth',{}],['tick_invalid_bearer',{authorization:INVALID_PROBE_AUTH}]]){
    const res=await fetch(`${PREVIEW_ORIGIN}/api/internal/t100/tick`,{method:'POST',headers});out.push({name,status:res.status});}return out;}};
// flows needs the same created[] list the runner reports on
const flowCtx={runId,actors,amount:S.amount,created:[]};
if(mode==='local'){const {insertLocalEvidence}=await import('./local-setup.mjs');flowCtx.evidenceFor=async(ownerId,uploader,column)=>insertLocalEvidence(ownerId,uploader,column);}S.flows=createFlows(P,flowCtx);
// Job-flow scenarios first: each test technician may hold at most 3 open offers (pre_t102_open_round),
// and payment-only scenarios leave their dispatch broadcasting.
const JOB_FIRST=['T11','T16','T08','T08R','T08P'];
const ordered=[...selected].sort((a,b)=>(JOB_FIRST.includes(b.id)?1:0)-(JOB_FIRST.includes(a.id)?1:0));
for(const sc of ordered){
  const startCalls=S.calls();S.base=startCalls;
  try{
    const rs=await sc.run(S);
    for(const r of rs)report.results.push({...r,providerCallsInScenario:S.calls()-startCalls});
  }catch(e){
    report.results.push({id:sc.id,verdict:net.state.aborted?'FAIL':'BLOCKED',level:'none',note:`exception: ${String(e?.code??'')} ${String(e?.message??e).slice(0,200)}`});
  }
  if(net.state.aborted){report.results.push({id:'RUN',verdict:'FAIL',level:'none',note:`run aborted: ${net.state.aborted}`});break;}
}
// -------------------------------------------------------------- run-level checks (T18, T20, T28)
const snaps=[];for(const c of flowCtx.created){try{snaps.push({...c,s:await snapshot(db(),c.requestId)});}catch{}}
const problems=snaps.flatMap(x=>integrity(x.s).map(p=>`${x.tag}:${p}`));
if(want==='ALL'||want==='T18')report.results.push({id:'T18',verdict:snaps.length?(problems.length?'FAIL':'PASS'):'NOT RUN',level:S.level,
  evidence:{requests:snaps.length,problems},note:'Tüm yeni taleplerde imza, mükerrer operasyon/işlem, tutar sınırları ve çift kayıt dengesi.'});
if(want==='ALL'||want==='T20'){
  const ticked=report.results.find(r=>r.id==='T09')?.evidence?.tick;
  let cron=null;if(mode==='live'){const {data}=await db().from('t142_cron_runs').select('state,started_at').eq('job_name','hizmetpey-t100-finance-tick');
    const since=report.startedAt;cron={runsInWindow:(data??[]).filter(r=>r.started_at>=since).length,failedInWindow:(data??[]).filter(r=>r.started_at>=since&&r.state==='failed').length};}
  // The tick is global (it also sees cases left by earlier runs), so the verdict is scoped to this run's
  // requests: no tick error, every case of this run settled (not unknown/requires_review), no duplicates.
  const runCases=snaps.flatMap(x=>(x.s.cases??[]).map(c=>({tag:x.tag,state:c.state})));
  const unsettled=runCases.filter(c=>['unknown','requires_review','pending_initial_capture','pending_partial_capture'].includes(c.state)&&!['T08R'].includes(c.tag));
  const okTick=ticked&&ticked.errors===0&&unsettled.length===0&&!problems.some(p=>p.includes('duplicate'));
  report.results.push({id:'T20',verdict:mode==='live'?(cron&&cron.runsInWindow>0&&cron.failedInWindow===0&&!problems.length?'PASS':'FAIL'):(ticked?(okTick?'PASS':'FAIL'):'NOT RUN'),level:mode==='live'?'provider':'simulated',
    evidence:{tickGlobal:ticked??null,runCases,unsettled,cron,duplicates:problems.filter(p=>p.includes('duplicate'))},
    note:mode==='live'?'Cron aynı anda çalıştı; tekillik integrity() ile ölçüldü.':'runT100Tick yerel olarak T08 zincirinde çağrıldı.'});
}
if(want==='ALL'||want==='T28'){
  const failed=new Set(S.shared.failed??[]);const fp=snaps.filter(x=>failed.has(x.requestId)).flatMap(x=>integrity(x.s));
  const counts=await globalCounts(db());
  report.results.push({id:'T28',verdict:failed.size?(fp.length?'FAIL':'PASS'):'NOT RUN',level:S.level,evidence:{failedRequests:failed.size,problems:fp,counts}});
}
if(want==='ALL')for(const s of STATIC_RESULTS)if(s.verdict&&!report.results.some(r=>r.id===s.id))report.results.push({id:s.id,verdict:s.verdict,level:'none',note:s.note});
if(mode==='local'){const {releaseLocalOffers}=await import('./local-setup.mjs');report.localCleanup=releaseLocalOffers(flowCtx.created.map(c=>c.requestId));}
report.countsAfter=await globalCounts(db()).catch(()=>null);
report.protectedAfter=await protectedRows(db(),PROTECTED).catch(()=>null);
report.created=flowCtx.created;report.network=net.state;report.bridgeErrors=(globalThis.__t146.bridgeLog??[]).filter(l=>l.error).slice(0,40);
const order=id=>Number(id.slice(1))||999;report.results.sort((a,b)=>order(a.id)-order(b.id));
finish(report.results.some(r=>r.verdict==='FAIL')?1:0);
