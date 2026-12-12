// T154 A5 — marketplace payout worker, contract and fingerprint. Offline only: a fake store that mirrors the database
// decisions in the simplest form and a fake provider. No database, no network, no real iyzico Sandbox call.
// Synthetic identifiers and synthetic keys only. The real database rules are covered by
// supabase/tests/t154_a5_marketplace_payout_integration.sql on the local replica.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync,statSync} from 'node:fs';
import path from 'node:path';
import {PayoutService,payoutObservation} from '../apps/customer/src/lib/finance/marketplace/payout-service.ts';
import {
  PayoutError,keySha256,payoutOperationFingerprint,payoutBackoffSeconds,parsePayoutLease,parsePayoutCandidates,
  parsePayoutMutationClaim,parsePayoutStep,parsePayoutClaim,minorToTryAmount,
} from '../apps/customer/src/lib/finance/marketplace/payout-contract.ts';
import {SupabasePayoutStore,mapPayoutDbError} from '../apps/customer/src/lib/finance/marketplace/payout-repository.ts';
import {verifyMarketplaceItem,minorUnitsToTryAmount} from '../apps/customer/src/lib/finance/iyzico/iyzico-adapter.ts';
import {fingerprintIyzicoOperation,fingerprintIyzicoMarketplaceOperation} from '../apps/customer/src/lib/finance/iyzico/iyzico-operation-fingerprint.ts';

const read=p=>readFileSync(new URL(`../${p}`,import.meta.url),'utf8');
const ASG='15460000-0000-4000-8000-000000000001';
const LEASE='15460000-0000-4000-8000-000000000002';
const INTENT='15460000-0000-4000-8000-000000000003';
const ITEM='15460000-0000-4000-8000-000000000004';
const REQ='15460000-0000-4000-8000-000000000005';
const TOKEN='15460000-0000-4000-8000-000000000006';
const PTX='ptx-a5-unit-1';
// Synthetic keys: never real iyzico keys.
const TECH_KEY='synthetic-technician-key-A5';
const PLATFORM_KEY='synthetic-platform-key-A5';
const OTHER_KEY='synthetic-other-technician-key-A5';
const COMPLETED='2026-12-11T10:00:00.000Z';
const NOT_BEFORE='2026-12-12T10:00:00.000Z';
const AFTER_HOLD='2026-12-12T11:00:00.000Z';
const IN_HOLD='2026-12-12T09:00:00.000Z';

function lease(over={}){
  return Object.freeze({assignmentId:ASG,leaseToken:LEASE,state:'planned',purpose:'service',assignmentRevision:1,intentId:INTENT,
    itemId:ITEM,paymentId:'pay-a5-unit',paymentTransactionId:PTX,basketId:'basket-a5-unit',itemPriceMinor:10000n,paidMinor:10000n,
    technicianMinor:7000n,submerchantPriceMinor:7000n,targetSubmerchantKey:TECH_KEY,serviceCompletedAt:COMPLETED,
    approveNotBefore:NOT_BEFORE,databaseNow:AFTER_HOLD,unresolvedOperations:0,updateAttempts:0,approveAttempts:0,...over});
}
function signed(key,sub,payout,status,phase='POST_AUTH',extraItems=[]){
  return Object.freeze({provider:'iyzico',operation:'item_retrieve',operationId:'x',conversationId:'x',outcome:'verified',
    signatureVerified:true,retryable:false,providerPhase:phase,
    items:[{paymentTransactionId:PTX,transactionStatus:status,priceMinor:10000n,paidPriceMinor:10000n,subMerchantKey:key,
      subMerchantPriceMinor:sub,subMerchantPayoutMinor:payout},...extraItems]});
}
const unsigned=()=>Object.freeze({provider:'iyzico',operation:'item_retrieve',operationId:'x',conversationId:'x',outcome:'unknown',
  signatureVerified:false,retryable:true,errorCode:'invalid_response_signature'});
const mutation=(operation,outcome,errorCode)=>Object.freeze({provider:'iyzico',operation,operationId:'x',conversationId:'x',
  outcome,signatureVerified:false,retryable:false,...(errorCode?{errorCode}:{})});

const svc=(store,provider)=>new PayoutService(store,provider,verifyMarketplaceItem);

