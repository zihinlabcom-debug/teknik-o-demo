import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import {AsyncLocalStorage} from 'node:async_hooks';
import {isAuthApiError,isAuthSessionMissingError} from '@supabase/supabase-js';
function load(path,modules,extra={}){
 const exports={};vm.runInNewContext(ts.transpileModule(fs.readFileSync(new URL('../'+path,import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,
 {exports,require:name=>{if(name==='./mobile-profile-command'&&modules['./mobile-principal'])return load('src/lib/mobile-profile-command.ts',{'./mobile-principal':modules['./mobile-principal']});assert.ok(name in modules,name);return modules[name]},Request,Response,URL,...extra});return exports;
}
function fixture(options={}){
 const principal=load('src/lib/mobile-principal.ts',{'node:async_hooks':{AsyncLocalStorage}});
 let writes=0,auth=0;
 const env={VERCEL_ENV:'preview',VERCEL_GIT_COMMIT_REF:'codex/t112-native-mobile',T113_MOBILE_READ_ENABLED:'true',APP_ENV:'staging',NEXT_PUBLIC_SUPABASE_URL:'https://ysbaycbflopdmzwfhhnc.supabase.co',NEXT_PUBLIC_SUPABASE_ANON_KEY:'synthetic',SUPABASE_SERVICE_ROLE_KEY:'synthetic-server',T100_SIMULATION_ONLY:'true',STAGE12_IYZICO_SANDBOX_ENABLED:'false',T100_IYZICO_EXECUTION_ENABLED:'false',...options.env};
 const createClient=()=>({auth:{getUser:async()=>{auth++;if(options.authFail)throw Error('network');return {data:{user:{id:'A',email:'synthetic@example.invalid',email_confirmed_at:'2026-01-01'}},error:null}}},from:()=>({select(){return this},eq(){return this},maybeSingle:async()=>({data:{id:'A',role:options.role??'technician',is_active:true,is_test:true},error:null})}),rpc:async()=>({data:options.ready!==false,error:null})});
 const gateway=load('src/lib/mobile-gateway.ts',{'server-only':{},'@supabase/supabase-js':{createClient,isAuthApiError,isAuthSessionMissingError},'./mobile-principal':principal},{process:{env}});
 const run=async({method='PUT',cookieOnly=false}={})=>{const response=await gateway.mobileAvailabilityWrite(new Request('https://preview/api/mobile/v1/availability',{method,headers:cookieOnly?{cookie:'synthetic'}:{Authorization:'Bearer '+'a'.repeat(30)}}),async()=>{writes++;assert.equal(principal.mobileAccount().id,'A');return {available:false,approved:true}});return {status:response.status,body:await response.json(),cache:response.headers.get('cache-control')}};
 const named=async(kind,{method=kind==='profile'?'PUT':'POST',cookieOnly=false}={})=>{const req=new Request('https://preview/api/mobile/v1/'+kind,{method,headers:cookieOnly?{cookie:'synthetic'}:{Authorization:'Bearer '+'a'.repeat(30)}}),business=async()=>{writes++;return {id:principal.mobileAccount().id}};const response=kind==='push-register'?await gateway.mobilePushRegistrationWrite(req,'customer',business):kind==='push-revoke'?await gateway.mobilePushRevocationWrite(req,'customer',business):kind==='phone'?await gateway.mobilePhoneContactWrite(req,'customer',business):kind==='offer-decline'?await gateway.mobileOfferDeclineWrite(req,business):kind==='service-media'?await gateway.mobileServiceAttachmentWrite(req,'customer',business):kind==='job-updates'?await gateway.mobileJobUpdateWrite(req,business):kind==='communication'?await gateway.mobileCommunicationWrite(req,'customer',business):kind==='rating'?await gateway.mobileRatingWrite(req,business):kind==='notification-read'?await gateway.mobileNotificationReadWrite(req,'customer',business):kind==='create-request'?await gateway.mobileCreateRequest(req,business):kind==='request-action'?await gateway.mobileRequestWrite(req,business):kind==='support'?await gateway.mobileSupportWrite(req,'customer',business):kind==='storage'?await gateway.mobileStorageWrite(req,'technician',business):kind==='assessment'?await gateway.mobileAssessment(req,business):kind==='profile'?await gateway.mobileProfileWrite(req,'customer',business):await gateway.mobileServiceCommand(req,'technician',business);return {status:response.status,body:await response.json()}};
 return {run,named,writes:()=>writes,auth:()=>auth};
}
test('Availability write remains disabled by default after full authentication [mock]',async()=>{const f=fixture(),r=await f.run();assert.equal(r.status,503);assert.equal(r.body.error.code,'mobile_write_disabled');assert.equal(f.auth(),1);assert.equal(f.writes(),0)});
for(const [name,options,status]of [['wrong role',{role:'customer'},403],['readiness false',{ready:false},403],['Auth outage',{authFail:true},503],['production',{env:{VERCEL_ENV:'production'}},503],['other Supabase',{env:{NEXT_PUBLIC_SUPABASE_URL:'https://production.invalid'}},503]]){
 test('Availability command denies '+name+' before write [mock]',async()=>{const f=fixture({...options,env:{T137_MOBILE_AVAILABILITY_ENABLED:'true',...options.env}}),r=await f.run();assert.equal(r.status,status);assert.equal(f.writes(),0)});
}
test('Explicit opt-in still requires Bearer and PUT; success is scoped and no-store [mock]',async()=>{
 const f=fixture({env:{T137_MOBILE_AVAILABILITY_ENABLED:'true'}});assert.equal((await f.run({cookieOnly:true})).status,401);assert.equal((await f.run({method:'POST'})).status,405);assert.equal(f.writes(),0);
 const r=await f.run();assert.equal(r.status,200);assert.equal(r.cache,'private, no-store');assert.equal(f.writes(),1);
});
test('Profile readers reject unverified or wrong-role scopes before creating privileged client [mock]',async()=>{
 let clients=0;const principal=load('src/lib/mobile-principal.ts',{'node:async_hooks':{AsyncLocalStorage}});
 const reader=load('src/lib/mobile-profile-reader.ts',{'server-only':{},'@supabase/supabase-js':{createClient(){clients++;throw Error('must not create')}},'./mobile-principal':principal},{process:{env:{}}});
 await assert.rejects(reader.readOwnMobileProfile(),e=>e.status===401);await assert.rejects(reader.readOwnMobileAddresses(),e=>e.status===403);assert.equal(clients,0);
});
test('Own profile and addresses use server actor predicates; avatar signing refuses another owner path [mock DB]',async()=>{
 const principal=load('src/lib/mobile-principal.ts',{'node:async_hooks':{AsyncLocalStorage}}),queries=[];let badPath=false,signatures=0;
 const actor=await principal.verifyMobile(new Request('https://preview',{headers:{Authorization:'Bearer '+'a'.repeat(30)}}),'customer',{
  user:async()=>({id:'A',email:'synthetic@example.invalid',email_confirmed_at:'2026-01-01'}),account:async()=>({id:'A',role:'customer',is_active:true,is_test:true}),ready:async()=>true});
 const db={from(table){const q={table,predicates:[]};queries.push(q);return {select(fields){q.fields=fields;return this},eq(key,value){q.predicates.push([key,value]);return this},is(){return this},not(){return this},order(){return this},
  async single(){return {data:{id:'A',name:'Sentetik',phone:''},error:null}},async maybeSingle(){return {data:{avatar_path:badPath?'customer/B/avatar':null},error:null}},async limit(count){q.limit=count;return {data:[],error:null}}}},storage:{from(){return {createSignedUrl(){signatures++;throw Error('must not sign')}}}}};
 const reader=load('src/lib/mobile-profile-reader.ts',{'server-only':{},'@supabase/supabase-js':{createClient:()=>db},'./mobile-principal':principal},{process:{env:{NEXT_PUBLIC_SUPABASE_URL:'https://ysbaycbflopdmzwfhhnc.supabase.co',SUPABASE_SERVICE_ROLE_KEY:'synthetic'}}});
 await principal.withMobileAccount(actor,async()=>{
  assert.equal((await reader.readOwnMobileProfile()).id,'A');assert.equal((await reader.readOwnMobileAddresses()).length,0);
  assert.ok(queries.find(q=>q.table==='users').predicates.some(([k,v])=>k==='id'&&v==='A'));
  assert.ok(queries.find(q=>q.table==='customer_profiles').predicates.some(([k,v])=>k==='user_id'&&v==='A'));
  const addresses=queries.find(q=>q.table==='customer_addresses');assert.ok(addresses.predicates.some(([k,v])=>k==='customer_id'&&v==='A'));assert.equal(addresses.limit,3);
  badPath=true;await assert.rejects(reader.readOwnMobileProfile(),e=>e.code==='invalid_avatar_path');assert.equal(signatures,0);
 });
});
test('Customer profile rejects extra authority fields and malformed addresses before RPC [unit]',()=>{
 const principal=load('src/lib/mobile-principal.ts',{'node:async_hooks':{AsyncLocalStorage}});
 const {customerProfileInput}=load('src/lib/mobile-profile-command.ts',{'./mobile-principal':principal});
 const good={name:'  Sentetik Müşteri  ',addresses:[{label:' Ev ',cityId:34,districtId:1,addressLine:' Mahalle sokak bina 1 '}]};
 const parsed=customerProfileInput(good);assert.equal(parsed.name,'Sentetik Müşteri');assert.equal(parsed.addresses[0].slot,1);assert.equal(parsed.addresses[0].label,'Ev');
 for(const bad of [{...good,actor:'B'},{...good,email:'other@example.invalid'},{name:'Test'}, {...good,addresses:[{...good.addresses[0],slot:2}]},{...good,addresses:[{...good.addresses[0],districtId:'1'}]},{...good,addresses:[...good.addresses,...good.addresses,...good.addresses,...good.addresses]}])assert.throws(()=>customerProfileInput(bad),e=>e.status===400);
});
test('Customer profile RPC uses only verified id/email, persists all desired slots and verifies readback [mock persistence]',async()=>{
 const principal=load('src/lib/mobile-principal.ts',{'node:async_hooks':{AsyncLocalStorage}});
 const actor=await principal.verifyMobile(new Request('https://preview',{headers:{Authorization:'Bearer '+'a'.repeat(30)}}),'customer',{user:async()=>({id:'A',email:'canonical@example.invalid',email_confirmed_at:'2026-01-01'}),account:async()=>({id:'A',role:'customer',is_active:true,is_test:true}),ready:async()=>true});
 let name='Before',rows=[],calls=0,conflict=false;
 const db={async rpc(fn,args){calls++;assert.equal(fn,'update_customer_profile');assert.equal(args.p_actor_id,'A');assert.equal(args.p_email,'canonical@example.invalid');name=args.p_name;rows=args.p_addresses.map(a=>({id:'address-'+a.slot,profile_slot:a.slot,label:a.label,city_id:a.cityId,district_id:a.districtId,city:'İl',district:'İlçe',address_line:a.addressLine,is_default:a.slot===1}));return {data:true,error:null}},from(table){return {select(){return this},eq(key,id){assert.equal(id,'A');return this},is(){return this},not(){return this},order(){return this},async single(){return {data:{id:'A',name:conflict?'Concurrent edit':name,phone:''},error:null}},async maybeSingle(){return {data:{avatar_path:null},error:null}},async limit(){return {data:rows,error:null}}}}};
 const reader=load('src/lib/mobile-profile-reader.ts',{'server-only':{},'@supabase/supabase-js':{createClient:()=>db},'./mobile-principal':principal},{process:{env:{NEXT_PUBLIC_SUPABASE_URL:'https://ysbaycbflopdmzwfhhnc.supabase.co',SUPABASE_SERVICE_ROLE_KEY:'synthetic'}}});
 const body={name:'After',addresses:[{label:'İş',cityId:34,districtId:1,addressLine:'Mahalle sokak bina 1'},{label:'Ev',cityId:34,districtId:2,addressLine:'Mahalle sokak bina 2'}]};
 await principal.withMobileAccount(actor,async()=>{
  const result=await reader.writeOwnCustomerProfile(body);assert.equal(result.profile.name,'After');assert.equal(result.profile.email,'canonical@example.invalid');assert.equal(result.addresses[0].isDefault,true);assert.equal(result.addresses[1].isDefault,false);
  await reader.writeOwnCustomerProfile(body);assert.equal(rows.length,2,'desired-state replay must not duplicate addresses');
  await reader.writeOwnCustomerProfile({...body,addresses:[body.addresses[1]]});assert.equal(rows.length,1);assert.equal(rows[0].profile_slot,1);assert.equal(rows[0].is_default,true);
  conflict=true;await assert.rejects(reader.writeOwnCustomerProfile(body),e=>e.code==='profile_changed');
 });assert.equal(calls,4);
});

for(const [kind,key,role]of [['profile','T137_MOBILE_PROFILE_ENABLED','customer'],['service','T137_MOBILE_LIFECYCLE_ENABLED','technician'],['assessment','T137_MOBILE_ASSESSMENT_ENABLED','customer'],['storage','T137_MOBILE_STORAGE_ENABLED','technician'],['support','T137_MOBILE_SUPPORT_ENABLED','customer'],['request-action','T137_MOBILE_REQUEST_ACTIONS_ENABLED','customer'],['create-request','T137_MOBILE_CREATE_REQUEST_ENABLED','customer'],['communication','T137_MOBILE_SUPPORT_PREFERENCES_ENABLED','customer'],['rating','T137_MOBILE_RATINGS_ENABLED','customer'],['notification-read','T137_MOBILE_READ_RECEIPTS_ENABLED','customer'],['job-updates','T137_MOBILE_JOB_UPDATES_ENABLED','technician'],['service-media','T137_MOBILE_SERVICE_ATTACHMENTS_ENABLED','customer'],['offer-decline','T137_MOBILE_OFFER_DECLINE_ENABLED','technician']]){
 test(kind+' writes require separate opt-in after full role/readiness verification [mock]',async()=>{const off=fixture({role}),r=await off.named(kind);assert.equal(r.status,503);assert.equal(off.writes(),0);assert.equal(off.auth(),1);
 const enabled=fixture({role,env:{[key]:'true'}});assert.equal((await enabled.named(kind,{cookieOnly:true})).status,401);assert.equal(enabled.writes(),0);assert.equal((await enabled.named(kind)).status,200);assert.equal(enabled.writes(),1);
 const wrong=fixture({role:role==='customer'?'technician':'customer',env:{[key]:'true'}});assert.equal((await wrong.named(kind)).status,403);assert.equal(wrong.writes(),0);
 const outage=fixture({role,authFail:true,env:{[key]:'true'}});assert.equal((await outage.named(kind)).status,503);assert.equal(outage.writes(),0);
 });
}

test('Official sandbox mode requires explicit finance opt-in, exact target and mutually exclusive simulation flags [mock]',async()=>{
 const sandbox={T137_MOBILE_FINANCE_ENABLED:'true',T100_SIMULATION_ONLY:'false',STAGE12_IYZICO_SANDBOX_ENABLED:'true',T100_IYZICO_EXECUTION_ENABLED:'true',STAGE12_FAKE_FINANCE_ENABLED:'false',T137_MOBILE_AVAILABILITY_ENABLED:'true'};
 const enabled=fixture({env:sandbox});assert.equal((await enabled.run()).status,200);assert.equal(enabled.auth(),1);
 for(const override of [{T137_MOBILE_FINANCE_ENABLED:'false'},{T100_SIMULATION_ONLY:'true'},{T100_IYZICO_EXECUTION_ENABLED:'false'},{STAGE12_FAKE_FINANCE_ENABLED:'true'},{NEXT_PUBLIC_SUPABASE_URL:'https://other.invalid'},{VERCEL_ENV:'production'}]){const f=fixture({env:{...sandbox,...override}});assert.equal((await f.run()).status,503);assert.equal(f.writes(),0)}
});


test('Phone contact writes require both opt-ins, Bearer Auth/readiness, POST and service availability [mock actual Gateway]',async()=>{
 const flags={T137_MOBILE_PHONE_CONTACT_ENABLED:'true',T137_MOBILE_PHONE_PROVIDER_APPROVED:'true'};
 for(const options of [{},{env:{T137_MOBILE_PHONE_CONTACT_ENABLED:'true'}},{env:{T137_MOBILE_PHONE_PROVIDER_APPROVED:'true'}}]){const f=fixture({...options,role:'customer'});assert.equal((await f.named('phone')).status,503);assert.equal(f.writes(),0)}
 const f=fixture({role:'customer',env:flags});assert.equal((await f.named('phone',{cookieOnly:true})).status,401);assert.equal((await f.named('phone',{method:'GET'})).status,405);assert.equal((await f.named('phone')).status,200);assert.equal(f.writes(),1);
 for(const [options,status]of [[{role:'technician'},403],[{ready:false},403],[{authFail:true},503]]){const denied=fixture({role:'customer',...options,env:flags});assert.equal((await denied.named('phone')).status,status);assert.equal(denied.writes(),0)}
});


test('Push registration needs both opt-ins; shutdown does not disable authenticated revocation or relax Gateway guards [mock]',async()=>{
 const flags={T137_MOBILE_PUSH_REGISTRATION_ENABLED:'true',T137_MOBILE_PUSH_PROVIDER_APPROVED:'true'};
 for(const env of [{},{T137_MOBILE_PUSH_REGISTRATION_ENABLED:'true'},{T137_MOBILE_PUSH_PROVIDER_APPROVED:'true'}]){const f=fixture({role:'customer',env});assert.equal((await f.named('push-register')).status,503);assert.equal(f.writes(),0)}
 const enabled=fixture({role:'customer',env:flags});assert.equal((await enabled.named('push-register')).status,200);
 const cleanup=fixture({role:'customer'});assert.equal((await cleanup.named('push-revoke')).status,200);assert.equal((await cleanup.named('push-revoke',{cookieOnly:true})).status,401);assert.equal((await cleanup.named('push-revoke',{method:'GET'})).status,405);
 for(const [options,status]of [[{role:'technician'},403],[{ready:false},403],[{authFail:true},503]]){const f=fixture({role:'customer',...options,env:flags});assert.equal((await f.named('push-register')).status,status);assert.equal((await f.named('push-revoke')).status,status);assert.equal(f.writes(),0)}
});
