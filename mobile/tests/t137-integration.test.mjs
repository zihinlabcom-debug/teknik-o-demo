import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import ts from 'typescript';
import {MobileError} from '../../src/lib/mobile-principal.ts';
import {createApi} from '../packages/api-client/src/index.ts';
import {parseOwnProfile,parseOwnAddresses} from '../packages/contracts/src/index.ts';
import {parseAvailability} from '../apps/technician/src/read-integration.ts';
const unitModule={exports:{}};
new Function('require','module','exports',ts.transpileModule(readFileSync(new URL('../../src/lib/mobile-availability.ts',import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText)(name=>{assert.equal(name,'./mobile-principal');return {MobileError}},unitModule,unitModule.exports);
const {availabilityCommand}=unitModule.exports;

const request = (body, headers={'content-type':'application/json'})=>new Request('https://preview/api/mobile/v1/availability',{method:'PUT',headers,body:JSON.stringify(body)});
test('Availability rejects arbitrary actor fields, arrays and nonboolean states before write [unit]',async()=>{
 for(const body of [{available:'false'},{available:true,actor:'other'},[],null,{}, {available:1}]){
  let writes=0;await assert.rejects(availabilityCommand(request(body),async()=>{writes++;return {changed:true}},async()=>({available:true,approved:true})),e=>e.status===400);assert.equal(writes,0);
 }
});
test('Availability rejects oversized, malformed and non-JSON bodies [unit]',async()=>{
 const write=async()=>{throw Error('must not write')},read=async()=>({available:true,approved:true});
 await assert.rejects(availabilityCommand(request({available:true},{'content-type':'text/plain'}),write,read),e=>e.status===415);
 await assert.rejects(availabilityCommand(request({available:true,padding:'x'.repeat(257)}),write,read),e=>e.status===413);
 await assert.rejects(availabilityCommand(new Request('https://preview',{method:'PUT',headers:{'content-type':'application/json'},body:'{'}),write,read),e=>e.status===400);
});
test('Desired-state availability replay reads authoritative state instead of reversing it [mock persistence]',async()=>{
 let state=false,changes=0;
 const write=async desired=>{const changed=state!==desired;if(changed)changes++;state=desired;return {changed}};
 const read=async()=>({available:state,approved:true});
 assert.deepEqual(await availabilityCommand(request({available:true}),write,read),{available:true,approved:true});
 assert.deepEqual(await availabilityCommand(request({available:true}),write,read),{available:true,approved:true});assert.equal(changes,1);
 await assert.rejects(availabilityCommand(request({available:false}),async()=>({changed:false}),read),e=>e.status===409);
});
test('Aborted availability commands never write; failed readback is never success [unit]',async()=>{
 const c=new AbortController();c.abort();let writes=0;
 await assert.rejects(availabilityCommand(new Request('https://preview',{method:'PUT',signal:c.signal}),async()=>{writes++;return {changed:true}},async()=>({available:true,approved:true})),e=>e.status===503);assert.equal(writes,0);
 await assert.rejects(availabilityCommand(request({available:true}),async()=>({changed:true}),async()=>{throw Error('readback_failed')}),/readback_failed/);
});
test('Only explicit availability PUT is sent; no redirects, cookie auth or automatic retries [mock transport]',async()=>{
 let calls=[];const api=createApi('http://127.0.0.1:9999',async()=>'synthetic',async(url,options)=>{calls.push({url:String(url),...options});return Response.json({data:{available:false,approved:true}})});
 assert.deepEqual(await api.setAvailability(false),{available:false,approved:true});assert.equal(calls.length,1);assert.equal(calls[0].method,'PUT');assert.equal(calls[0].body,'{"available":false}');assert.equal(calls[0].redirect,'error');assert.equal(calls[0].headers.Authorization,'Bearer synthetic');assert.match(calls[0].url,/\/availability$/);
 await assert.rejects(api.setAvailability('false'),/invalid_availability/);await assert.rejects(api.read('../finance'),/read_only/);assert.equal(calls.length,1);
});
test('Cancellation during credential retrieval prevents transport; ignored transport abort cannot publish [mock]',async()=>{
 let release,called=0;const c=new AbortController(),api=createApi('http://localhost:9999',()=>new Promise(r=>release=r),async()=>{called++;return Response.json({data:[]})});
 const p=api.read('profile',c.signal);c.abort();release('synthetic');await assert.rejects(p,/request_cancelled/);assert.equal(called,0);
 const d=new AbortController(),other=createApi('http://localhost:9999',async()=>'synthetic',async()=>{d.abort();return Response.json({data:[]})});await assert.rejects(other.read('addresses',d.signal),/request_cancelled/);
});
test('Profile DTO drops extra data and rejects external/private avatar origins [unit]',()=>{
 const base={id:'synthetic',name:'Test',phone:'',avatarUrl:null,secret:'must discard'};assert.equal(parseOwnProfile(base).secret,undefined);
 for(const avatarUrl of ['http://ysbaycbflopdmzwfhhnc.supabase.co/file','https://evil.invalid/avatar','https://ysbaycbflopdmzwfhhnc.supabase.co/storage/v1/object/public/profile-avatars/a'])assert.throws(()=>parseOwnProfile({...base,avatarUrl}),/invalid_avatar/);
 assert.throws(()=>parseOwnAddresses([{id:'a',label:'Ev',city:'İl',district:'İlçe',addressLine:'test',isDefault:'false'}]),/invalid_address/);
 assert.throws(()=>parseAvailability({available:'false',approved:true}),/invalid_availability/);
});