/** Minimal mirror of the database decisions (the real rules live in the A5 migration). */
function fakeStore(initial,options={}){
  const s={state:initial.state,updateAttempts:0,approveAttempts:0,released:[],finalized:[],calls:[],n:0,leaseUsed:false};
  const target=keySha256(initial.targetSubmerchantKey);
  const claim=kind=>({operationId:`t154${kind}-unit-${++s.n}`,businessOperationKey:`t154:${kind}:unit:${s.n}`,
    conversationId:`t154${kind}-conv-${s.n}`,claimToken:TOKEN,attempt:s.n});
  const store={
    s,
    async candidates(){s.calls.push('candidates');return options.candidates??[];},
    async claimRetrieve(){
      s.calls.push('claimRetrieve');
      if(options.leaseLost)throw new PayoutError('payout_lease_lost',409,'x');
      return claim('r');
    },
    async finalizeRetrieve(op,token,o,err){
      s.calls.push('finalizeRetrieve');s.finalized.push({op,kind:'retrieve',observation:o,err});
      if(!o)return {state:'unknown',code:err??undefined};
      if(options.registering)return {state:'evidence'};
      const match=o.keySha256===target&&o.submerchantPriceMinor===initial.submerchantPriceMinor&&o.payoutMinor===initial.technicianMinor;
      if(match&&o.transactionStatus===2&&s.state==='approving')s.state='approved';
      else if(match&&o.transactionStatus===1&&['planned','updating','updated','verified'].includes(s.state))s.state='verified';
      else if(match&&o.transactionStatus===1&&s.state==='approving'){
        if(s.approveAttempts>=2){s.state='blocked';return {state:'blocked',code:'marketplace_item_approve_unresolved'};}
      }else if(!match&&s.state==='updating'&&s.updateAttempts>=3){s.state='blocked';return {state:'blocked',code:'marketplace_item_update_exhausted'};}
      else if(!match&&!['planned','updating'].includes(s.state)){s.state='blocked';return {state:'blocked',code:'marketplace_payout_mismatch'};}
      return {state:s.state};
    },
    async registerItem(){s.calls.push('registerItem');return ITEM;},
    async planAssignment(){s.calls.push('planAssignment');return ASG;},
    async claimNext(){s.calls.push('claimNext');if(s.leaseUsed)return null;s.leaseUsed=true;return initial;},
    async claimMutation(a){
      s.calls.push(`claim:${a.operation}`);s.lastMutation=a;
      if(options.refuse?.[a.operation])return options.refuse[a.operation];
      if(a.operation==='item_update'){
        if(!['planned','updating'].includes(s.state))return {kind:'refused',code:'assignment_state'};
        s.state='updating';s.updateAttempts++;
      }else{
        if(!['verified','approving'].includes(s.state))return {kind:'refused',code:'assignment_state'};
        s.state='approving';s.approveAttempts++;
      }
      return {kind:'claimed',...claim(a.operation==='item_update'?'u':'a')};
    },
    async finalizeMutation(op,token,outcome,err){
      s.calls.push(`finalize:${outcome}`);s.finalized.push({op,kind:'mutation',outcome,err});
      if(outcome==='declined'){s.state='failed';return {state:'failed',code:'declined'};}
      return {state:outcome};
    },
    async release(assignmentId,leaseToken,delay,err){s.calls.push('release');s.released.push({delay,err});},
  };
  return store;
}
function fakeProvider({retrieve=[],update=[],approve=[]}={}){
  const p={calls:[],inputs:[]};
  const next=(queue,name)=>{const v=queue.shift();if(v===undefined)throw new Error(`unexpected ${name}`);return typeof v==='function'?v():v;};
  p.itemRetrieve=async input=>{p.calls.push('retrieve');p.inputs.push(['retrieve',input]);return next(retrieve,'retrieve');};
  p.itemUpdate=async input=>{p.calls.push('update');p.inputs.push(['update',input]);return next(update,'update');};
  p.itemApprove=async input=>{p.calls.push('approve');p.inputs.push(['approve',input]);return next(approve,'approve');};
  return p;
}

