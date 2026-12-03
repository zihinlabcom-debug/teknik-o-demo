import test from 'node:test';import assert from 'node:assert/strict';import {createApi} from '../packages/api-client/src/index.ts';import {parseAssessment} from '../packages/contracts/src/index.ts';
const input={message:'Kombi sorunu',history:[],conversationToken:null,turnId:'mobile-unit-0001'};
test('Assessment sends only the signed-conversation protocol; errors never become a fabricated reply [mock transport]',async()=>{
 let calls=0;const api=createApi('http://localhost:9999',async()=>'synthetic',async(url,options)=>{calls++;assert.equal(url.pathname,'/api/mobile/v1/assessment');assert.equal(options.method,'POST');assert.equal(options.redirect,'error');assert.equal(JSON.parse(options.body).actor,undefined);return Response.json({error:{code:'mobile_assessment_disabled'}},{status:503})});
 await assert.rejects(api.assessBoiler({...input,actor:'B'}),e=>e.status===503);assert.equal(calls,1);
});
test('Assessment response permits server display price only, rejects malformed tokens and drops internal technical data [unit]',()=>{
 const value={category:'boiler',conversationToken:'service.signed.synthetic',message:'Soru',options:['Yanıt'],readyForPrice:false,assessmentComplete:false,price:null,internalKey:'discard'};
 assert.equal(parseAssessment(value).price,null);assert.equal(parseAssessment(value).internalKey,undefined);assert.throws(()=>parseAssessment({...value,conversationToken:'unverified'}),/invalid_assessment/);assert.throws(()=>parseAssessment({...value,price:{title:'Tutar',amount:100,lines:[]}}),/invalid_assessment_price/);
});
test('Assessment waits do not send after principal invalidation [mock transport]',async()=>{let done,calls=0,active=true;const api=createApi('http://localhost:9999',()=>new Promise(resolve=>done=resolve),async()=>{calls++;throw Error('must not send')});const pending=api.assessBoiler(input,undefined,()=>active);active=false;done('synthetic-B');await assert.rejects(pending,/stale_account/);assert.equal(calls,0)});
