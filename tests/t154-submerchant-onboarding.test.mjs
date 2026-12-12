// T154 A6 — sub-merchant onboarding readiness: platform operator (scripts/t154-platform-submerchant.mjs) and the
// technician Preview path (/api/technician/odeme-hesabi). Offline only: in-memory repository mirroring the A3 RPC
// rules, fake provider ports, synthetic data. No network, no database, no real keys.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync,statSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {registerHooks} from 'node:module';
import {
  SubmerchantError,parseSubmerchantRecord,platformExternalId,
} from '../apps/customer/src/lib/finance/marketplace/submerchant-contract.ts';
import {mapSubmerchantDbError} from '../apps/customer/src/lib/finance/marketplace/submerchant-repository.ts';
import {
  parsePlatformOperatorEnv,runPlatformOperator,T154_TEST_SUPABASE_URL,T154_TEST_PROJECT_REF,
} from '../apps/customer/src/lib/finance/marketplace/platform-submerchant-operator.ts';
import {
  parseIyzicoMarketplaceConfig,parseIyzicoSandboxConfig,
} from '../apps/customer/src/lib/finance/iyzico/iyzico-config-contract.ts';
registerHooks({resolve(specifier,context,nextResolve){
  if(specifier==='server-only')return {url:'data:text/javascript,export%20{}',shortCircuit:true};
  return nextResolve(specifier,context);
}});
const {assertIyzicoStage12Environment}=await import('../apps/customer/src/lib/finance/iyzico/iyzico-stage12-contract.ts');

const root=fileURLToPath(new URL('..',import.meta.url));
const read=p=>readFileSync(join(root,p),'utf8');
const CONFIRM=platformExternalId('sandbox');

// ---- synthetic, checksum-valid identifiers (fictional bank code 00000) -------------------------------------------
function syntheticIban(account){
  const bban=`000000${account.padStart(16,'0')}`;
  const numeric=(bban+'TR00').replace(/[A-Z]/g,c=>String(c.charCodeAt(0)-55));
  let r=0;for(const d of numeric)r=(r*10+Number(d))%97;
  return `TR${String(98-r).padStart(2,'0')}${bban}`;
}
const IBAN=syntheticIban('4321');
const company=(over={})=>({subMerchantType:'PRIVATE_COMPANY',name:'Sentetik Platform İşyeri',email:'synthetic.platform@example.invalid',
  gsmNumber:'+905000000009',address:'Sentetik Mah. Platform Sok. No:9',iban:IBAN,taxOffice:'Sentetik VD',
  legalCompanyTitle:'Sentetik Platform Ticaret',...over});
const SECRET_KEY='service-role-synthetic-0123456789abcdef';
const PII=[IBAN,'synthetic.platform@example.invalid','+905000000009','Sentetik Mah. Platform Sok. No:9','Sentetik Platform Ticaret'];
const assertClean=(value,label)=>{const text=typeof value==='string'?value:JSON.stringify(value);
  for(const p of [...PII,SECRET_KEY,'sm-key-'])assert.ok(!text.includes(p),`${label}: gizli/kişisel veri sızdı (${p.slice(0,8)}…)`);};