// ---- 1. State machine on the happy path ------------------------------------------------------------------------------
test('A5-1 tam akış: retrieve → item_update → imzalı retrieve → 24 saat sonrası item_approve → imzalı retrieve → approved',async()=>{
  const store=fakeStore(lease());
  const provider=fakeProvider({
    retrieve:[signed(PLATFORM_KEY,0n,0n,1),signed(TECH_KEY,7000n,7000n,1),signed(TECH_KEY,7000n,7000n,2)],
    update:[mutation('item_update','accepted_unverified')],approve:[mutation('item_approve','accepted_unverified')],
  });
  const r=await svc(store,provider).processNext();
  assert.deepEqual(provider.calls,['retrieve','update','retrieve','approve','retrieve']);
  assert.equal(r.state,'approved');assert.equal(store.s.state,'approved');
  assert.deepEqual(store.s.released,[],'final state: lease not released, DB clears it');
  const update=provider.inputs.find(x=>x[0]==='update')[1];
  assert.equal(update.subMerchantKey,TECH_KEY);assert.equal(update.subMerchantPrice,'70.00');assert.equal(update.paymentTransactionId,PTX);
  const approve=provider.inputs.find(x=>x[0]==='approve')[1];
  assert.equal(approve.now,AFTER_HOLD,'approve uses the database clock');
  assert.equal(approve.serviceCompletedAt,COMPLETED);
  assert.equal(approve.evidence.subMerchantPayoutMinor,7000n);assert.equal(approve.evidence.subMerchantKey,TECH_KEY);
  const retrieve=provider.inputs.find(x=>x[0]==='retrieve')[1];
  assert.equal(retrieve.authorizationAmount,'100.00');assert.equal(retrieve.capturedAmount,'100.00');assert.equal(retrieve.basketId,'basket-a5-unit');
  assert.deepEqual(store.s.finalized.filter(f=>f.kind==='mutation').map(f=>f.outcome),['accepted','accepted'],'unsigned answers are only accepted');
  assert.ok(!JSON.stringify(r).includes(TECH_KEY),'raw key never returned');
});

test('A5-2 24 saat dolmadan onay çağrısı yapılmaz; kuyruk kalan süre kadar ertelenir',async()=>{
  const store=fakeStore(lease({databaseNow:IN_HOLD}));
  const provider=fakeProvider({retrieve:[signed(PLATFORM_KEY,0n,0n,1),signed(TECH_KEY,7000n,7000n,1)],update:[mutation('item_update','accepted_unverified')]});
  const r=await svc(store,provider).processNext();
  assert.deepEqual(provider.calls,['retrieve','update','retrieve']);
  assert.equal(r.state,'verified');
  assert.deepEqual(store.s.released,[{delay:3600,err:null}],'released until approve_not_before (1 h left)');
});

test('A5-3 veritabanı saati 24 saat kuralıyla reddederse (payout_hold_24h) bloklanmaz, ertelenir',async()=>{
  const store=fakeStore(lease({state:'verified'}),{refuse:{item_approve:{kind:'refused',code:'payout_hold_24h'}}});
  const provider=fakeProvider({retrieve:[signed(TECH_KEY,7000n,7000n,1)]});
  const r=await svc(store,provider).processNext();
  assert.deepEqual(provider.calls,['retrieve']);
  assert.equal(r.state,'verified');assert.equal(r.code,'payout_hold_24h');
  assert.equal(store.s.released.length,1);assert.ok(store.s.released[0].delay>=60);
});

test('A5-4 süre dolunca kuyruk geri gelen verified kaydı önce taze imzalı retrieve ile doğrular',async()=>{
  const store=fakeStore(lease({state:'verified'}));
  const provider=fakeProvider({retrieve:[signed(TECH_KEY,7000n,7000n,1),signed(TECH_KEY,7000n,7000n,2)],approve:[mutation('item_approve','accepted_unverified')]});
  const r=await svc(store,provider).processNext();
  assert.deepEqual(provider.calls,['retrieve','approve','retrieve']);assert.equal(r.state,'approved');
});

// ---- 2. Uncertain results and reconciliation ---------------------------------------------------------------------------
test('A5-5 imzasız retrieve hiçbir değişikliğe yol açmaz; mutasyon yapılmadan geri bırakılır',async()=>{
  const store=fakeStore(lease());
  const provider=fakeProvider({retrieve:[unsigned()]});
  const r=await svc(store,provider).processNext();
  assert.deepEqual(provider.calls,['retrieve']);
  assert.equal(r.code,'item_retrieve_unverified');
  assert.equal(store.s.released.length,1);assert.equal(store.s.released[0].delay,payoutBackoffSeconds(1));
  assert.ok(!store.s.calls.some(c=>c.startsWith('claim:')),'no mutation claimed');
});

