import test from 'node:test';import assert from 'node:assert/strict';
import {appointmentISO} from '../apps/technician/src/appointment-input.ts';import {createApi} from '../packages/api-client/src/index.ts';import {parseOwnJob,parseOwnOffer} from '../packages/contracts/src/index.ts';
const id='10000000-0000-4000-8000-000000000001';
test('Appointment input rejects rollover dates and serializes Turkey calendar time without a device timezone [unit]',()=>{
 assert.equal(appointmentISO('29.02.2028','09:15'),'2028-02-29T09:15:00+03:00');for(const [d,t]of [['29.02.2027','09:00'],['31.04.2027','09:00'],['01.12.2026','24:00'],['01.12.2026','09:60'],['2026-12-01','09:00']])assert.throws(()=>appointmentISO(d,t),/invalid_appointment/);
});
test('Only explicit lifecycle routes are sent and financial/invalid-id commands never reach transport [mock]',async()=>{
 const calls=[],api=createApi('http://localhost:9999',async()=>'synthetic',async(url,options)=>{calls.push({url:String(url),...options});return Response.json({data:{}})});
 await api.technicianCommand('accept',id);await api.technicianCommand('appointment',id,{startsAt:'2026-11-15T10:00:00+03:00'});assert.match(calls[0].url,/\/offers\/[^/]+\/accept$/);assert.match(calls[1].url,/\/jobs\/[^/]+\/appointment$/);assert.equal(calls[0].method,'POST');assert.equal(calls[0].body,'{}');assert.equal(calls[1].redirect,'error');
 await assert.rejects(api.technicianCommand('refund',id),/invalid_command/);await assert.rejects(api.technicianCommand('start','../finance'),/invalid_command/);assert.equal(calls.length,2);
});
test('Job DTO preserves own report separately from final state and never retains customer decision or finances [unit]',()=>{
 const job=parseOwnJob({id,status:'in_progress',category:'Hizmet',addressLine:null,appointments:[],canSchedule:false,completionReport:{reportedAt:'2026-11-14T10:00:00Z',deadline:'2026-11-14T11:00:00Z',response:'yes'},finance:{payout:999}},id);assert.equal(job.status,'in_progress');assert.equal(job.completionReport.response,undefined);assert.equal(job.finance,undefined);
 assert.throws(()=>parseOwnJob({...job,canSchedule:'true'},id),/invalid_job/);assert.throws(()=>parseOwnOffer({id,status:'accepted',category:null,totalAmount:null,currency:null},id),/invalid_offer/);
});
