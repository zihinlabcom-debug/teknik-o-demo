import test from 'node:test';import assert from 'node:assert/strict';
import {parseOwnRequest,parseOwnProfile} from '../packages/contracts/src/index.ts';
import {parseRequests,requestState,canCancel} from '../apps/customer/src/model.ts';
import {createApi} from '../packages/api-client/src/index.ts';
const id='10000000-0000-4000-8000-000000000001';
test('Assigned photo accepts only target-project signed technician avatars attached to a job [unit]',()=>{const base={id,category:'Hizmet',createdAt:'2026-11-14T10:00:00Z',operation:{code:'assigned',label:'Atandı'},addressLine:null,technicianName:'Usta',job:{id,status:'assigned'},appointments:[]},url='https://ysbaycbflopdmzwfhhnc.supabase.co/storage/v1/object/sign/profile-avatars/technician/'+id+'/avatar?token=synthetic';assert.equal(parseOwnRequest(base,id).technicianAvatarUrl,null);assert.equal(parseOwnRequest({...base,technicianAvatarUrl:url},id).technicianAvatarUrl,url);for(const invalid of [{...base,job:null,technicianAvatarUrl:url},{...base,technicianAvatarUrl:url.replace('ysbaycbflopdmzwfhhnc','another-project')},{...base,technicianAvatarUrl:url.replace('/technician/','/customer/')},{...base,technicianAvatarUrl:url.replace('/avatar?','/document?')},{...base,technicianAvatarUrl:17}])assert.throws(()=>parseOwnRequest(invalid,id),/invalid_assigned_avatar/)});
test('Request lifecycle comes from the canonical operation code, never raw status or cancellation hints [unit]',()=>{
 for(const code of ['__proto__','constructor','unknown',null])assert.equal(requestState(code),'unknown');
 const raw={id,status:'completed',label:'Done',cancellation:{allowed:true,verified:true}};
 assert.equal(parseRequests([raw])[0].state,'unknown');assert.equal(canCancel(parseRequests([{...raw,operation:{code:'assigned'}}])[0]),false);
 assert.equal(parseRequests([{...raw,operation:{code:'distributing'}}])[0].state,'searching');
});
test('Owned request contract rejects mismatched identity and discards private/financial extras [unit]',()=>{
 const data={id,category:'Hizmet',createdAt:'2026-11-14T10:00:00Z',operation:{code:'assigned',label:'Atandı'},addressLine:'Adres',technicianName:'Usta',job:null,appointments:[],payment:{secret:'discard'}};
 const parsed=parseOwnRequest(data,id);assert.equal(parsed.payment,undefined);assert.equal(parsed.id,id);assert.throws(()=>parseOwnRequest(data,'other'),/invalid_request/);assert.throws(()=>parseOwnRequest({...data,appointments:[{id:'a',status:'scheduled',startsAt:'bad',endsAt:null}]},id),/invalid_appointment/);
});
test('Request detail uses the exact guarded read endpoint and never sends a mutation [mock transport]',async()=>{
 let path,options;const api=createApi('http://localhost:9999',async()=>'synthetic',async(url,opts)=>{path=url.pathname;options=opts;return Response.json({data:{id}})});
 assert.deepEqual(await api.readRequest(id),{id});assert.equal(path,'/api/mobile/v1/requests/'+id);assert.equal(options.method,'GET');assert.equal(options.redirect,'error');await assert.rejects(api.readRequest('../other'),/invalid_request_id/);
});
test('Professional profile only retains assigned categories, own document metadata and service areas [unit]',()=>{
 const professional={isActive:true,profile:{approval_status:'approved',is_available:false},categories:[{id:'painting',name:'Boya',status:'approved',requiresDocument:true,hasSubmittedDocument:false,hasVerifiedDocument:true}],documents:[{id,category_id:'painting',status:'verified',original_file_name:'mesleki.pdf',storage_path:'private'}],areas:['İstanbul / Kadıköy']};
 const parsed=parseOwnProfile({id,name:'Usta',phone:'',avatarUrl:null,professional});assert.equal(parsed.professional.categories[0].hasVerifiedDocument,true);assert.equal(parsed.professional.documents[0].storage_path,undefined);assert.equal(parsed.professional.areas[0],'İstanbul / Kadıköy');
 assert.throws(()=>parseOwnProfile({id,name:'Usta',phone:'',avatarUrl:null,professional:{...professional,isActive:false}}),/invalid_professional/);
});

test('Own request location is display-only, bounded and backwards compatible [actual contract]',()=>{const raw={id,category:'Hizmet',createdAt:'2026-11-14T10:00:00Z',operation:{code:'assigned',label:'Atandı'},addressLine:'Adres',technicianName:null,job:null,appointments:[]};assert.equal(parseOwnRequest(raw,id).location,null);assert.deepEqual(parseOwnRequest({...raw,location:{city:'İstanbul',district:'Kadıköy'}},id).location,{city:'İstanbul',district:'Kadıköy'});for(const location of [{city:34,district:null},{city:'x'.repeat(201),district:null},{district:'A'}])assert.throws(()=>parseOwnRequest({...raw,location},id),/invalid_service_location/)});