test('A5-6 belirsiz item_update körlemesine tekrarlanmaz: önce imzalı retrieve, sonra aynı hedefle sınırlı yeniden deneme',async()=>{
  const store=fakeStore(lease());
  const provider=fakeProvider({
    retrieve:[signed(PLATFORM_KEY,0n,0n,1),signed(PLATFORM_KEY,0n,0n,1),signed(TECH_KEY,7000n,7000n,1),signed(TECH_KEY,7000n,7000n,2)],
    update:[()=>{throw new Error('socket hang up');},mutation('item_update','accepted_unverified')],
    approve:[mutation('item_approve','accepted_unverified')],
  });
  const r=await svc(store,provider).processNext();
  assert.deepEqual(provider.calls,['retrieve','update','retrieve','update','retrieve','approve','retrieve']);
  assert.deepEqual(store.s.finalized.filter(f=>f.kind==='mutation').map(f=>f.outcome),['unknown','accepted','accepted']);
  const [first,second]=provider.inputs.filter(x=>x[0]==='update').map(x=>x[1]);
  assert.equal(first.subMerchantKey,second.subMerchantKey);assert.equal(first.subMerchantPrice,second.subMerchantPrice);
  assert.notEqual(first.operationId,second.operationId,'a new ledger row per attempt');
  assert.equal(r.state,'approved');
});

test('A5-7 güncelleme 3 denemede uygulanmazsa kayıt bloklanır (veritabanı kararı)',async()=>{
  const store=fakeStore(lease());
  const provider=fakeProvider({
    retrieve:[signed(PLATFORM_KEY,0n,0n,1),signed(PLATFORM_KEY,0n,0n,1),signed(PLATFORM_KEY,0n,0n,1),signed(PLATFORM_KEY,0n,0n,1)],
    update:[mutation('item_update','unknown','provider_http_error'),mutation('item_update','unknown','provider_http_error'),
      mutation('item_update','unknown','provider_http_error')],
  });
  const r=await svc(store,provider).processNext();
  assert.equal(provider.calls.filter(c=>c==='update').length,3);
  assert.equal(r.state,'blocked');assert.equal(r.code,'marketplace_item_update_exhausted');
  assert.deepEqual(store.s.released,[]);
});

test('A5-8 yalnızca iyzico kesin redleri (5223/5225) declined sayılır; yerel retler unknown kalır',async()=>{
  let store=fakeStore(lease());
  let provider=fakeProvider({retrieve:[signed(PLATFORM_KEY,0n,0n,1)],update:[mutation('item_update','declined','5225')]});
  let r=await svc(store,provider).processNext();
  assert.equal(r.state,'failed');assert.deepEqual(store.s.finalized.filter(f=>f.kind==='mutation').map(f=>f.outcome),['declined']);
  store=fakeStore(lease());
  provider=fakeProvider({retrieve:[signed(PLATFORM_KEY,0n,0n,1),unsigned()],update:[mutation('item_update','declined','marketplace_disabled')]});
  r=await svc(store,provider).processNext();
  assert.deepEqual(store.s.finalized.filter(f=>f.kind==='mutation').map(f=>f.outcome),['unknown']);
  assert.notEqual(r.state,'failed');
});

test('A5-9 onay uygulanmadıysa tek sınırlı yeniden deneme; yine uygulanmazsa bloklanır',async()=>{
  const store=fakeStore(lease({state:'verified'}));
  const provider=fakeProvider({
    retrieve:[signed(TECH_KEY,7000n,7000n,1),signed(TECH_KEY,7000n,7000n,1),signed(TECH_KEY,7000n,7000n,1)],
    approve:[mutation('item_approve','unknown','provider_http_error'),mutation('item_approve','unknown','provider_http_error')],
  });
  const r=await svc(store,provider).processNext();
  assert.deepEqual(provider.calls,['retrieve','approve','retrieve','approve','retrieve']);
  assert.equal(r.state,'blocked');assert.equal(r.code,'marketplace_item_approve_unresolved');
});

test('A5-10 kiralama kaybında hiçbir sağlayıcı çağrısı yapılmaz ve kayıt serbest bırakılmaya çalışılmaz',async()=>{
  const store=fakeStore(lease(),{leaseLost:true});
  const provider=fakeProvider();
  const r=await svc(store,provider).processNext();
  assert.deepEqual(provider.calls,[]);assert.equal(r.code,'payout_lease_lost');assert.deepEqual(store.s.released,[]);
});

