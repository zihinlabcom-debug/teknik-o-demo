import test from 'node:test';
// Executes REAL repository sources with mock SDK responses; no Supabase/JWT integration.
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import ts from 'typescript';
import {AsyncLocalStorage} from 'node:async_hooks';
import {fileURLToPath} from 'node:url';
import {AuthApiError,AuthSessionMissingError,AuthRetryableFetchError,isAuthApiError,isAuthSessionMissingError} from '@supabase/supabase-js';
const repo=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const sources={ 'mobile-gateway.ts':'src/lib/mobile-gateway.ts', 'mobile-principal.ts':'src/lib/mobile-principal.ts', 'api-client.ts':'mobile/packages/api-client/src/index.ts', 'isolation.ts':'mobile/packages/auth/src/isolation.ts', 'contracts.ts':'mobile/packages/contracts/src/index.ts' };
const network=async()=>{throw Error('Real network prohibited in A2 source tests');};
function load(name,modules={},extra={}){
 const exports={};
 const output=ts.transpileModule(fs.readFileSync(path.join(repo,sources[name]),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022},reportDiagnostics:true});
 assert.equal((output.diagnostics??[]).filter(d=>d.category===ts.DiagnosticCategory.Error).length,0);
 vm.runInNewContext(output.outputText,{exports,require:n=>{assert.ok(n in modules,'Unexpected import '+n);return modules[n];},Request,Response,AbortController,URL,setTimeout,clearTimeout,fetch:network,...extra},{filename:name});
 return exports;
}
const tokenA='synthetic.A.'+'a'.repeat(32), tokenB='synthetic.B.'+'b'.repeat(32);
function fixture(config={}){
 const env={VERCEL_GIT_COMMIT_REF:'codex/t112-native-mobile',VERCEL_ENV:'preview',NODE_ENV:'production',T113_MOBILE_READ_ENABLED:'true',APP_ENV:'staging',NEXT_PUBLIC_SUPABASE_URL:'https://ysbaycbflopdmzwfhhnc.supabase.co',T100_SIMULATION_ONLY:'true',STAGE12_IYZICO_SANDBOX_ENABLED:'false',T100_IYZICO_EXECUTION_ENABLED:'false',NEXT_PUBLIC_SUPABASE_ANON_KEY:'synthetic-public',SUPABASE_SERVICE_ROLE_KEY:'synthetic-server',...config.env};
 const principal=load('mobile-principal.ts',{'node:async_hooks':{AsyncLocalStorage}});
 const calls={auth:0,account:0,ready:0,reads:0,clients:0,actors:[]};
 const createClient=(url,key,options)=>{
  calls.clients++;
  return {
   auth:{getUser:async token=>{
    calls.auth++;assert.equal(options.global.headers.Authorization,'Bearer '+token);
    if(config.onAuth)await config.onAuth(token);
    if(config.authThrows)throw Error('synthetic network failure');
    if(config.authError)return {data:{user:null},error:config.authError};
    return {data:{user:{id:token===tokenB?'B':'A',email:'synthetic@example.invalid',email_confirmed_at:config.unconfirmed?null:'2026-01-01',...config.user}},error:null};
   }},
   from:table=>{
    calls.account++;assert.equal(table,'users');let actor;
    return {select(columns){assert.equal(columns,'id,role,is_active,is_test');return this;},eq(col,id){assert.equal(col,'id');actor=id;return this;},async maybeSingle(){
     return {data:config.noAccount?null:{id:actor,role:config.actualRole??config.role??'customer',is_active:true,is_test:true,...config.account},error:config.accountError??null};
    }};
   },
   rpc:async name=>{
    calls.ready++;assert.equal(name,'email_account_ready','A must never call the removed session RPC');
    return {data:Object.hasOwn(config,'ready')?config.ready:true,error:config.readyError??null};
   }
  };
 };
 const gateway=load('mobile-gateway.ts',{'server-only':{},'@supabase/supabase-js':{createClient,isAuthApiError,isAuthSessionMissingError},'./mobile-principal':principal},{process:{env}});
 async function run({token=tokenA,headers,signal,method='GET',url='https://preview/api/mobile/v1/account?user_id=B'}={}){
  const request=new Request(url,{method,headers:headers??{Authorization:'Bearer '+token},signal});
  const response=await gateway.mobileRead(request,config.role??'customer',async()=>{
   calls.reads++;const actor=principal.mobileAccount();assert.ok(actor);calls.actors.push(actor.id);
   if(config.onRead)await config.onRead(actor);
   return {id:actor.id,rows:[{owner:actor.id}]};
  });
  return {status:response.status,body:await response.json(),headers:Object.fromEntries(response.headers)};
 }
 return {run,calls,principal};
}
function check(id,name,expected,fn){ return test('A '+id+' '+name+' [mock]',async()=>{await fn();}); }
async function deny(config,status,code,request={}){
 const f=fixture(config),r=await f.run(request);
 assert.equal(r.status,status);assert.equal(r.body.error.code,code);assert.equal(f.calls.reads,0);
 return {status:r.status,code:r.body.error.code,businessReads:f.calls.reads,authCalls:f.calls.auth};
}
await check(1,'Valid customer','200; actor A; readiness called; no session RPC',async()=>{
 const f=fixture(),r=await f.run();assert.equal(r.status,200);assert.equal(r.body.data.id,'A');assert.equal(f.calls.auth,1);assert.equal(f.calls.ready,1);assert.equal(r.headers['cache-control'],'private, no-store');assert.equal(r.headers.vary,'Authorization');return r;
});
await check(2,'Valid technician','200 under technician role',async()=>{
 const f=fixture({role:'technician'}),r=await f.run();assert.equal(r.status,200);assert.equal(r.body.data.id,'A');return r;
});
await check(3,'Wrong role','403 account_unavailable',()=>deny({actualRole:'technician'},403,'account_unavailable'));
await check(4,'Suspended account','403 account_unavailable',()=>deny({account:{is_active:false}},403,'account_unavailable'));
await check(5,'Email unconfirmed','401 invalid_session',()=>deny({unconfirmed:true},401,'invalid_session'));
await check(6,'Invalid JWT Auth rejection mocked','401 invalid_session',()=>deny({authError:new AuthApiError('synthetic bad JWT',403,'bad_jwt')},401,'invalid_session'));
await check(7,'Expired JWT Auth rejection mocked','401 invalid_session',()=>deny({authError:new AuthApiError('synthetic expired JWT',401,'bad_jwt')},401,'invalid_session'));
await check(8,'Signed-out Auth session rejection mocked','401 session_revoked',()=>deny({authError:new AuthSessionMissingError()},401,'session_revoked'));
await check('9a','Client-supplied other user id ignored','Only authenticated actor A rows',async()=>{
 const f=fixture(),r=await f.run({url:'https://preview/api/mobile/v1/account?user_id=B'});assert.equal(r.body.data.id,'A');assert.equal(r.body.data.rows[0].owner,'A');return r.body;
});
await check('9b','Mismatched account row identity','403 account_unavailable',()=>deny({account:{id:'B'}},403,'account_unavailable'));
await check('10a','Auth network throws','503 session_verification_unavailable',()=>deny({authThrows:true},503,'session_verification_unavailable'));
await check('10b','Auth 503 error','503 session_verification_unavailable',()=>deny({authError:new AuthRetryableFetchError('synthetic outage',503)},503,'session_verification_unavailable'));
await check(11,'Email RPC failure','503 mobile_unavailable',()=>deny({readyError:{code:'XX000',message:'synthetic internal'}},503,'mobile_unavailable'));
await check('12a','Canceled request and retry with canceled signal','Both attempts 503; zero business/Auth reads',async()=>{
 const controller=new AbortController();controller.abort();const f=fixture();const a=await f.run({signal:controller.signal}),b=await f.run({signal:controller.signal});
 assert.equal(a.status,503);assert.equal(b.status,503);assert.equal(f.calls.auth,0);assert.equal(f.calls.reads,0);return {first:a.status,retry:b.status,calls:f.calls};
});
await check('12b','Abort while Auth pending','503 before business read',async()=>{
 const controller=new AbortController();const f=fixture({onAuth:()=>controller.abort()});const r=await f.run({signal:controller.signal});
 assert.equal(r.status,503);assert.equal(r.body.error.code,'request_cancelled');assert.equal(f.calls.reads,0);return {status:r.status,businessReads:f.calls.reads};
});
await check('12c','Fresh repeated GET reauthenticates','2 Auth checks and 2 reads; no mutation/idempotency promise',async()=>{
 const f=fixture();assert.equal((await f.run()).status,200);assert.equal((await f.run()).status,200);assert.equal(f.calls.auth,2);assert.equal(f.calls.reads,2);return f.calls;
});
await check('13a','Concurrent user isolation in candidate AsyncLocalStorage','A and B retain own principal across await',async()=>{
 const f=fixture({onRead:async()=>new Promise(resolve=>setTimeout(resolve,2))});const [a,b]=await Promise.all([f.run({token:tokenA}),f.run({token:tokenB})]);
 assert.equal(a.body.data.id,'A');assert.equal(b.body.data.id,'B');assert.equal(f.principal.mobileAccount(),null);return {a:a.body.data,b:b.body.data};
});
await check('13b','Client stale-response ticket on user change','Old ticket invalid; new ticket valid',async()=>{
 const {isolation}=load('isolation.ts');const gate=isolation();const old=gate.ticket();gate.invalidate();const current=gate.ticket();assert.equal(old(),false);assert.equal(current(),true);return {old:old(),current:current()};
});
const api=load('api-client.ts');
for(const [label,url]of [
 ['customer preview','https://teknik-o-customer-git-codex-t112-native-mobile-teknik-o.vercel.app'],
 ['technician preview','https://teknik-o-technician-git-codex-t112-native-mobile-teknik-o.vercel.app'],
 ['localhost','http://localhost:8098'],
 ['loopback','http://127.0.0.1:8098']
]){
 await check('14-allow-'+label,'Allowed API origin '+label,'Accepted origin; bearer GET; redirect error',async()=>{
  let calls=0;const client=api.createApi(url,async()=>tokenA,async(input,init)=>{calls++;assert.equal(init.method,'GET');assert.equal(init.redirect,'error');assert.equal(init.headers.Authorization,'Bearer '+tokenA);return Response.json({data:{ok:true}});});
  assert.equal((await client.read('account')).ok,true);assert.equal(calls,1);return {url,transportCalls:calls};
 });
}
for(const url of ['https://example.invalid','http://example.invalid','https://teknik-o-customer-git-codex-t112-native-mobile-teknik-o.vercel.app.evil.invalid','https://user:pass@localhost','http://localhost:8098/path','http://localhost:8098/?token=synthetic']){
 await check('14-deny-'+url,'Forbidden origin '+url,'Rejected before transport',async()=>{
  assert.throws(()=>api.createApi(url,async()=>tokenA,network));return {rejected:true,url};
 });
}
await check('15a','Readiness false','403 account_incomplete',()=>deny({ready:false},403,'account_incomplete'));
await check('15b','Missing Bearer cookie-only request','401 invalid_session',()=>deny({},401,'invalid_session',{headers:{Cookie:'synthetic'}}));
await check('15c','Auth unknown error','503 session_verification_unavailable',()=>deny({authError:new AuthApiError('unknown upstream response',403,'unexpected_unknown_code')},503,'session_verification_unavailable'));
await check('15d','Auth 429','503 session_verification_unavailable',()=>deny({authError:new AuthApiError('synthetic limit',429,'over_request_rate_limit')},503,'session_verification_unavailable'));
await check('15e','Account database error','503 mobile_unavailable',()=>deny({accountError:{code:'XX000'}},503,'mobile_unavailable'));
await check('15f','Unsafe environment before client creation','503 mobile_disabled, no SDK client',async()=>{
 const f=fixture({env:{NEXT_PUBLIC_SUPABASE_URL:'https://ygrvtndujbmeatexjdej.supabase.co'}}),r=await f.run();assert.equal(r.status,503);assert.equal(f.calls.clients,0);return r;
});
await check('15g','Non-test account blocked','403 account_unavailable',()=>deny({account:{is_test:false}},403,'account_unavailable'));
await check('15h','Truthy account flags are not booleans','403 account_unavailable',()=>deny({account:{is_active:'true'}},403,'account_unavailable'));
await check('15i','Auth 5xx takes precedence over misleading invalid-token code','503 session_verification_unavailable',()=>deny({authError:new AuthApiError('synthetic upstream inconsistency',503,'bad_jwt')},503,'session_verification_unavailable'));
await check('sensitive-method','Mutation request rejected by candidate','405 mobile_read_only; no business reads',()=>deny({},405,'mobile_read_only',{method:'POST'}));
await check('sensitive-capability','Shared capability flags remain closed','finance=false, serviceMutations=false',async()=>{
 const {capabilities}=load('contracts.ts');assert.equal(capabilities.finance,false);assert.equal(capabilities.serviceMutations,false);return capabilities;
});
await check('unverified-principal','Caller cannot forge context object','withMobileAccount rejects nonverified actor',async()=>{
 const f=fixture();assert.throws(()=>f.principal.withMobileAccount({id:'B',role:'customer',is_active:true,is_test:true},()=>true));return {rejected:true};
});
await check('api-resource','API client cannot request refund resource','Rejected; no transport',async()=>{
 const client=api.createApi('http://localhost:8098',async()=>tokenA,network);await assert.rejects(client.read('refund'));return {rejected:true};
});
await check('missing-profile','Missing application user row','403 account_unavailable',()=>deny({noAccount:true},403,'account_unavailable'));
await check('missing-email','Missing verified-user email','401 invalid_session',()=>deny({user:{email:null}},401,'invalid_session'));
await check('missing-user-id','Missing Auth user identity','401 invalid_session',()=>deny({user:{id:''}},401,'invalid_session'));
for(const [name,value]of [['null',null],['string','true'],['number',1],['object',{}]]){
 await check('readiness-'+name,'Readiness must be boolean true: '+name,'403 account_incomplete',()=>deny({ready:value},403,'account_incomplete'));
}
await check('429-code-conflict','Auth429 overrides misleading token code','503 session_verification_unavailable',()=>deny({authError:new AuthApiError('synthetic rate limit',429,'bad_jwt')},503,'session_verification_unavailable'));
