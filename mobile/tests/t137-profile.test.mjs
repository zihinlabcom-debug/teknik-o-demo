import test from 'node:test';import assert from 'node:assert/strict';
import {profileWrite,defaultFirst} from '../apps/customer/src/profile-policy.ts';
import {parseOwnAddresses,parseLocations} from '../packages/contracts/src/index.ts';
import {createApi} from '../packages/api-client/src/index.ts';
const rows=[{id:'a',slot:1,label:'Ev',cityId:34,districtId:1,city:'İl',district:'İlçe',addressLine:'Mahalle sokak bina 1',isDefault:true},{id:'b',slot:2,label:'İş',cityId:34,districtId:2,city:'İl',district:'İlçe2',addressLine:'Mahalle sokak bina 2',isDefault:false}];
test('Name edits preserve every loaded address; default reorder and deletion preserve other addresses [unit]',()=>{
 const desired=profileWrite('Yeni Ad',rows);assert.equal(desired.addresses.length,2);assert.equal(desired.addresses[0].id,undefined);assert.equal(desired.addresses[0].addressLine,rows[0].addressLine);
 assert.deepEqual(defaultFirst(rows,1).map(x=>x.id),['b','a']);assert.deepEqual(rows.map(x=>x.id),['a','b']);assert.throws(()=>defaultFirst(rows,2),/invalid_address/);
 assert.equal(profileWrite('Yeni Ad',rows.filter(x=>x.id!=='a')).addresses[0].label,'İş');
});
test('Locations only accept real referentially valid catalog IDs; malformed addresses fail closed [unit]',()=>{
 const locations=parseLocations({cities:[{id:34,name:'İl'}],districts:[{id:1,cityId:34,name:'İlçe'}]});assert.equal(locations.districts[0].cityId,34);
 assert.throws(()=>parseLocations({cities:[{id:34,name:'İl'}],districts:[{id:1,cityId:35,name:'İlçe'}]}),/invalid_district/);
 assert.throws(()=>parseLocations({cities:[{id:34,name:'İl'},{id:34,name:'İl'}],districts:[]}),/duplicate_location/);
 assert.equal(parseOwnAddresses(rows).length,2);assert.throws(()=>parseOwnAddresses([{...rows[0],cityId:'34'}]),/invalid_address/);
});
test('Profile transport sends only canonical input fields and never automatically retries uncertain writes [mock]',async()=>{
 let calls=0,request;const api=createApi('http://localhost:9999',async()=>'synthetic',async(_url,options)=>{calls++;request=options;return Response.json({error:{code:'profile_write_unconfirmed'}},{status:503})});
 await assert.rejects(api.updateCustomerProfile({...profileWrite('Ad',rows),actor:'B',email:'fake@example.invalid'}),e=>e.status===503);assert.equal(calls,1);assert.equal(request.method,'PUT');assert.equal(request.redirect,'error');assert.deepEqual(Object.keys(JSON.parse(request.body)),['name','addresses']);assert.equal(JSON.parse(request.body).addresses[0].id,undefined);
});

test('A principal change during token refresh prevents a profile write from reaching transport [mock]',async()=>{
 let release,valid=true,calls=0;const api=createApi('http://localhost:9999',()=>new Promise(resolve=>release=resolve),async()=>{calls++;return Response.json({data:{}})});
 const pending=api.updateCustomerProfile(profileWrite('Account A',rows),undefined,()=>valid);valid=false;release('synthetic-B');await assert.rejects(pending,/stale_account/);assert.equal(calls,0);
});