test('A5-11 veritabanı onay kapısı bloklarsa (yanlış teknisyen vb.) onay çağrısı yapılmaz',async()=>{
  const store=fakeStore(lease({state:'verified'}),{refuse:{item_approve:{kind:'refused',code:'marketplace_approve_refused_wrong_technician',blocked:true}}});
  const provider=fakeProvider({retrieve:[signed(TECH_KEY,7000n,7000n,1)]});
  const r=await svc(store,provider).processNext();
  assert.deepEqual(provider.calls,['retrieve']);
  assert.equal(r.state,'blocked');assert.equal(r.code,'marketplace_approve_refused_wrong_technician');
  assert.deepEqual(store.s.released,[]);
});

test('A5-12 kalemde başka teknisyen anahtarı görülürse yerel kanıt üretilmez ve onay yapılmaz',async()=>{
  const store=fakeStore(lease({state:'verified'}));
  const provider=fakeProvider({retrieve:[signed(OTHER_KEY,7000n,7000n,1)]});
  const r=await svc(store,provider).processNext();
  assert.deepEqual(provider.calls,['retrieve']);
  assert.equal(r.state,'blocked');assert.equal(r.code,'marketplace_payout_mismatch');
  assert.ok(!store.s.calls.includes('claim:item_approve'));
});

test('A5-13 sepet kimliği bilinmiyorsa hiçbir çağrı yapılmaz',async()=>{
  const store=fakeStore(lease({basketId:null}));
  const provider=fakeProvider();
  const r=await svc(store,provider).processNext();
  assert.deepEqual(provider.calls,[]);assert.equal(r.code,'payout_basket_unknown');assert.equal(store.s.released.length,1);
});

test('A5-14 kuyrukta iş yoksa null döner',async()=>{
  const store=fakeStore(lease());store.s.leaseUsed=true;
  assert.equal(await svc(store,fakeProvider()).processNext(),null);
});

// ---- 3. Registration ---------------------------------------------------------------------------------------------------
const candidate=Object.freeze({intentId:INTENT,purpose:'service',serviceRequestId:REQ,paymentId:'pay-a5-unit',
  basketId:'basket-a5-unit',authorizationAmount:'100.00',capturedAmount:'100.00'});
test('A5-15 kayıt: imzalı tek kalem → evidence → registerItem → planAssignment',async()=>{
  const store=fakeStore(lease(),{candidates:[candidate],registering:true});
  const provider=fakeProvider({retrieve:[signed(PLATFORM_KEY,0n,0n,1)]});
  const r=await svc(store,provider).registerCandidates(5);
  assert.deepEqual(r,[{intentId:INTENT,state:'registered'}]);
  assert.deepEqual(store.s.calls,['candidates','claimRetrieve','finalizeRetrieve','registerItem','planAssignment']);
  assert.equal(store.s.finalized[0].observation.keySha256,keySha256(PLATFORM_KEY));
});
test('A5-16 kayıt: imzasız veya birden çok kalemli yanıt kaydedilmez',async()=>{
  for(const answer of [unsigned(),signed(PLATFORM_KEY,0n,0n,1,'POST_AUTH',[{paymentTransactionId:'ptx-2',transactionStatus:1,
    priceMinor:1n,paidPriceMinor:1n,subMerchantKey:PLATFORM_KEY,subMerchantPriceMinor:0n,subMerchantPayoutMinor:0n}])]){
    const store=fakeStore(lease(),{candidates:[candidate],registering:true});
    const r=await svc(store,fakeProvider({retrieve:[answer]})).registerCandidates(5);
    assert.equal(r[0].state,'unverified');assert.ok(!store.s.calls.includes('registerItem'));
  }
});

// ---- 4. Observation and fingerprints -----------------------------------------------------------------------------------
test('A5-17 gözlem yalnızca imzalı retrieve ile üretilir ve ham anahtar yerine özet taşır',()=>{
  assert.equal(payoutObservation(unsigned(),PTX),null);
  assert.equal(payoutObservation({...signed(TECH_KEY,7000n,7000n,1),signatureVerified:false},PTX),null);
  assert.equal(payoutObservation(signed(TECH_KEY,7000n,undefined,1),PTX),null,'non-zero share needs iyzico payout');
  assert.equal(payoutObservation(signed(TECH_KEY,7000n,7000n,1),'ptx-other'),null);
  const o=payoutObservation(signed(TECH_KEY,7000n,7000n,1),PTX);
  assert.equal(o.keySha256,keySha256(TECH_KEY));assert.ok(!JSON.stringify(o,(k,v)=>typeof v==='bigint'?String(v):v).includes(TECH_KEY));
  assert.equal(payoutObservation(signed(PLATFORM_KEY,0n,undefined,1),PTX).payoutMinor,0n,'zero share pays nothing');
});

