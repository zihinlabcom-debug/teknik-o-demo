import test from 'node:test';import assert from 'node:assert/strict';import {parseOwnCalendar,parseOwnCases} from '../packages/contracts/src/index.ts';
const id='10000000-0000-4000-8000-000000000001';
test('Calendar retains job navigation IDs, rejects duplicate/foreign shapes and does not claim full history [unit]',()=>{
 const row={id,jobId:id,status:'scheduled',startsAt:'2026-11-15T10:00:00Z',endsAt:null,customer:'discard'},base={scope:'recent_active_jobs',truncated:true,appointments:[row]};
 const result=parseOwnCalendar(base);assert.equal(result.truncated,true);assert.equal(result.appointments[0].customer,undefined);assert.throws(()=>parseOwnCalendar({...base,scope:'all'}),/invalid_calendar/);assert.throws(()=>parseOwnCalendar({...base,appointments:[row,row]}),/invalid_calendar/);
});
test('Case list is bound to the verified owner and kind, strips staff decisions and rejects malformed records [unit]',()=>{
 const row={id,requestId:id,status:'under_review',description:'Own description',createdAt:'2026-11-14T10:00:00Z',kind:'complaint',internal_decision:'discard'},base={ownerId:'A',truncated:false,complaints:[row],warranties:[]};
 assert.equal(parseOwnCases(base,'A').complaints[0].internal_decision,undefined);assert.throws(()=>parseOwnCases(base,'B'),/invalid_cases/);assert.throws(()=>parseOwnCases({...base,complaints:[{...row,kind:'warranty'}]},'A'),/invalid_case/);assert.throws(()=>parseOwnCases({...base,complaints:[row,row]},'A'),/invalid_case/);
});

import {ownDocumentUrl} from '../packages/contracts/src/index.ts';
test('Private document links require the exact UI-test bucket and owner path; redirects and foreign URLs fail closed [unit]',()=>{
 const base='https://ysbaycbflopdmzwfhhnc.supabase.co/storage/v1/object/sign/technician-documents/technician/'+id+'/'+id+'.pdf?token=synthetic';
 assert.equal(ownDocumentUrl({url:base},id),base);
 for(const url of [base.replace('ysbaycbflopdmzwfhhnc.supabase.co','example.invalid'),base.replace('/technician/'+id,'/technician/20000000-0000-4000-8000-000000000002'),base.replace(id+'.pdf','%2fother.pdf'),base.replace('?token=synthetic',''),base+'#fragment'])assert.throws(()=>ownDocumentUrl({url},id),/invalid_document_url/);
});
