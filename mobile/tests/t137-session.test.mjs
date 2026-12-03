import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import ts from 'typescript';
import {isolation} from '../packages/auth/src/isolation.ts';
import {parseAccount} from '../packages/contracts/src/index.ts';
import {callbackCode,nativeAuthRedirect} from '../packages/auth/src/oauth-policy.ts';

const phoneModule={exports:{}};
new Function('require','module','exports','process',ts.transpileModule(readFileSync(new URL('../packages/auth/src/phone-contact.ts',import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText)(name=>assert.fail(name),phoneModule,phoneModule.exports,{env:{EXPO_PUBLIC_PHONE_CONTACT_ENABLED:'true'}});
const tick=()=>new Promise(resolve=>setImmediate(resolve));
function harness(role='customer'){
 let phoneApiImpl=async(action)=>action==='begin'?{ownerId:'A',phone:'+905552222222',intent:'a'.repeat(80),expiresAt:'2099-01-01T00:00:00Z',alreadyVerifiedInAuth:false}:{ownerId:'A',phone:'+905552222222',authPhoneVerified:true,profileSaved:true};
 let pushStored=null,pushApiImpl=async()=>{throw Error('No implicit push write')};
 let phoneUser={id:'A',email_confirmed_at:'2026-01-01',phone:'+905551111111',phone_confirmed_at:'2026-01-01'};
 let appleImpl=async()=>{throw Error('apple_auth_not_configured')};
 const slots=[],effects=[];let cursor=0,authEvent,foreground,session={user:{id:'A'},access_token:'synthetic-A'},clearCalls=0,writeCalls=0;
 const depsEqual=(a,b)=>a&&b&&a.length===b.length&&a.every((v,i)=>v===b[i]);
 const react={createElement:(type,props,...children)=>({type,props:{...props,children}}),createContext:()=>({Provider:'provider'}),
  useState(value){const i=cursor++;if(!(i in slots))slots[i]=typeof value==='function'?value():value;return [slots[i],next=>{slots[i]=typeof next==='function'?next(slots[i]):next}]},
  useRef(value){const i=cursor++;return slots[i]??(slots[i]={current:value})},
  useMemo(fn,deps){const i=cursor++;if(!slots[i]||!depsEqual(slots[i].deps,deps))slots[i]={deps,value:fn()};return slots[i].value},
  useCallback(fn,deps){return react.useMemo(()=>fn,deps)},
  useEffect(fn,deps){const i=cursor++;if(!slots[i]||!depsEqual(slots[i].deps,deps)){const previous=slots[i];slots[i]={deps};effects.push(()=>{previous?.cleanup?.();slots[i].cleanup=fn()})}},
 };
 const sdk={client:{auth:{getUser:async()=>({data:{user:phoneUser},error:null}),updateUser:async()=>({data:{user:phoneUser},error:null}),verifyOtp:async()=>{phoneUser={...phoneUser,phone:'+905552222222'};return {data:{user:phoneUser},error:null}},getSession:async()=>({data:{session},error:null}),startAutoRefresh(){},stopAutoRefresh(){},
  onAuthStateChange(fn){authEvent=fn;return {data:{subscription:{unsubscribe(){}}}}},signInWithPassword:async()=>({error:null})}},clear:async()=>{clearCalls++;session=null}};
 let readImpl=async name=>name==='account'?{id:session.user.id,role,active:true}:[];
 const pushModule={exports:{}};
 new Function('require','module','exports',ts.transpileModule(readFileSync(new URL('../packages/auth/src/push-installation.ts',import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText)(name=>name==='expo-secure-store'?{WHEN_UNLOCKED_THIS_DEVICE_ONLY:6,getItemAsync:async()=>pushStored,setItemAsync:async(_key,value)=>{pushStored=value}}:name==='expo-crypto'?{randomUUID:()=>assert.fail('No implicit registration')}:assert.fail(name),pushModule,pushModule.exports);
 const mocks={'expo/fetch':{fetch},react,'react-native':{AppState:{currentState:'active',addEventListener(_event,fn){foreground=fn;return {remove(){}}}},StyleSheet:{create:x=>x}},
  'react-native-safe-area-context':{},'expo-router':{},'./performance':{mark(){}},
  '@hizmetpey/auth':{createMobileAuth:()=>sdk,createPushInstallation:pushModule.exports.createPushInstallation,createPhoneContact:phoneModule.exports.createPhoneContact,isolation,createPasswordRecovery:()=>({invalidate(){},async complete(){},async request(){},async reset(){return {changed:true,sessionsRevoked:true}}}),signInWithApple:(...args)=>appleImpl(...args),signInWithGoogle:async()=>{throw Error('google_auth_not_configured')}},
  '@hizmetpey/api-client':{createApi:()=>({supportStatus:async(key,_signal,valid)=>{assert.equal(typeof valid,'function');if(!valid())throw Error('stale_account');return readImpl('support',key)},correctionHistory:async(cursor,_signal,valid)=>{assert.equal(typeof valid,'function');if(!valid())throw Error('stale_account');return readImpl('corrections',cursor)},paintingColors:async(query,_signal,valid)=>{assert.equal(typeof valid,'function');if(!valid())throw Error('stale_account');return readImpl('colors',query)},paymentHistory:async(cursor,_signal,valid)=>{assert.equal(typeof valid,'function');if(!valid())throw Error('stale_account');return readImpl('payments',cursor)},respondCaseQuestion:async(_id,_body,_signal,valid)=>{assert.equal(typeof valid,'function');if(!valid())throw Error('stale_account');writeCalls++;return {}},pushInstallation:async(action,body,_signal,valid)=>{assert.equal(typeof valid,'function');if(!valid())throw Error('stale_account');return pushApiImpl(action,body)},phoneContact:async(action,body,signal,valid)=>{assert.equal(typeof valid,'function');if(!valid())throw Error('stale_account');return phoneApiImpl(action,body)},read:(...args)=>readImpl(...args),setAvailability:async(_value,_signal,valid)=>{assert.equal(typeof valid,'function');if(!valid())throw Error('stale_account');writeCalls++;return {available:true,approved:true}},updateCustomerProfile:async(_body,_signal,valid)=>{assert.equal(typeof valid,'function');if(!valid())throw Error('stale_account');writeCalls++;return {}},technicianCommand:async(_cmd,_id,_body,_signal,valid)=>{assert.equal(typeof valid,'function');if(!valid())throw Error('stale_account');writeCalls++;return {}}})},
  '@hizmetpey/contracts':{parseAccount}};
 const mod={exports:{}};const js=ts.transpileModule(readFileSync(new URL('../packages/ui/src/index.tsx',import.meta.url),'utf8'),{compilerOptions:{jsx:ts.JsxEmit.React,module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,esModuleInterop:true}}).outputText;
 new Function('require','module','exports',js)(name=>{assert.ok(name in mocks,name);return mocks[name]},mod,mod.exports);
 const render=()=>{cursor=0;return mod.exports.MobileSessionProvider({role,children:null}).props.value};
 const commit=()=>{while(effects.length)effects.shift()()};
 return {render,commit,event:(...args)=>authEvent(...args),foreground:()=>foreground('active'),sdk,
  setPushStored:value=>pushStored=JSON.stringify(value),pushStored:()=>JSON.parse(pushStored),setPushApi:fn=>pushApiImpl=fn,setPhoneApi:fn=>phoneApiImpl=fn,setPhoneUser:value=>phoneUser=value,setApple:fn=>appleImpl=fn,setSession:value=>session=value,setRead:fn=>readImpl=fn,clears:()=>clearCalls,writes:()=>writeCalls};
}
test('Real Provider callbacks stay stable; account switch hides old account and rejects late rows [mock SDK/hooks]',async()=>{
 const h=harness();h.render();h.commit();await tick();const first=h.render();assert.equal(first.state,'ready');assert.equal(first.account.id,'A');
 assert.equal(h.render().read,first.read);
 let release;h.setRead(async name=>name==='account'?{id:'B',role:'customer',active:true}:new Promise(r=>release=r));
 const pending=first.read('requests');const denied=assert.rejects(pending,/stale_account/);
 h.setSession({user:{id:'B'},access_token:'synthetic-B'});h.event('SIGNED_IN');assert.equal(h.render().account,null);
 release([{owner:'A'}]);await denied;await tick();const next=h.render();assert.equal(next.account.id,'B');assert.equal(next.state,'ready');
});
test('Real Provider fails closed on outage and revalidates on foreground without erasing credentials [mock]',async()=>{
 const h=harness();h.setRead(async()=>{throw Object.assign(Error('outage'),{code:'session_verification_unavailable',status:503})});h.render();h.commit();await tick();assert.equal(h.render().state,'anonymous');assert.equal(h.clears(),0);
 h.setRead(async()=>({id:'A',role:'customer',active:true}));h.foreground();await tick();assert.equal(h.render().state,'ready');
});
test('Real Provider rejects wrong role and Auth/Gateway principal mismatch [mock]',async()=>{
 for(const account of [{id:'A',role:'technician',active:true},{id:'B',role:'customer',active:true}]){
  const h=harness();h.setRead(async()=>account);h.render();h.commit();await tick();assert.equal(h.render().state,'anonymous');assert.equal(h.render().account,null);
 }
});
test('Read rejection immediately invalidates access; sign-out hides cached account [mock]',async()=>{
 const h=harness();h.render();h.commit();await tick();const ready=h.render();h.setRead(async()=>{throw Object.assign(Error('invalid'),{status:401,code:'invalid_session'})});
 await assert.rejects(ready.read('requests'),/invalid/);assert.equal(h.render().account,null);await assert.rejects(ready.read('requests'),/unauthenticated/);
 h.event('SIGNED_OUT');assert.equal(h.render().state,'anonymous');
});
test('Native PKCE callback only accepts the role-specific code URL, never raw tokens or an arbitrary host [unit]',()=>{
 const code='a'.repeat(32),url=nativeAuthRedirect('customer')+'?code='+code;assert.equal(callbackCode(url,'customer'),code);
 for(const raw of [url.replace('customer','technician'),url+'&code='+code,url+'#access_token=synthetic',url+'&next=https://evil.invalid',url.replace('auth/callback','evil/callback'),url.replace('hizmetpey-customer-dev:','https:'),nativeAuthRedirect('customer')+'?access_token=synthetic'])assert.throws(()=>callbackCode(raw,'customer'),/invalid_auth_callback/);
});
test('Google flow uses official SDK PKCE, validates provider origin, and never exchanges a canceled/forged response [mock SDK/browser]',async()=>{
 const source=readFileSync(new URL('../packages/auth/src/oauth.ts',import.meta.url),'utf8'),code=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 const env={EXPO_PUBLIC_GOOGLE_AUTH_ENABLED:'true'};let browserResult={type:'cancel'},opened=0,exchanges=0,origin='https://ysbaycbflopdmzwfhhnc.supabase.co';
 const mod={exports:{}};new Function('require','module','exports','process',code)(name=>{
  if(name==='./oauth-policy')return {callbackCode,nativeAuthRedirect};assert.equal(name,'expo-web-browser');return {async openAuthSessionAsync(){opened++;return browserResult}};
 },mod,mod.exports,{env});
 const sdk={auth:{async signInWithOAuth({provider,options}){assert.equal(provider,'google');assert.equal(options.skipBrowserRedirect,true);assert.equal(options.queryParams.prompt,'select_account');const u=new URL(origin+'/auth/v1/authorize');u.search=new URLSearchParams({provider,redirect_to:options.redirectTo,code_challenge_method:'s256',code_challenge:'synthetic-challenge'});return {data:{url:u.href},error:null}},async exchangeCodeForSession(code){exchanges++;assert.equal(code,'a'.repeat(32));return {data:{session:{}},error:null}}}};
 assert.equal(await mod.exports.signInWithGoogle(sdk,'customer'),'cancelled');assert.equal(exchanges,0);
 browserResult={type:'success',url:nativeAuthRedirect('technician')+'?code='+'a'.repeat(32)};
 await assert.rejects(mod.exports.signInWithGoogle(sdk,'customer'),/invalid_auth_callback/);assert.equal(exchanges,0);
 browserResult={type:'success',url:nativeAuthRedirect('customer')+'?code='+'a'.repeat(32)};
 assert.equal(await mod.exports.signInWithGoogle(sdk,'customer'),'exchanged');assert.equal(exchanges,1);
 origin='https://evil.invalid';await assert.rejects(mod.exports.signInWithGoogle(sdk,'customer'),/invalid_oauth_origin/);assert.equal(exchanges,1);
 const before=opened;env.EXPO_PUBLIC_GOOGLE_AUTH_ENABLED='false';await assert.rejects(mod.exports.signInWithGoogle(sdk,'customer'),/google_auth_not_configured/);assert.equal(opened,before);
});

test('Recovery-to-login never reauthorizes the previous session while the new sign-in is pending [mock SDK/hooks]',async()=>{
 const h=harness();h.render();h.commit();await tick();await h.render().completePasswordRecovery('synthetic callback fixture');assert.equal(h.render().recoveryAllowed,true);h.commit();await tick();
 let release;h.sdk.client.auth.signInWithPassword=()=>new Promise(resolve=>release=()=>{h.setSession({user:{id:'B'},access_token:'synthetic-B'});resolve({error:null})});
 const login=h.render().login('synthetic@example.invalid','synthetic-password');h.render();h.commit();await tick();assert.equal(h.render().state,'loading');assert.equal(h.render().account,null);release();await login;assert.equal(h.render().account.id,'B');assert.equal(h.render().recoveryAllowed,false);
});

test('Old UI mutation callbacks cannot submit account A data under account B credentials [mock SDK/hooks]',async()=>{
 for(const role of ['customer','technician']){const h=harness(role);h.render();h.commit();await tick();const old=h.render();h.setSession({user:{id:'B'},access_token:'synthetic-B'});h.event('SIGNED_IN');h.render();h.commit();await tick();assert.equal(h.render().account.id,'B');
  if(role==='customer'){await assert.rejects(old.updateCustomerProfile({name:'Account A',addresses:[]}),/unauthenticated/);assert.equal(h.writes(),0);await h.render().updateCustomerProfile({name:'Account B',addresses:[]});}
  else{await assert.rejects(old.technicianCommand('start','10000000-0000-4000-8000-000000000001'),/unauthenticated/);assert.equal(h.writes(),0);await h.render().setAvailability(true);}
  assert.equal(h.writes(),1);await assert.rejects(old.read('categories'),/unauthenticated/);
 }
});

 test('Apple exchange is never product authorization without the canonical account Gateway [mock hooks]',async()=>{
 const h=harness();h.render();h.commit();await tick();h.setApple(async()=> 'exchanged');h.setRead(async()=>({id:'A',role:'technician',active:true}));await h.render().appleLogin();assert.equal(h.render().state,'anonymous');assert.equal(h.render().account,null);
 h.setSession({user:{id:'B'},access_token:'synthetic-B'});h.setRead(async()=>({id:'B',role:'customer',active:true}));await h.render().appleLogin();assert.equal(h.render().state,'ready');assert.equal(h.render().account.id,'B');
 });

test('Native picker keeps its UI mounted but denies API actions through foreground and mandatory Gateway revalidation [mock SDK/hooks]',async()=>{
 const h=harness();h.render();h.commit();await tick();let releasePicker,releaseCheck;const selected=new Promise(resolve=>releasePicker=resolve),checked=new Promise(resolve=>releaseCheck=resolve);
 h.setRead(async()=>checked);const pending=h.render().nativeInteraction(()=>selected);h.foreground();assert.equal(h.render().account.id,'A');await assert.rejects(h.render().updateCustomerProfile({name:'A',addresses:[]}),/session_verification_pending/);assert.equal(h.writes(),0);
 releasePicker({name:'selected.png'});await tick();await assert.rejects(h.render().updateCustomerProfile({name:'A',addresses:[]}),/session_verification_pending/);releaseCheck({id:'A',role:'customer',active:true});assert.deepEqual(await pending,{name:'selected.png'});assert.equal(h.render().state,'ready');await h.render().updateCustomerProfile({name:'A',addresses:[]});assert.equal(h.writes(),1);
});
test('Native picker cancellation/error still revalidates; Auth outage never releases a selected file to protected UI [mock SDK/hooks]',async()=>{
 const h=harness();h.render();h.commit();await tick();h.setRead(async()=>{throw {status:503,code:'session_verification_unavailable'}});await assert.rejects(h.render().nativeInteraction(async()=>({name:'private.png'})),/native_reverification_failed/);assert.equal(h.render().state,'anonymous');assert.equal(h.render().account,null);assert.equal(h.writes(),0);
});


test('Phone OTP locks other mutations and requires fresh Gateway authorization before profile refresh [actual Provider/controller, mock SDK]',async()=>{
 const h=harness();h.render();h.commit();await tick();const ready=h.render();let release;
 h.setPhoneApi(async action=>action==='begin'?new Promise(resolve=>release=resolve):{ownerId:'A',phone:'+905552222222',authPhoneVerified:true,profileSaved:true});
 const begin=ready.beginPhoneContact('+905552222222','synthetic-password');await tick();
 await assert.rejects(ready.updateCustomerProfile({name:'blocked'}),/session_verification_pending/);assert.equal(h.writes(),0);
 h.foreground();release({ownerId:'A',phone:'+905552222222',intent:'a'.repeat(80),expiresAt:'2099-01-01T00:00:00Z',alreadyVerifiedInAuth:false});
 assert.equal((await begin).phase,'otp_required');assert.equal(h.render().pendingPhoneContact().phone,'+905552222222');assert.equal(h.render().contactRevision,0);
 assert.equal((await h.render().verifyPhoneContact('123456')).profileSaved,true);assert.equal(h.render().contactRevision,1);assert.equal(h.render().pendingPhoneContact(),null);
});
test('Phone OTP owner switch never saves a foreign profile and logout invalidates pending intent [actual Provider/controller, mock]',async()=>{
 const h=harness();h.render();h.commit();await tick();await h.render().beginPhoneContact('+905552222222','synthetic-password');
 h.setPhoneUser({id:'B',email_confirmed_at:'2026-01-01',phone:'+905552222222',phone_confirmed_at:'2026-01-01'});
 await assert.rejects(h.render().verifyPhoneContact('123456'),/phone_contact_owner_unverified/);assert.equal(h.render().contactRevision,0);
 await h.render().logout();assert.equal(h.render().pendingPhoneContact(),null);assert.equal(h.render().account,null);
});


test('Logout locks other API actions until exact device revocation is acknowledged, then clears local association [actual Provider/controller, mock]',async()=>{
 const h=harness();h.render();h.commit();await tick();const ready=h.render(),id='10000000-0000-4000-8000-000000000001';h.setPushStored({installationId:id,credential:'a'.repeat(64),owner:'A',expiresAt:'2099-01-01T00:00:00Z'});let finish;h.setPushApi(async(action,body)=>{assert.equal(action,'revoke');assert.equal(body.installationId,id);return new Promise(resolve=>finish=resolve)});
 const leaving=ready.logout();await tick();await assert.rejects(ready.updateCustomerProfile({name:'blocked'}),/session_verification_pending/);assert.equal(h.writes(),0);finish({ownerId:'A',installationId:id,revoked:true});await leaving;assert.equal(h.render().account,null);assert.equal(h.pushStored().owner,null);
});
test('Device revocation outage cannot prevent local logout or falsely erase an unresolved server association [actual Provider/controller, mock]',async()=>{
 const h=harness();h.render();h.commit();await tick();h.setPushStored({installationId:'10000000-0000-4000-8000-000000000001',credential:'a'.repeat(64),owner:'A',expiresAt:'2099-01-01T00:00:00Z'});h.setPushApi(async()=>{throw Error('synthetic outage')});await h.render().logout();assert.equal(h.render().account,null);assert.equal(h.clears(),1);assert.equal(h.pushStored().owner,'A');assert.match(h.render().error,/iptali doğrulanamadı/);
});


test('Foreground/token refresh hide protected data and stay loading until authoritative Gateway revalidation, without a premature login redirect [mock actual Provider]',async()=>{
 for(const event of ['foreground','TOKEN_REFRESHED','USER_UPDATED']){const h=harness();h.render();h.commit();await tick();const old=h.render();let release;h.setRead(async name=>{assert.equal(name,'account');return new Promise(resolve=>release=resolve)});
  if(event==='foreground')h.foreground();else h.event(event);assert.equal(h.render().state,'loading');assert.equal(h.render().account,null);await assert.rejects(old.read('requests'),/unauthenticated/);await tick();release({id:'A',role:'customer',active:true});await tick();assert.equal(h.render().state,'ready');assert.equal(h.render().account.id,'A');
 }
});
test('Revalidation outage ends loading fail-closed; explicit sign-out remains anonymous [mock actual Provider]',async()=>{
 const h=harness();h.render();h.commit();await tick();h.setRead(async()=>{throw Object.assign(Error('synthetic outage'),{status:503,code:'session_verification_unavailable'})});h.foreground();assert.equal(h.render().state,'loading');assert.equal(h.render().account,null);await tick();assert.equal(h.render().state,'anonymous');assert.equal(h.clears(),0);h.event('SIGNED_OUT');assert.equal(h.render().state,'anonymous');
});


test('An old account question-response callback cannot submit under a newly authorized account [actual Provider, mock API]',async()=>{
 const h=harness();h.render();h.commit();await tick();const previous=h.render(),id='10000000-0000-4000-8000-000000000001',body={key:'20000000-0000-4000-8000-000000000002',text:'Existing T111 response'};await previous.respondCaseQuestion(id,body);assert.equal(h.writes(),1);
 h.setSession({user:{id:'B'},access_token:'synthetic-B'});h.setRead(async()=>({id:'B',role:'customer',active:true}));h.event('SIGNED_IN');await tick();assert.equal(h.render().account.id,'B');await assert.rejects(previous.respondCaseQuestion(id,body),/unauthenticated/);assert.equal(h.writes(),1);await h.render().respondCaseQuestion(id,body);assert.equal(h.writes(),2);
});


test('Payment history callbacks remain pinned to their authorized account, including late responses [actual Provider, mock API]',async()=>{
 const h=harness();h.render();h.commit();await tick();const old=h.render();let release;h.setRead(async()=>new Promise(resolve=>release=resolve));const pending=old.paymentHistory(null),denied=assert.rejects(pending,/stale_account/);h.setSession({user:{id:'B'},access_token:'synthetic-B'});h.setRead(async name=>name==='account'?{id:'B',role:'customer',active:true}:{ownerId:'B',items:[]});h.event('SIGNED_IN');release({ownerId:'A',items:[]});await denied;await tick();assert.equal(h.render().account.id,'B');await assert.rejects(old.paymentHistory(null),/unauthenticated/);assert.equal((await h.render().paymentHistory(null)).ownerId,'B');
});


test('Existing painting catalog stays customer-only and drops late responses after account switch [actual Provider, mock]',async()=>{
 const tech=harness('technician');tech.render();tech.commit();await tick();await assert.rejects(tech.render().paintingColors(''),/unauthenticated/);
 const h=harness();h.render();h.commit();await tick();const previous=h.render();let release;h.setRead(async()=>new Promise(resolve=>release=resolve));const pending=previous.paintingColors(''),denied=assert.rejects(pending,/stale_account/);h.setSession({user:{id:'B'},access_token:'synthetic-B'});h.setRead(async()=>({id:'B',role:'customer',active:true}));h.event('SIGNED_IN');release({ownerId:'A',colors:[]});await denied;await tick();await assert.rejects(previous.paintingColors(''),/unauthenticated/);
});


test('Correction history is technician-only and late/stale previous-owner callbacks never expose new account records [actual Provider, mock]',async()=>{
 const customer=harness();customer.render();customer.commit();await tick();await assert.rejects(customer.render().correctionHistory(null),/unauthenticated/);
 const h=harness('technician');h.render();h.commit();await tick();const old=h.render();let release;h.setRead(async()=>new Promise(resolve=>release=resolve));const pending=old.correctionHistory(null),denied=assert.rejects(pending,/stale_account/);h.setSession({user:{id:'B'},access_token:'synthetic-B'});h.setRead(async()=>({id:'B',role:'technician',active:true}));h.event('SIGNED_IN');release({ownerId:'A',items:[]});await denied;await tick();await assert.rejects(old.correctionHistory(null),/unauthenticated/);
});


test('Exact support receipt callbacks are owner-pinned in both roles and cannot expose late A data under B [actual Provider, mock API]',async()=>{
 for(const role of ['customer','technician']){const h=harness(role);h.render();h.commit();await tick();const old=h.render();let finish;h.setRead(async()=>new Promise(resolve=>finish=resolve));const pending=old.supportStatus('10000000-0000-4000-8000-000000000001'),denied=assert.rejects(pending,/stale_account/);h.setSession({user:{id:'B'},access_token:'synthetic-B'});h.setRead(async()=>({id:'B',role,active:true}));h.event('SIGNED_IN');finish({ownerId:'A',found:true});await denied;await tick();await assert.rejects(old.supportStatus('10000000-0000-4000-8000-000000000001'),/unauthenticated/);}
});