test('A5-18 hak ediş parmak izi hedef özetine, tutarlara, revizyona ve işleme bağlıdır; ham anahtar içermez',()=>{
  const base={operation:'item_approve',assignmentId:ASG,assignmentRevision:1,intentId:INTENT,paymentTransactionId:PTX,
    targetKeySha256:keySha256(TECH_KEY),submerchantPriceMinor:7000n,payoutMinor:7000n};
  const fp=payoutOperationFingerprint(base);
  assert.match(fp,/^[0-9a-f]{64}$/);
  assert.equal(payoutOperationFingerprint({...base}),fp,'deterministic');
  for(const change of [{targetKeySha256:keySha256(OTHER_KEY)},{submerchantPriceMinor:6999n},{payoutMinor:6999n},
    {assignmentRevision:2},{operation:'item_update'},{paymentTransactionId:'ptx-x'}])
    assert.notEqual(payoutOperationFingerprint({...base,...change}),fp,JSON.stringify(Object.keys(change)));
});

test('A5-19 sağlayıcı parmak izi: standart değişmez, alt üye anahtar özeti ve hak ediş tutarı pazaryeri izine girer',()=>{
  const input={operationId:'op-1',businessOperationKey:'bok-1',conversationId:'conv-1',amount:'100.00',currency:'TRY',basketId:REQ,
    paymentCard:{},buyer:{},shippingAddress:{},billingAddress:{}};
  const item={id:REQ,price:'100.00',name:'n',category1:'c',itemType:'VIRTUAL'};
  const standard=fingerprintIyzicoOperation('authorize',{...input,basketItems:[item]});
  // standard payload has no marketplace fields at all (byte-identical to A4, also asserted by the A4 suite)
  const withPlatform=fingerprintIyzicoOperation('authorize',{...input,basketItems:[{...item,subMerchantKey:PLATFORM_KEY,subMerchantPrice:'0.00'}]});
  const withTech=fingerprintIyzicoOperation('authorize',{...input,basketItems:[{...item,subMerchantKey:TECH_KEY,subMerchantPrice:'0.00'}]});
  assert.notEqual(withPlatform,standard);assert.notEqual(withPlatform,withTech);
  const evidence=pay=>({verified:true,paymentTransactionId:PTX,subMerchantKey:TECH_KEY,subMerchantPayoutMinor:pay,verifiedAt:AFTER_HOLD});
  const approve=pay=>fingerprintIyzicoMarketplaceOperation('item_approve',{operationId:'op',businessOperationKey:'bok',conversationId:'c',
    paymentTransactionId:PTX,serviceCompletedAt:COMPLETED,now:AFTER_HOLD,evidence:evidence(pay)});
  assert.notEqual(approve(7000n),approve(6999n));
  const update=key=>fingerprintIyzicoMarketplaceOperation('item_update',{operationId:'op',businessOperationKey:'bok',conversationId:'c',
    paymentTransactionId:PTX,subMerchantKey:key,subMerchantPrice:'70.00'});
  assert.notEqual(update(TECH_KEY),update(OTHER_KEY));
});

// ---- 5. Contract parsing and repository --------------------------------------------------------------------------------
const rawLease=(over={})=>({assignmentId:ASG,leaseToken:LEASE,state:'planned',purpose:'service',assignmentRevision:1,
  intentId:INTENT,itemId:ITEM,paymentId:'pay-a5-unit',paymentTransactionId:PTX,basketId:'basket-a5-unit',itemPriceMinor:10000,
  paidMinor:10000,technicianMinor:7000,submerchantPriceMinor:7000,targetSubmerchantKey:TECH_KEY,
  serviceCompletedAt:'2026-12-11T10:00:00.123456+00:00',approveNotBefore:'2026-12-12 10:00:00+00',databaseNow:'2026-12-12T11:00:00Z',
  unresolvedOperations:0,updateAttempts:0,approveAttempts:0,...over});