// ---- in-memory repository (A3 RPC semantics) ----------------------------------------------------------------------
class MemoryRepo{
  constructor(){this.rows=new Map();this.calls=[];this.fail=null;}
  tick(){return new Promise(r=>setImmediate(r));}
  conflict(){return new SubmerchantError('submerchant_revision_conflict',409,'conflict');}
  view(r){return parseSubmerchantRecord({...r});}
  find(env,role){for(const r of this.rows.values())if(r.environment===env&&r.role===role)return r;return null;}
  bump(r,patch){Object.assign(r,patch,{revision:r.revision+1});return this.view(r);}
  guard(name){this.calls.push(name);if(this.fail===name)throw mapSubmerchantDbError('connection reset');}
  async reserve(env,role,userId,type){this.guard('reserve');await this.tick();
    let r=this.find(env,role);
    if(!r){r={id:`id-${this.rows.size+1}`,environment:env,role,userId:null,externalId:platformExternalId(env),submerchantType:type,
      submerchantKey:null,status:'draft',ibanLast4:null,identityLast4:null,lastVerifiedAt:null,revision:1};this.rows.set(r.id,r);}
    if(r.submerchantType!==type)throw mapSubmerchantDbError('T154 sub-merchant type is immutable');
    return this.view(r);}
  async get(env,role){this.guard('get');await this.tick();const r=this.find(env,role);return r?this.view(r):null;}
  async markSubmitted(id,rev,iban4,id4){this.guard('markSubmitted');await this.tick();const r=this.rows.get(id);
    if(!r||r.revision!==rev||!['draft','needs_update'].includes(r.status))throw this.conflict();
    return this.bump(r,{status:'submitted',ibanLast4:iban4,identityLast4:id4});}
  async release(id,rev){this.guard('release');await this.tick();const r=this.rows.get(id);
    if(!r||r.revision!==rev||r.status!=='submitted'||r.submerchantKey)throw this.conflict();return this.bump(r,{status:'draft'});}
  async recordKey(id,rev,key){this.guard('recordKey');await this.tick();const r=this.rows.get(id);
    if(!r||r.revision!==rev||r.status!=='submitted'||(r.submerchantKey&&r.submerchantKey!==key))throw this.conflict();
    return this.bump(r,{submerchantKey:key});}
  async activate(id,rev,key,op){this.guard('activate');await this.tick();const r=this.rows.get(id);
    if(!r||r.revision!==rev||!['submitted','active'].includes(r.status)||(r.submerchantKey&&r.submerchantKey!==key))throw this.conflict();
    return this.bump(r,{status:'active',submerchantKey:r.submerchantKey??key,lastVerifiedAt:'2026-12-13T10:00:00.000Z',evidence:op});}
  async setStatus(id,rev,status){this.guard('setStatus');await this.tick();const r=this.rows.get(id);
    if(!r||r.revision!==rev)throw this.conflict();return this.bump(r,{status});}
  async eligibility(){throw new Error('not used');}
  async platformReady(env){this.calls.push('platformReady');const r=this.find(env,'platform');return !!r&&r.status==='active'&&!!r.submerchantKey;}
}

function fakeProvider({create,detail}={}){
  const calls={create:[],detail:[]};
  const result=(op,input,over)=>({provider:'iyzico',operation:op,operationId:input.operationId,conversationId:input.conversationId,
    signatureVerified:false,retryable:false,...over});
  const ok=input=>({outcome:'accepted_unverified',errorCode:'unsigned_submerchant_response',
    submerchant:{subMerchantKey:`sm-key-${input.subMerchantExternalId}`,subMerchantExternalId:input.subMerchantExternalId,
      subMerchantType:'PRIVATE_COMPANY',ibanLast4:IBAN.slice(-4)}});
  return {calls,
    async submerchantCreate(input){calls.create.push(input);return result('submerchant_create',input,create?create(input):ok(input));},
    async submerchantRetrieve(input){calls.detail.push(input);return result('submerchant_retrieve',input,detail?detail(input):ok(input));},
  };
}

let seq=0;
function harness({provider=fakeProvider(),repo=new MemoryRepo(),marketplaceEnabled=true}={}){
  const audit=[];
  const deps={repository:repo,provider,marketplaceEnabled,
    newId:()=>`00000000-0000-4000-8000-${String(++seq).padStart(12,'0')}`,
    now:()=>new Date('2026-12-13T10:00:00.000Z'),audit:async e=>{audit.push(e);}};
  return {deps,audit,repo,provider,run:(cmd,args={})=>runPlatformOperator(cmd,args,deps)};
}
const env=(over={})=>({NEXT_PUBLIC_SUPABASE_URL:T154_TEST_SUPABASE_URL,T154_OPERATOR_PROJECT_REF:T154_TEST_PROJECT_REF,
  SUPABASE_SERVICE_ROLE_KEY:SECRET_KEY,IYZICO_MARKETPLACE_ENABLED:'true',T100_SIMULATION_ONLY:'false',...over});
const rejectsWith=async(promise,code)=>{await assert.rejects(promise,e=>{assert.equal(e.code,code);return true;});};

