// T154 G1 / A02 — failed PRE_AUTH: a verified decline allows a new attempt (same or other card); an undetermined
// answer is verified automatically (one read-only retrieve) and never followed by a second money movement.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {registerHooks} from 'node:module';

registerHooks({
  resolve(specifier,context,nextResolve){
    if(specifier==='server-only')return {url:'data:text/javascript,export%20{}',shortCircuit:true};
    return nextResolve(specifier,context);
  },
});

const {stage12IyzicoOperationKeys}=await import('../apps/customer/src/lib/finance/iyzico/iyzico-stage12-contract.ts');
const {canonicalTryAmount}=await import('../apps/customer/src/lib/finance/iyzico/iyzico-money.ts');
const {InMemoryIyzicoOperationStore}=await import('../apps/customer/src/lib/finance/iyzico/iyzico-operation-store.ts');
const {IyzicoStage12Server,initialAuthorizeDiscriminator}=await import('../apps/customer/src/lib/finance/iyzico/iyzico-stage12-server.ts');

const amount=canonicalTryAmount('1322.50');
const baseScope={intentId:'15400000-0000-4000-8000-0000000a0201',serviceRequestId:'15400000-0000-4000-8000-0000000a0202',
  customerId:'15400000-0000-4000-8000-0000000a0203',quoteId:'15400000-0000-4000-8000-0000000a0204',
  amount,currency:'TRY',basketId:'15400000-0000-4000-8000-0000000a0202',purpose:'initial'};
const address={contactName:'Sandbox User',city:'Istanbul',country:'Turkey',address:'Sandbox'};
const buyer={id:'sandbox-buyer',name:'Sandbox',surname:'User',gsmNumber:'+905000000000',email:'sandbox@example.invalid',
  identityNumber:'11111111111',lastLoginDate:'2026-10-14 12:00:00',registrationDate:'2026-10-14 12:00:00',
  registrationAddress:'Sandbox',ip:'127.0.0.1',city:'Istanbul',country:'Turkey'};
const payload=cardNumber=>({paymentCard:{cardHolderName:'Sandbox User',cardNumber,expireMonth:'12',expireYear:'2030',cvc:'123',registerCard:'0'},
  buyer,shippingAddress:address,billingAddress:address,
  basketItems:[{id:'service-item',price:amount,name:'Test service',category1:'Service',itemType:'VIRTUAL'}]});
const CARD_A='4111111111111129',CARD_B='5528790000000008';

const money=input=>({amount:input.amount,currency:input.currency});
const signed=(input,outcome,extra={})=>({provider:'iyzico',operation:input.operation??'authorize',operationId:input.operationId,
  conversationId:input.conversationId,outcome,money:money(input),signatureVerified:true,retryable:false,...extra});
const unknownFor=(input,code)=>({provider:'iyzico',operation:'authorize',operationId:input.operationId,conversationId:input.conversationId,
  outcome:'unknown',money:money(input),signatureVerified:false,retryable:false,errorCode:code});

/** status: mutable intent status, moved by apply exactly like legacy_apply_iyzico for authorize. */
function fixture({authorize,retrieve}){
  const calls=[],provider=[];let status='pending_authorization';
  const store=new InMemoryIyzicoOperationStore();
  const adapter={
    async authorize(input){provider.push(['authorize',input.operationId,input.paymentCard.cardNumber.slice(-4)]);return authorize(input,provider.length);},
    async retrieve(input){provider.push(['retrieve',input.operationId]);return retrieve(input);},
    async capture(){throw new Error('no capture');},async cancel(){throw new Error('no cancel');},
    async refund(){throw new Error('no refund');},async directCharge(){throw new Error('no direct charge');},
  };
  const repository={
    async assertEnabled(){},
    async scope(){calls.push('scope');return {...baseScope,intentStatus:status};},
    store(){return store;},
    async apply(_intent,operationId){
      calls.push('apply');const record=await store.get(operationId);
      if(record?.state==='succeeded')status='authorized';
      else if(record?.state==='declined'&&(status==='pending_authorization'||status==='authorization_failed'))status='authorization_failed';
    },
    async release(){calls.push('release');return {distributionStarted:true};},
    async issue(_scope,code){calls.push(`issue:${code}`);},
  };
  return {server:new IyzicoStage12Server(adapter,repository,{}),calls,provider,store,status:()=>status};
}
const keyOf=attempt=>stage12IyzicoOperationKeys({...baseScope,intentStatus:'x'},'authorize',initialAuthorizeDiscriminator(attempt));

test('A02 attempt 1 keeps the historical initial identifiers; later attempts are distinct and deterministic',()=>{
  assert.equal(initialAuthorizeDiscriminator(1),'initial');
  assert.equal(initialAuthorizeDiscriminator(2),'initial:retry:2');
  assert.notEqual(keyOf(1).operationId,keyOf(2).operationId);
  assert.notEqual(keyOf(1).conversationId,keyOf(2).conversationId);
  assert.deepEqual(keyOf(3),keyOf(3));
  assert.throws(()=>initialAuthorizeDiscriminator(0));
});