test('A5-20 lease ayrıştırıcı katıdır ve PostgreSQL zamanlarını ISO biçimine çevirir',()=>{
  const l=parsePayoutLease(rawLease());
  assert.equal(l.technicianMinor,7000n);assert.equal(l.approveNotBefore,'2026-12-12T10:00:00+00:00');
  assert.ok(Object.isFrozen(l));assert.equal(parsePayoutLease(null),null);
  for(const bad of [{state:'paid'},{purpose:'tip'},{technicianMinor:-1},{technicianMinor:'7000.5'},{assignmentRevision:0},
    {leaseToken:'nope'},{databaseNow:'yesterday'},{targetSubmerchantKey:''}])
    assert.throws(()=>parsePayoutLease(rawLease(bad)),e=>e instanceof PayoutError&&e.code==='payout_record_invalid',JSON.stringify(bad));
  assert.throws(()=>parsePayoutCandidates([{...candidate,authorizationAmount:'100'}]),PayoutError);
  assert.deepEqual(parsePayoutMutationClaim({kind:'refused',code:'payout_hold_24h'}),{kind:'refused',code:'payout_hold_24h'});
  assert.throws(()=>parsePayoutMutationClaim({kind:'maybe'}),PayoutError);
  assert.throws(()=>parsePayoutStep({state:'DROP TABLE'}),PayoutError);
  assert.throws(()=>parsePayoutClaim({operationId:'x',conversationId:'y',businessOperationKey:'z',claimToken:TOKEN,attempt:1}),PayoutError);
});

test('A5-21 depo yalnızca A5 RPC adlarını kullanır, kuruşları metin olarak geçirir, hataları sabit kodlara çevirir',async()=>{
  const calls=[];
  const db={rpc:async(name,args)=>{calls.push([name,args]);
    if(name==='t154_payout_finalize_retrieve')return {data:{state:'unknown'},error:null};
    if(name==='t154_payout_claim_mutation')return {data:null,error:{message:'T154 payout lease lost'}};
    return {data:null,error:null};}};
  const store=new SupabasePayoutStore(db);
  await store.finalizeRetrieve('t154r-unit-1',TOKEN,null,'invalid_response_signature');
  assert.equal(calls[0][1].p_signed,false);assert.equal(calls[0][1].p_key_sha256,null);
  await assert.rejects(store.claimMutation({assignmentId:ASG,leaseToken:LEASE,operation:'item_approve',fingerprint:'f'.repeat(64),
    assignmentRevision:1,targetKeySha256:keySha256(TECH_KEY),submerchantPriceMinor:7000n,payoutMinor:7000n}),e=>e.code==='payout_lease_lost');
  assert.equal(calls[1][1].p_payout_minor,'7000');assert.equal(calls[1][1].p_target_key_sha256,keySha256(TECH_KEY));
  assert.ok(!JSON.stringify(calls).includes(TECH_KEY),'raw key never sent to the database by the worker');
  assert.equal(mapPayoutDbError('T154 payout fingerprint mismatch').code,'payout_fingerprint_mismatch');
  assert.equal(mapPayoutDbError('T154 marketplace disabled').code,'marketplace_disabled');
  assert.equal(mapPayoutDbError('connection reset').code,'payout_store_unavailable');
  assert.equal(mapPayoutDbError(undefined).code,'payout_store_unavailable');
});

test('A5-25 kuruş → TL dönüşümü A2 dönüşümüyle aynıdır',()=>{
  for(const v of [0n,1n,9n,10n,99n,100n,7000n,4000n,123456789n])assert.equal(minorToTryAmount(v),minorUnitsToTryAmount(v),String(v));
  assert.throws(()=>minorToTryAmount(-1n),PayoutError);
});