// ==== platform operator ===============================================================================================
test('OP-1 ortam kapısı: yalnız Hosted TEST, ayrı proje onayı, simülasyon kapalı; değerler yankılanmaz',()=>{
  assert.equal(parsePlatformOperatorEnv(env(),'register').supabaseUrl,'https://ysbaycbflopdmzwfhhnc.supabase.co');
  const bad=[
    [env({NEXT_PUBLIC_SUPABASE_URL:'https://dvrjwsbfircyngjggdxx.supabase.co'}),'register','operator_project_not_test'],
    [env({NEXT_PUBLIC_SUPABASE_URL:'https://ygrvtndujbmeatexjdej.supabase.co'}),'status','operator_project_not_test'],
    [env({NEXT_PUBLIC_SUPABASE_URL:`${T154_TEST_SUPABASE_URL}/`}),'status','operator_project_not_test'],
    [env({NEXT_PUBLIC_SUPABASE_URL:undefined}),'preflight','operator_project_not_test'],
    [env({T154_OPERATOR_PROJECT_REF:undefined}),'preflight','operator_project_confirmation_required'],
    [env({SUPABASE_SERVICE_ROLE_KEY:''}),'status','operator_service_key_missing'],
    [env({T100_SIMULATION_ONLY:'true'}),'status','operator_simulation_only'],
    [env({IYZICO_MARKETPLACE_ENABLED:undefined}),'register','operator_marketplace_flag_required'],
    [env({IYZICO_MARKETPLACE_ENABLED:'TRUE'}),'reconcile','operator_marketplace_flag_required'],
    [env(),'approve','operator_command_invalid'],
  ];
  for(const [e,cmd,code] of bad){
    try{parsePlatformOperatorEnv(e,cmd);assert.fail(code);}
    catch(err){assert.equal(err.code,code);assertClean(`${err.message}`,code);}
  }
  // preflight and status are read-only and do not need the marketplace flag
  assert.equal(parsePlatformOperatorEnv(env({IYZICO_MARKETPLACE_ENABLED:undefined}),'preflight').marketplaceEnabled,false);
});

test('OP-2 preflight/status: sağlayıcı çağrısı yok, yazma yok, denetim kaydı var',async()=>{
  const h=harness();
  for(const cmd of ['preflight','status']){
    const r=await h.run(cmd);
    assert.equal(r.outcome,'not_registered');assert.equal(r.platformReady,false);
    assert.deepEqual(r.providerCalls,{create:0,detail:0});
  }
  assert.deepEqual([...new Set(h.repo.calls)].sort(),['get','platformReady']);
  assert.equal(h.provider.calls.create.length+h.provider.calls.detail.length,0);
  assert.deepEqual(h.audit.map(a=>a.phase),['started','finished','started','finished']);
  assert.ok(h.audit.every(a=>a.project==='ysbaycbflopdmzwfhhnc'&&a.environment==='sandbox'));
});

test('OP-3 register: açık onay şart; başarıda tek create + tek detay okuması, aktif, anahtar/başvuru sızmaz',async()=>{
  const h=harness();
  for(const confirm of [undefined,'','hp-platform-live','HP-PLATFORM-SANDBOX']){
    await rejectsWith(h.run('register',{confirm,application:company()}),'platform_confirmation_required');
  }
  assert.ok(!h.repo.calls.includes('reserve'),'onaysız çağrı rezervasyon yapmamalı');
  assert.equal(h.provider.calls.create.length,0);
  const r=await h.run('register',{confirm:CONFIRM,application:company()});
  assert.equal(r.outcome,'active');assert.equal(r.platformReady,true);assert.deepEqual(r.providerCalls,{create:1,detail:1});
  assert.equal(r.view.status,'active');assert.equal(r.view.verified,true);
  assert.equal(h.provider.calls.create[0].subMerchantExternalId,'hp-platform-sandbox');
  const row=h.repo.find('sandbox','platform');assert.equal(row.status,'active');assert.match(row.evidence,/^sm-detail-/);
  assertClean(r,'sonuç');assertClean(h.audit,'denetim');
  assert.deepEqual(h.audit.filter(a=>a.phase!=='refused').map(a=>a.phase),['started','finished']);
  assert.equal(h.audit.filter(a=>a.phase==='refused').length,4);
});

test('OP-4 mükerrer kayıt yok: aktifken register sağlayıcıyı çağırmaz',async()=>{
  const h=harness();
  await h.run('register',{confirm:CONFIRM,application:company()});
  const again=await h.run('register',{confirm:CONFIRM,application:company()});
  assert.equal(again.outcome,'already_active');assert.deepEqual(again.providerCalls,{create:0,detail:0});
  assert.equal(h.provider.calls.create.length,1);assert.equal(h.repo.rows.size,1);
});