test('A02 verified decline → new attempt with another card succeeds; exactly one PRE_AUTH per attempt',async()=>{
  const f=fixture({authorize:(input,n)=>n===1?signed(input,'declined',{errorCode:'10051'})
    :signed(input,'succeeded',{paymentId:'p-2',paymentTransactionId:'t-2',providerPhase:'PRE_AUTH'}),
    retrieve:()=>{throw new Error('no retrieve expected');}});
  const first=await f.server.authorize(baseScope.intentId,baseScope.customerId,payload(CARD_A));
  assert.equal(first.result.outcome,'declined');assert.equal(first.distributionStarted,false);
  assert.equal(f.status(),'authorization_failed');
  const second=await f.server.authorize(baseScope.intentId,baseScope.customerId,payload(CARD_B));
  assert.equal(second.result.outcome,'succeeded');assert.equal(second.distributionStarted,true);
  assert.deepEqual(f.provider.map(p=>[p[0],p[1]]),[['authorize',keyOf(1).operationId],['authorize',keyOf(2).operationId]]);
  assert.equal(f.status(),'authorized');
  // A third submit after success never sends another PRE_AUTH.
  await f.server.authorize(baseScope.intentId,baseScope.customerId,payload(CARD_B));
  assert.equal(f.provider.length,2);
});

test('A02 same card may be retried after a verified decline',async()=>{
  const f=fixture({authorize:(input,n)=>n===1?signed(input,'declined',{errorCode:'10051'})
    :signed(input,'succeeded',{paymentId:'p-2',paymentTransactionId:'t-2',providerPhase:'PRE_AUTH'}),retrieve:()=>{throw new Error('x');}});
  await f.server.authorize(baseScope.intentId,baseScope.customerId,payload(CARD_A));
  const again=await f.server.authorize(baseScope.intentId,baseScope.customerId,payload(CARD_A));
  assert.equal(again.result.outcome,'succeeded');assert.equal(f.provider.length,2);
});

test('A02 unsigned failure is not a decline: one automatic read-only retrieve resolves it; then a retry is allowed',async()=>{
  const f=fixture({authorize:(input,n)=>n===1?unknownFor(input,'10051')
    :signed(input,'succeeded',{paymentId:'p-2',paymentTransactionId:'t-2',providerPhase:'PRE_AUTH'}),
    retrieve:input=>signed({...input,operation:'retrieve'},'declined',{errorCode:'provider_payment_failed',paymentId:'p-1'})});
  const first=await f.server.authorize(baseScope.intentId,baseScope.customerId,payload(CARD_A));
  assert.deepEqual(f.provider.map(p=>p[0]),['authorize','retrieve'],'automatic status verification, no second PRE_AUTH');
  assert.equal(first.result.outcome,'declined');assert.equal(f.status(),'authorization_failed');
  const second=await f.server.authorize(baseScope.intentId,baseScope.customerId,payload(CARD_B));
  assert.equal(second.result.outcome,'succeeded');
  assert.deepEqual(f.provider.map(p=>p[0]),['authorize','retrieve','authorize']);
});

test('A02 still-undetermined result blocks every new money movement; resubmits only re-verify',async()=>{
  const f=fixture({authorize:input=>unknownFor(input,'network_timeout'),
    retrieve:input=>unknownFor({...input},'unresolved_payment_status')});
  const first=await f.server.authorize(baseScope.intentId,baseScope.customerId,payload(CARD_A));
  assert.equal(first.result.outcome,'unknown');assert.equal(first.reconciliationRequired,true);assert.equal(first.coreApplied,false);
  await f.server.authorize(baseScope.intentId,baseScope.customerId,payload(CARD_B));
  await f.server.authorize(baseScope.intentId,baseScope.customerId,payload(CARD_B));
  assert.equal(f.provider.filter(p=>p[0]==='authorize').length,1,'never a second PRE_AUTH while undetermined');
  assert.equal(f.provider.filter(p=>p[0]==='retrieve').length,3);
  assert.equal(f.status(),'pending_authorization');
});

test('A02 an undetermined result that retrieve proves succeeded is applied once, never charged twice',async()=>{
  const f=fixture({authorize:input=>unknownFor(input,'network_timeout'),
    retrieve:input=>signed({...input,operation:'retrieve'},'succeeded',{paymentId:'p-1',paymentTransactionId:'t-1',providerPhase:'PRE_AUTH'})});
  const first=await f.server.authorize(baseScope.intentId,baseScope.customerId,payload(CARD_A));
  assert.equal(first.result.outcome,'succeeded');assert.equal(first.distributionStarted,true);
  await f.server.authorize(baseScope.intentId,baseScope.customerId,payload(CARD_B));
  assert.equal(f.provider.filter(p=>p[0]==='authorize').length,1);
});

test('A02 customer UI keeps the form for a verified decline and explains it; review never resubmits',()=>{
  const ui=readFileSync(new URL('../apps/customer/src/components/stage12-iyzico-sandbox-payment.tsx',import.meta.url),'utf8');
  assert.match(ui,/Kartınız banka tarafından reddedildi; ödeme alınmadı\. Aynı kartla yeniden deneyebilir veya farklı bir kart kullanabilirsiniz\./);
  assert.doesNotMatch(ui,/phase!=='review'&&phase!=='declined'&&<div/,'declined phase shows the card form');
  assert.match(ui,/response\.ok&&body\.outcome==='declined'/,'reconciled decline reopens the form');
  const detail=readFileSync(new URL('../apps/customer/src/app/musteri/taleplerim/[id]/page.tsx',import.meta.url),'utf8');
  assert.match(detail,/Stage12IyzicoSandboxPayment/);
});