// ---- 6. Static boundaries ----------------------------------------------------------------------------------------------
function walk(dir,out=[]){
  for(const name of readdirSync(dir)){
    if(name==='node_modules'||name==='.next')continue;
    const p=path.join(dir,name);
    if(statSync(p).isDirectory())walk(p,out);else if(/\.(ts|tsx|mjs|js)$/.test(name))out.push(p);
  }
  return out;
}
test('A5-22 kuyruk yalnızca A6 hak ediş rotasına bağlı; standart T100 tick değişmedi; bayrak ve server-only korumaları var',()=>{
  const root=new URL('../apps/customer/src/',import.meta.url);
  const importers=walk(root.pathname.replace(/^\/([A-Za-z]:)/,'$1')).filter(f=>!f.endsWith('payout-queue.ts')&&/payout-queue/.test(readFileSync(f,'utf8')));
  // A6: the only importer is the dedicated payout-tick route (separate secret); T100 tick stays independent.
  assert.deepEqual(importers.map(f=>f.replace(/\\/g,'/').replace(/^.*apps\/customer\/src\//,'')),['app/api/internal/t154/payout-tick/route.ts'],'payout tick wired only to its own route');
  assert.ok(!/payout|marketplace/i.test(read('src/lib/t100-service-server.ts')),'runT100Tick untouched');
  const queue=read('apps/customer/src/lib/finance/marketplace/payout-queue.ts');
  assert.match(queue,/^import 'server-only';/m);
  assert.match(queue,/parseIyzicoMarketplaceConfig\(env\)\.enabled/);
  assert.match(queue,/if\(!enabled\)return Object\.freeze\(\{state:'disabled'/);
});

test('A5-23 hak ediş katmanı loglamaz ve şikâyet verisine bakmaz; onay kapısı şikâyet tablolarını okumaz',()=>{
  for(const f of ['payout-service.ts','payout-contract.ts','payout-repository.ts','payout-queue.ts']){
    const src=read(`apps/customer/src/lib/finance/marketplace/${f}`);
    assert.ok(!/console\.|logger/.test(src),f);
    assert.ok(!/service_complaints|complaint_decisions|complaint_information/i.test(src),f);
  }
  const migration=read('supabase/migrations/20261214100000_t154_a5_marketplace_payout.sql');
  const gate=migration.slice(migration.indexOf('function public.t154_payout_approve_gate'));
  assert.ok(!/service_complaints|complaint_decisions/i.test(gate.slice(0,gate.indexOf('\n$$;'))),'gate never reads complaints');
  assert.match(migration,/'additional' then/,'additional split handled in the database');
});

test('A5-24 rollback yalnızca boş A5 nesnelerinde çalışır ve A1 fonksiyonlarını geri yükler',()=>{
  const rollback=read('supabase/hosted-test/rollback/20261214100000_t154_a5_marketplace_payout.rollback.sql');
  assert.match(rollback,/T154_A5_ROLLBACK_REFUSED/);
  assert.match(rollback,/t104_hosted_bootstrap_t100_t103_v2/);
  assert.match(rollback,/create or replace function public\.t154_guard_payout_assignment/);
  assert.match(rollback,/create or replace function public\.t154_guard_payment_item/);
  assert.ok(!/delete from public\.finance_iyzico_operations|truncate/i.test(rollback),'never deletes ledger rows');
});

test('A5-26 T151/T152 guard (strict): A5 was allowed as the only pending file, is recorded byte-exactly on TEST, and is now refused', async()=>{
  const {evaluate,loadManifest}=await import('../scripts/t151-migration-guard.mjs');
  const crypto=await import('node:crypto');
  const V='20261214100000',FILE='supabase/migrations/20261214100000_t154_a5_marketplace_payout.sql';
  const migPath=new URL(`../${FILE}`,import.meta.url).pathname.replace(/^\/([A-Za-z]:)/,'$1');
  const privileges={current_user:'postgres',can_create_in_public:true,rls_off_tables:[],secdef_without_search_path:[]};
  const current=loadManifest();
  const snap=m=>m.history.map(e=>({version:e.version,name:e.name,md5:e.md5_statements}));
  // State right before the approved TEST apply (2026-12-12): A5 is the only pending file and is allowed.
  const before={...current,history:current.history.filter(e=>e.version<V)};
  assert.equal(before.history.length,17);
  const r=evaluate({manifest:before,projectRef:before.project_ref,snapshot:snap(before),pending:[migPath],privileges,strict:true});
  assert.equal(r.status,'allowed');assert.deepEqual(r.pending.map(p=>p.version),[V]);
  // After the apply: the live record is the committed file byte for byte (LF), and the guard refuses a re-run.
  const rec=current.history.find(e=>e.version===V);
  assert.deepEqual([rec.name,rec.statements,rec.repo_migration],['t154_a5_marketplace_payout',1,FILE]);
  const st=JSON.parse(read(`supabase/hosted-test/${rec.file}`));
  assert.deepEqual(st,[read(FILE).replace(/\r\n/g,'\n')]);
  assert.equal(crypto.createHash('md5').update(st.join('\n;\n')).digest('hex'),rec.md5_statements);
  assert.equal(rec.md5_statements,'1d41f69bdebc75e04b815be587b42dd2');
  assert.equal(crypto.createHash('sha256').update(st[0]).digest('hex'),'00ecbded49dd91c43fd2bd736e3dbb47fa16eb203892cf0f5d920bf13c4cf57e');
  assert.throws(()=>evaluate({manifest:current,projectRef:current.project_ref,snapshot:snap(current),pending:[migPath],privileges,strict:true}),
    e=>e.code==='T151_ALREADY_APPLIED');
});