test('OP-5 belirsiz sağlayıcı yanıtı: kayıt submitted kalır; yeniden register reddedilir; reconcile yalnız okur',async()=>{
  const provider=fakeProvider({create:()=>({outcome:'unknown',errorCode:'transport_timeout',retryable:true})});
  const h=harness({provider});
  const first=await h.run('register',{confirm:CONFIRM,application:company()});
  assert.equal(first.outcome,'pending');assert.equal(first.code,'transport_timeout');assert.equal(first.platformReady,false);
  assert.equal(h.repo.find('sandbox','platform').status,'submitted');
  await rejectsWith(h.run('register',{confirm:CONFIRM,application:company()}),'platform_reconcile_required');
  assert.equal(provider.calls.create.length,1,'belirsiz sonuçtan sonra ikinci create gönderilmemeli');
  const rec=await h.run('reconcile');
  assert.equal(rec.outcome,'active');assert.deepEqual(rec.providerCalls,{create:0,detail:1});
  assert.equal(provider.calls.create.length,1);
  assert.ok(h.audit.some(a=>a.phase==='refused'&&a.code==='platform_reconcile_required'&&a.status==='submitted'));
});

test('OP-6 reconcile: kayıt yoksa reddedilir; detay belirsizse hiçbir şey değişmez ve create hiç çağrılmaz',async()=>{
  const provider=fakeProvider({create:()=>({outcome:'unknown',errorCode:'transport_timeout'}),
    detail:()=>({outcome:'unknown',errorCode:'transport_timeout'})});
  const h=harness({provider});
  await rejectsWith(h.run('reconcile'),'platform_not_registered');
  await h.run('register',{confirm:CONFIRM,application:company()});
  const before=h.repo.find('sandbox','platform').revision;
  for(let i=0;i<3;i++){const r=await h.run('reconcile');assert.equal(r.outcome,'pending');}
  assert.equal(h.repo.find('sandbox','platform').revision,before);
  assert.equal(provider.calls.create.length,1);assert.equal(provider.calls.detail.length,3);
});

test('OP-7 eşzamanlı iki register: sağlayıcıya tek create gider',async()=>{
  const repo=new MemoryRepo();const provider=fakeProvider();
  const a=harness({repo,provider});const b=harness({repo,provider});
  const results=await Promise.allSettled([a.run('register',{confirm:CONFIRM,application:company()}),
    b.run('register',{confirm:CONFIRM,application:company()})]);
  assert.equal(provider.calls.create.length,1);assert.equal(repo.rows.size,1);
  assert.ok(results.some(r=>r.status==='fulfilled'&&r.value.outcome==='active'));
});

test('OP-8 yerel ret (istek sunucudan çıkmadı): satır draft\'a döner, sonra kayıt mümkün',async()=>{
  let refuse=true;
  const provider=fakeProvider({create:input=>refuse?{outcome:'declined',errorCode:'invalid_application'}:
    {outcome:'accepted_unverified',submerchant:{subMerchantKey:`sm-key-${input.subMerchantExternalId}`,
      subMerchantExternalId:input.subMerchantExternalId,subMerchantType:'PRIVATE_COMPANY'}}});
  const h=harness({provider});
  await rejectsWith(h.run('register',{confirm:CONFIRM,application:company()}),'submerchant_provider_refused');
  assert.equal(h.repo.find('sandbox','platform').status,'draft');
  assert.ok(h.audit.some(a=>a.phase==='failed'&&a.code==='submerchant_provider_refused'&&a.status==='draft'));
  refuse=false;
  assert.equal((await h.run('register',{confirm:CONFIRM,application:company()})).outcome,'active');
});

test('OP-9 iyzico detayı uyuşmazsa aktif olmaz',async()=>{
  const provider=fakeProvider({detail:input=>({outcome:'accepted_unverified',submerchant:{subMerchantKey:`sm-key-${input.subMerchantExternalId}`,
    subMerchantExternalId:'hp-platform-live',subMerchantType:'PRIVATE_COMPANY'}})});
  const h=harness({provider});
  const r=await h.run('register',{confirm:CONFIRM,application:company()});
  assert.equal(r.outcome,'pending');assert.equal(r.code,'provider_reference_mismatch');assert.equal(r.platformReady,false);
});

test('OP-10 pazaryeri bayrağı kapalı veya başvuru geçersiz: rezervasyon ve sağlayıcı çağrısı yok',async()=>{
  const off=harness({marketplaceEnabled:false});
  await rejectsWith(off.run('register',{confirm:CONFIRM,application:company()}),'marketplace_disabled');
  assert.ok(!off.repo.calls.includes('reserve'));assert.equal(off.provider.calls.create.length,0);
  const bad=harness();
  await rejectsWith(bad.run('register',{confirm:CONFIRM,application:company({iban:'TR000'})}),'invalid_iban');
  assert.ok(!bad.repo.calls.includes('reserve'));assertClean(bad.audit,'denetim');
});

test('OP-11 veritabanı hatası: güvenli kodla durur ve "failed" denetim kaydı bırakır',async()=>{
  const h=harness();h.repo.fail='markSubmitted';
  await rejectsWith(h.run('register',{confirm:CONFIRM,application:company()}),'submerchant_store_unavailable');
  assert.equal(h.provider.calls.create.length,0);
  assert.ok(h.audit.some(a=>a.phase==='failed'&&a.code==='submerchant_store_unavailable'));
});

test('OP-12 CLI: ağa çıkmadan önce ortamı reddeder; anahtar ve değer yankısı yok',()=>{
  const runCli=(args,extraEnv)=>spawnSync(process.execPath,['--import','./tests/register-typescript.mjs',
    'scripts/t154-platform-submerchant.mjs',...args],{cwd:root,encoding:'utf8',timeout:60_000,
    env:{PATH:process.env.PATH,SystemRoot:process.env.SystemRoot,...extraEnv}});
  const cases=[
    [['preflight'],{NEXT_PUBLIC_SUPABASE_URL:'https://dvrjwsbfircyngjggdxx.supabase.co',T154_OPERATOR_PROJECT_REF:T154_TEST_PROJECT_REF,
      SUPABASE_SERVICE_ROLE_KEY:SECRET_KEY},'operator_project_not_test'],
    [['status'],{NEXT_PUBLIC_SUPABASE_URL:T154_TEST_SUPABASE_URL,SUPABASE_SERVICE_ROLE_KEY:SECRET_KEY},'operator_project_confirmation_required'],
    [['register','--confirm',CONFIRM],{...env(),IYZICO_MARKETPLACE_ENABLED:undefined},'operator_marketplace_flag_required'],
    [['approve'],env(),'operator_command_invalid'],
    [['status','--confirm',CONFIRM],env(),'operator_argument_invalid'],
    [['register','--application','tests/fixtures-does-not-matter.json','--confirm',CONFIRM],env(),'operator_application_location'],
  ];
  for(const [args,e,code] of cases){
    const clean=Object.fromEntries(Object.entries(e).filter(([,v])=>v!==undefined));
    if(code==='operator_application_location'){
      // the location check runs on an existing file inside the repository
      args[2]='package.json';
    }
    const r=runCli(args,clean);
    assert.equal(r.status,1,`${code}: ${r.stderr}`);
    assert.equal(JSON.parse(r.stderr.trim().split('\n').at(-1)).error,code);
    assert.equal(r.stdout,'');assertClean(r.stderr,code);
  }
});

test('OP-13 CLI statik güvenlik: .env okumaz, değer yazdırmaz, denetim git dışı output/ altında',()=>{
  const cli=read('scripts/t154-platform-submerchant.mjs');
  assert.doesNotMatch(cli,/dotenv|\.env['"]|readFileSync\([^)]*env/);
  assert.doesNotMatch(cli,/console\.log/);
  assert.doesNotMatch(cli,/process\.stdout\.write\([^)]*(process\.env|serviceRoleKey|application)/);
  assert.match(cli,/output','t154-submerchant'/);assert.match(read('.gitignore'),/^\/output\/$/m);
  assert.match(cli,/runPlatformOperator/);assert.doesNotMatch(cli,/submerchantCreate\(\{/);
  const op=read('apps/customer/src/lib/finance/marketplace/platform-submerchant-operator.ts');
  assert.match(op,/service\.registerPlatform\(/);assert.match(op,/service\.reconcilePlatform\(\)/);
  assert.doesNotMatch(op,/submerchantKey/);
});

// ==== technician Preview: T100_SIMULATION_ONLY=false scope ===========================================================
const technicianPlannedEnv={APP_ENV:'staging',VERCEL_ENV:'preview',APP_SURFACE:'technician',
  NEXT_PUBLIC_SUPABASE_URL:'https://ysbaycbflopdmzwfhhnc.supabase.co',T100_SIMULATION_ONLY:'false',
  IYZICO_MARKETPLACE_ENABLED:'true',STAGE12_IYZICO_SANDBOX_ENABLED:'false',T100_IYZICO_EXECUTION_ENABLED:'false',
  STAGE12_FAKE_FINANCE_ENABLED:'false',IYZICO_SANDBOX_API_KEY:'sandbox-synthetic-api-key-000',
  IYZICO_SANDBOX_SECRET_KEY:'sandbox-synthetic-secret-key-000'};

test('TS-1 planlanan technician ortamı: alt üye yolu açılır, Stage12 ödeme/tahsilat/iade kapısı kapalı kalır',()=>{
  assert.equal(parseIyzicoMarketplaceConfig(technicianPlannedEnv).enabled,true);
  assert.equal(parseIyzicoSandboxConfig(technicianPlannedEnv).baseUrl,'https://sandbox-api.iyzipay.com');
  assert.throws(()=>assertIyzicoStage12Environment(technicianPlannedEnv),e=>e.code==='iyzico_stage12_disabled'||/stage12_disabled/.test(e.message));
  // today's technician Preview (simulation on) refuses even the sub-merchant path
  assert.throws(()=>parseIyzicoMarketplaceConfig({...technicianPlannedEnv,T100_SIMULATION_ONLY:'true'}),e=>e.code==='iyzico_simulation_only');
});

function walk(dir){const out=[];for(const n of readdirSync(join(root,dir))){const p=`${dir}/${n}`;
  if(statSync(join(root,p)).isDirectory())out.push(...walk(p));else if(/\.(ts|tsx)$/.test(n))out.push(p);}return out;}

test('TS-2 technician uygulamasında iyzico\'ya ulaşan yollar yalnız alt üye rotası; tahsilat yardımcıları çağrılmıyor',()=>{
  const files=walk('apps/technician/src');
  const providerUsers=files.filter(f=>/IyzicoHttpTransport|createIyzicoStage12Server|createIyzicoAuthorization|IyzicoStage12Server/.test(read(f)));
  assert.deepEqual(providerUsers.sort(),['apps/technician/src/app/api/t83-sandbox-check/route.ts',
    'apps/technician/src/app/api/technician/odeme-hesabi/route.ts','apps/technician/src/lib/finance/iyzico-job-capture.ts']);
  for(const f of files.filter(f=>f!=='apps/technician/src/lib/finance/iyzico-job-capture.ts')){
    assert.doesNotMatch(read(f),/(captureCompletedIyzicoJob|prepareIyzicoJobCompletion)\s*\(/,`${f} tahsilat yardımcısını çağırmamalı`);
  }
  // the T83 diagnostic route is pinned to the retired Staging project and stays 404 on TEST
  assert.match(read('apps/technician/src/app/api/t83-sandbox-check/route.ts'),/'https:\/\/ygrvtndujbmeatexjdej\.supabase\.co'/);
  // the capture helper itself needs the Stage12 gate (STAGE12_IYZICO_SANDBOX_ENABLED stays false on technician)
  assert.match(read('apps/technician/src/lib/finance/iyzico-job-capture.ts'),/assertIyzicoStage12Environment\(process\.env\)/);
});

test('TS-3 /api/technician/odeme-hesabi: oturumdan kimlik, yalnız create/detail portu, değer günlüğü yok',()=>{
  const route=read('apps/technician/src/app/api/technician/odeme-hesabi/route.ts');
  assert.equal((route.match(/requireRole\('technician'\)/g)??[]).length,2);
  assert.match(route,/registerTechnician\(account\.id,application\)/);assert.match(route,/reconcileTechnician\(account\.id\)/);
  assert.match(route,/return \{submerchantCreate:input=>get\(\)\.submerchantCreate\(input\),submerchantRetrieve:input=>get\(\)\.submerchantRetrieve\(input\)\};/);
  assert.doesNotMatch(route,/console\.|registerPlatform|reconcilePlatform|reviewTechnician/);
  assert.match(route,/MAX_BODY_BYTES=16_384/);assert.match(route,/unexpected_field/);
});
