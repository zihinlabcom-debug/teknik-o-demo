// T154 A2 — iyzico marketplace provider layer. Offline only: fake fetch / fake transport, synthetic data shaped like the
// masked T153 Sandbox evidence. No network, no real customer/technician data, no real keys.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createHmac} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {
  parseIyzicoSandboxConfig,parseIyzicoMarketplaceConfig,IYZICO_MARKETPLACE_DISABLED,IYZICO_SANDBOX_ORIGIN,
} from '../apps/customer/src/lib/finance/iyzico/iyzico-config-contract.ts';
import {
  IyzicoHttpTransport,IYZICO_ENDPOINTS,IYZICO_MARKETPLACE_ENDPOINTS,isAllowedIyzicoRoute,
} from '../apps/customer/src/lib/finance/iyzico/iyzico-transport.ts';
import {IyzicoClient,IyzicoMarketplaceClient} from '../apps/customer/src/lib/finance/iyzico/iyzico-client.ts';
import {
  IyzicoMarketplaceAdapter,verifyMarketplaceItem,marketplaceTechnicianShareMinor,minorUnitsToTryAmount,
  parseIyzicoItemTransactions,assertMarketplaceBasketItem,MARKETPLACE_PAYOUT_HOLD_MS,
} from '../apps/customer/src/lib/finance/iyzico/iyzico-adapter.ts';
import {computeIyzicoResponseSignature} from '../apps/customer/src/lib/finance/iyzico/iyzico-response-signature.ts';
import {
  fingerprintIyzicoMarketplaceOperation,fingerprintIyzicoOperation,
} from '../apps/customer/src/lib/finance/iyzico/iyzico-operation-fingerprint.ts';
import {sanitizeIyzicoLog,maskSubMerchantKey} from '../apps/customer/src/lib/finance/iyzico/iyzico-sanitizer.ts';

const env={IYZICO_SANDBOX_API_KEY:'sandbox-api-key-test',IYZICO_SANDBOX_SECRET_KEY:'sandbox-secret-key-test'};
const config=parseIyzicoSandboxConfig(env);
const ON=Object.freeze({enabled:true});
const SM_PLATFORM='synthetic-sm-platform-key';
const SM_TECH1='synthetic-sm-tech1-key';
const SM_TECH2='synthetic-sm-tech2-key';
const PTX='900000001';
const PAYMENT='800000001';
const BASKET='basket-t154-a2';
const ctx=(tag)=>({operationId:`op-${tag}`,businessOperationKey:`bok-${tag}`,conversationId:`conv-${tag}`});

function jsonFetch(observed,status,body){
  return async(url,init)=>{observed.push({url,init});
    return new Response(JSON.stringify(body),{status,headers:{'content-type':'application/json'}});};
}
function fakeTransport(body,{httpStatus=200,trust='pinned_https_sandbox'}={}){
  const calls=[];
  const reply=async(method,path,payload)=>{calls.push({method,path,payload});
    return {httpStatus,body:typeof body==='function'?body(payload):body,trust};};
  return {calls,post:(p,b)=>reply('POST',p,b),put:(p,b)=>reply('PUT',p,b)};
}
function adapterWith(transport,marketplace=ON){
  return new IyzicoMarketplaceAdapter(config,marketplace,new IyzicoMarketplaceClient(transport));
}
function item(over={}){
  return {itemId:'item-a',paymentTransactionId:PTX,transactionStatus:1,price:100,paidPrice:100,
    subMerchantKey:SM_TECH1,subMerchantPrice:70,subMerchantPayoutRate:70,subMerchantPayoutAmount:70,
    merchantPayoutAmount:26.26,blockageRate:0,...over};
}
function signedDetail(conversationId,{items=[item()],price=100,paidPrice=100,phase='POST_AUTH',paymentStatus='SUCCESS',
  fraudStatus=1,tamper}={}){
  const body={status:'success',locale:'tr',systemTime:1,conversationId,price,paidPrice,installment:1,paymentId:PAYMENT,
    fraudStatus,basketId:BASKET,currency:'TRY',itemTransactions:items,phase,paymentStatus};
  body.signature=computeIyzicoResponseSignature('retrieve',body,config.secretKey);
  if(tamper)tamper(body);
  return body;
}
const retrieveInput=(tag='r',over={})=>({...ctx(tag),paymentId:PAYMENT,basketId:BASKET,
  authorizationAmount:'100.00',capturedAmount:'100.00',...over});

// ---------------------------------------------------------------------------------------------------------------------
test('A2-1 bayrak: varsayılan kapalı, yalnız tam "true" açar, geçersiz değer ve simülasyon reddedilir',()=>{
  assert.deepEqual(parseIyzicoMarketplaceConfig({}),{enabled:false});
  assert.deepEqual(parseIyzicoMarketplaceConfig({IYZICO_MARKETPLACE_ENABLED:'false'}),{enabled:false});
  assert.deepEqual(parseIyzicoMarketplaceConfig({IYZICO_MARKETPLACE_ENABLED:'true'}),{enabled:true});
  for(const raw of ['TRUE','1','yes',' true'])
    assert.throws(()=>parseIyzicoMarketplaceConfig({IYZICO_MARKETPLACE_ENABLED:raw}),e=>e.code==='invalid_marketplace_flag');
  assert.throws(()=>parseIyzicoMarketplaceConfig({IYZICO_MARKETPLACE_ENABLED:'true',T100_SIMULATION_ONLY:'true'}),
    e=>e.code==='iyzico_simulation_only');
  assert.equal(IYZICO_MARKETPLACE_DISABLED.enabled,false);
  assert.ok(Object.isFrozen(IYZICO_MARKETPLACE_DISABLED));
  // Standard config shape is unchanged (no marketplace field leaks into it).
  assert.deepEqual(Object.keys(config).sort(),['apiKey','baseUrl','maxResponseBytes','secretKey','timeoutMs']);
});

test('A2-2 izin listesi yöntem × yol: standart POST değişmedi, PUT yalnız /payment/item ve yalnız pazaryeri kipinde',()=>{
  const off=IYZICO_MARKETPLACE_DISABLED;
  for(const path of Object.values(IYZICO_ENDPOINTS)){
    assert.equal(isAllowedIyzicoRoute('POST',path,off),true,path);
    assert.equal(isAllowedIyzicoRoute('POST',path,ON),true,path);
    assert.equal(isAllowedIyzicoRoute('PUT',path,ON),false,`PUT ${path}`);
  }
  for(const path of Object.values(IYZICO_MARKETPLACE_ENDPOINTS)){
    assert.equal(isAllowedIyzicoRoute('POST',path,off),false,`standart kipte ${path}`);
    assert.equal(isAllowedIyzicoRoute('PUT',path,off),false,`standart kipte PUT ${path}`);
  }
  assert.equal(isAllowedIyzicoRoute('PUT','/payment/item',ON),true);
  assert.equal(isAllowedIyzicoRoute('POST','/payment/item',ON),false);
  assert.equal(isAllowedIyzicoRoute('PUT','/payment/iyzipos/item/approve',ON),false);
  assert.equal(isAllowedIyzicoRoute('POST','/payment/iyzipos/item/approve',ON),true);
  assert.equal(isAllowedIyzicoRoute('PUT','/onboarding/submerchant',ON),false);
  assert.equal(isAllowedIyzicoRoute('POST','/onboarding/submerchant',ON),true);
  assert.equal(isAllowedIyzicoRoute('POST','/onboarding/submerchant/detail',ON),true);
  for(const path of ['/payment/item/','/payment/items','/payment/iyzipos/item/disapprove','/onboarding/submerchant/update'])
    for(const m of ['POST','PUT'])assert.equal(isAllowedIyzicoRoute(m,path,ON),false,`${m} ${path}`);
});

test('A2-3 taşıma: PUT aynı imza kuralıyla gider; standart kipte pazaryeri uçları ağ çağrısı yapmadan reddedilir',async()=>{
  const observed=[];
  const fetchOk=jsonFetch(observed,200,{status:'success',conversationId:'c'});
  const payload={locale:'tr',conversationId:'c',paymentTransactionId:PTX,subMerchantKey:SM_TECH1,subMerchantPrice:'70.00'};
  const standard=new IyzicoHttpTransport(config,fetchOk,()=>'fixed-key');
  await assert.rejects(standard.put('/payment/item',payload),e=>e.code==='sandbox_endpoint_denied');
  await assert.rejects(standard.post('/payment/iyzipos/item/approve',payload),e=>e.code==='sandbox_endpoint_denied');
  await assert.rejects(standard.post('/onboarding/submerchant/detail',payload),e=>e.code==='sandbox_endpoint_denied');
  assert.equal(observed.length,0,'standart kipte ağ çağrısı yapılmamalı');

  const market=new IyzicoHttpTransport(config,fetchOk,()=>'fixed-key',ON);
  await assert.rejects(market.put(IYZICO_ENDPOINTS.capture,payload),e=>e.code==='sandbox_endpoint_denied');
  await assert.rejects(market.post('/payment/item',payload),e=>e.code==='sandbox_endpoint_denied');
  assert.equal(observed.length,0);
  const result=await market.put('/payment/item',payload);
  assert.equal(observed.length,1);
  assert.equal(observed[0].url,`${IYZICO_SANDBOX_ORIGIN}/payment/item`);
  assert.equal(observed[0].init.method,'PUT');
  assert.equal(observed[0].init.redirect,'error');
  const sentBody=observed[0].init.body;
  assert.equal(sentBody,JSON.stringify(payload));
  const expected=createHmac('sha256',config.secretKey).update('fixed-key'+'/payment/item'+sentBody).digest('hex');
  const authorization=observed[0].init.headers.authorization;
  const decoded=Buffer.from(authorization.replace(/^IYZWSv2 /,''),'base64').toString('utf8');
  assert.match(decoded,new RegExp(`signature:${expected}$`));
  assert.equal(result.trust,'pinned_https_sandbox');

  // Standard POST on the marketplace transport is unchanged.
  await market.post(IYZICO_ENDPOINTS.retrieve,{conversationId:'c'});
  assert.equal(observed[1].init.method,'POST');
});

test('A2-4 standart istemci ve adaptör: yeni alanlar sepete/isteğe sızmaz, IyzicoClient PUT kullanmaz',async()=>{
  const transport=fakeTransport({status:'success'});
  const client=new IyzicoClient({post:transport.post});
  await client.retrieve({...ctx('s'),amount:'100.00',currency:'TRY',basketId:BASKET,paymentId:PAYMENT});
  await client.capture({...ctx('s'),amount:'100.00',currency:'TRY',basketId:BASKET,paymentId:PAYMENT,ip:'127.0.0.1'});
  assert.deepEqual(transport.calls.map(c=>c.method),['POST','POST']);
  for(const call of transport.calls)
    assert.ok(!JSON.stringify(call.payload).includes('subMerchant'),'standart istekte subMerchant alanı olmamalı');
  const source=readFileSync(new URL('../apps/customer/src/lib/finance/iyzico/iyzico-stage12-factory.ts',import.meta.url),'utf8');
  assert.match(source,/new IyzicoHttpTransport\(config\)/,'üretim fabrikası pazaryeri bayrağı olmadan kurulmalı');
});

test('A2-5 pazaryeri kipi kapalıyken adaptör hiçbir çağrı yapmaz ve marketplace_disabled döner',async()=>{
  const transport=fakeTransport({status:'success'});
  const adapter=adapterWith(transport,IYZICO_MARKETPLACE_DISABLED);
  const results=await Promise.all([
    adapter.itemUpdate({...ctx('u'),paymentTransactionId:PTX,subMerchantKey:SM_TECH1,subMerchantPrice:'70.00'}),
    adapter.itemRetrieve(retrieveInput()),
    adapter.submerchantRetrieve({...ctx('d'),subMerchantExternalId:'ext-platform'}),
  ]);
  assert.equal(transport.calls.length,0);
  for(const r of results){assert.equal(r.outcome,'declined');assert.equal(r.errorCode,'marketplace_disabled');
    assert.equal(r.signatureVerified,false);}
});

test('A2-6 item_update: T153 başarı yanıtı imzasız olduğu için yalnızca accepted_unverified olur',async()=>{
  const input={...ctx('u3'),paymentTransactionId:PTX,subMerchantKey:SM_TECH1,subMerchantPrice:'70.00'};
  const transport=fakeTransport(p=>({status:'success',locale:'tr',systemTime:1,conversationId:p.conversationId,itemId:'item-a',
    paymentTransactionId:PTX,transactionStatus:1,price:100,paidPrice:100,subMerchantKey:SM_TECH1,subMerchantPrice:70,
    subMerchantPayoutAmount:70}));
  const result=await adapterWith(transport).itemUpdate(input);
  assert.deepEqual(transport.calls[0],{method:'PUT',path:'/payment/item',payload:{locale:'tr',conversationId:'conv-u3',
    paymentTransactionId:PTX,subMerchantKey:SM_TECH1,subMerchantPrice:'70.00'}});
  assert.equal(result.outcome,'accepted_unverified');
  assert.equal(result.signatureVerified,false);
  assert.equal(result.paymentTransactionId,PTX);
  assert.notEqual(result.outcome,'verified');

  // Echo mismatch (different sub-merchant or price in the answer) is unknown, never accepted.
  for(const bad of [{subMerchantKey:SM_TECH2},{subMerchantPrice:69.99},{paymentTransactionId:'900000002'}]){
    const t=fakeTransport(p=>({status:'success',conversationId:p.conversationId,paymentTransactionId:PTX,
      subMerchantKey:SM_TECH1,subMerchantPrice:70,...bad}));
    const r=await adapterWith(t).itemUpdate(input);
    assert.equal(r.outcome,'unknown',JSON.stringify(bad));assert.equal(r.errorCode,'item_update_echo_mismatch');
  }
});

test('A2-7 hata sınıflandırması: 5225 ve 5223 kesin declined; 5077, diğer hatalar, 5xx ve taşıma hatası unknown',async()=>{
  const input={...ctx('e'),paymentTransactionId:PTX,subMerchantKey:SM_TECH1,subMerchantPrice:'70.00'};
  const failure=(code)=>p=>({status:'failure',errorCode:code,errorMessage:'synthetic',conversationId:p.conversationId});
  for(const code of ['5225','5223']){
    const r=await adapterWith(fakeTransport(failure(code),{httpStatus:200})).itemUpdate(input);
    assert.equal(r.outcome,'declined',code);assert.equal(r.errorCode,code);assert.equal(r.retryable,false);
  }
  for(const code of ['5077','5250','10051','12']){
    const r=await adapterWith(fakeTransport(failure(code))).itemUpdate(input);
    assert.equal(r.outcome,'unknown',code);assert.equal(r.errorCode,code);
  }
  const r5xx=await adapterWith(fakeTransport(failure('5225'),{httpStatus:502})).itemUpdate(input);
  assert.equal(r5xx.outcome,'unknown');assert.equal(r5xx.retryable,true);
  const wrongConv=await adapterWith(fakeTransport({status:'failure',errorCode:'5225',conversationId:'other'})).itemUpdate(input);
  assert.equal(wrongConv.outcome,'unknown');assert.equal(wrongConv.errorCode,'conversation_mismatch');
  const untrusted=await adapterWith(fakeTransport(failure('5225'),{trust:'other'})).itemUpdate(input);
  assert.equal(untrusted.outcome,'unknown');assert.equal(untrusted.errorCode,'untrusted_provider_transport');

  // Real transport: timeout / network errors after dispatch stay unknown + retryable.
  const hanging=async(_u,init)=>new Promise((_r,reject)=>init.signal.addEventListener('abort',()=>reject(new Error('aborted'))));
  const fast=parseIyzicoSandboxConfig({...env,IYZICO_TIMEOUT_MS:'100'});
  const adapter=new IyzicoMarketplaceAdapter(fast,ON,new IyzicoMarketplaceClient(new IyzicoHttpTransport(fast,hanging,()=>'k',ON)));
  const timeout=await adapter.itemUpdate(input);
  assert.equal(timeout.outcome,'unknown');assert.equal(timeout.errorCode,'iyzico_transport_unknown');assert.equal(timeout.retryable,true);
  // Approve 5223 (already approved) is deterministic too.
  const approveRefused=await approveWithEvidence(fakeTransport(failure('5223')));
  assert.equal(approveRefused.outcome,'declined');assert.equal(approveRefused.errorCode,'5223');
});

test('A2-8 girdi doğrulaması ağ çağrısından önce reddeder',async()=>{
  const transport=fakeTransport({status:'success'});
  const adapter=adapterWith(transport);
  const bad=[
    {...ctx('v1'),paymentTransactionId:PTX,subMerchantKey:'',subMerchantPrice:'70.00'},
    {...ctx('v2'),paymentTransactionId:PTX,subMerchantKey:SM_TECH1,subMerchantPrice:'70.001'},
    {...ctx('v3'),paymentTransactionId:PTX,subMerchantKey:SM_TECH1,subMerchantPrice:70},
    {...ctx('v4'),paymentTransactionId:'bad id',subMerchantKey:SM_TECH1,subMerchantPrice:'70.00'},
    {...ctx('v5'),paymentTransactionId:PTX,subMerchantKey:'key with space',subMerchantPrice:'70.00'},
  ];
  for(const input of bad){const r=await adapter.itemUpdate(input);
    assert.equal(r.outcome,'declined');assert.equal(r.errorCode,'invalid_marketplace_input');}
  const zero=await adapter.itemUpdate({...ctx('v6'),paymentTransactionId:PTX,subMerchantKey:SM_TECH1,subMerchantPrice:'0.00'});
  assert.notEqual(zero.errorCode,'invalid_marketplace_input','0.00 platform yer tutucusu geçerli');
  assert.equal(transport.calls.length,1);
  const partial=await adapter.itemRetrieve(retrieveInput('v7',{capturedAmount:'100.01'}));
  assert.equal(partial.errorCode,'invalid_marketplace_input');
  const sm=await adapter.submerchantCreate({...ctx('v8'),subMerchantExternalId:'ext-x',subMerchantType:'PERSONAL',
    name:'Sentetik',email:'synthetic@example.invalid',gsmNumber:'+900000000000',address:'Sentetik adres',
    iban:'TR00-SYNTHETIC-NOT-AN-IBAN'});
  assert.equal(sm.errorCode,'invalid_marketplace_input','PERSONAL için ad/soyad/kimlik zorunlu');
  assert.equal(transport.calls.length,1);
});

test('A2-9 sepet kalemi: pazaryeri kipinde alt üye anahtarı ve 0..fiyat aralığında alt üye tutarı zorunlu',()=>{
  const base={id:'item-a',price:'100.00',name:'Hizmet',category1:'Hizmet',itemType:'VIRTUAL'};
  assert.doesNotThrow(()=>assertMarketplaceBasketItem({...base,subMerchantKey:SM_PLATFORM,subMerchantPrice:'0.00'}));
  assert.doesNotThrow(()=>assertMarketplaceBasketItem({...base,subMerchantKey:SM_PLATFORM,subMerchantPrice:'70.00'}));
  for(const bad of [{...base,subMerchantPrice:'70.00'},{...base,subMerchantKey:SM_PLATFORM},
    {...base,subMerchantKey:SM_PLATFORM,subMerchantPrice:'100.01'},{...base,subMerchantKey:'',subMerchantPrice:'1.00'}])
    assert.throws(()=>assertMarketplaceBasketItem(bad),e=>e.code==='invalid_marketplace_input');
});

test('A2-10 item_retrieve: imzalı detail kalem durumunu ayrıştırır; imza/tutar/sepet/faz bozulursa unknown',async()=>{
  const input=retrieveInput('d1');
  const ok=await adapterWith(fakeTransport(p=>signedDetail(p.conversationId))).itemRetrieve(input);
  assert.equal(ok.outcome,'verified');assert.equal(ok.signatureVerified,true);assert.equal(ok.providerPhase,'POST_AUTH');
  assert.equal(ok.items.length,1);
  assert.deepEqual({...ok.items[0]},{itemId:'item-a',paymentTransactionId:PTX,transactionStatus:1,priceMinor:10000n,
    paidPriceMinor:10000n,subMerchantKey:SM_TECH1,subMerchantPriceMinor:7000n,subMerchantPayoutMinor:7000n,merchantPayoutMinor:2626n});
  const cases={
    invalid_response_signature:{tamper:b=>{b.signature='0'.repeat(64);}},
    missing_signature:{tamper:b=>{delete b.signature;}},
    provider_amount_mismatch:{paidPrice:60},
    basket_reference_mismatch:{tamper:b=>{b.basketId='other';b.signature=computeIyzicoResponseSignature('retrieve',b,config.secretKey);}},
    unresolved_payment_status:{paymentStatus:'INIT_THREEDS'},
    provider_fraud_review:{fraudStatus:0},
    invalid_item_amount:{items:[{...item(),price:'abc'}]}, // T154 S1: amount errors carry their own code
    invalid_item_transactions:{items:[{...item(),paymentTransactionId:''}]},
    invalid_item_transactions_empty:{items:[]},
  };
  for(const [name,opts] of Object.entries(cases)){
    const r=await adapterWith(fakeTransport(p=>signedDetail(p.conversationId,opts))).itemRetrieve(input);
    assert.equal(r.outcome,'unknown',name);
    if(name==='missing_signature')assert.equal(r.errorCode,'invalid_response_signature');
    else if(name.startsWith('invalid_item_transactions'))assert.equal(r.errorCode,'invalid_item_transactions');
    else assert.equal(r.errorCode,name);
  }
  // Item-level tampering after signing still verifies the payment-level HMAC (item fields are outside it); the
  // verifier must therefore compare item fields itself — covered in A2-11.
  const t=await adapterWith(fakeTransport(p=>signedDetail(p.conversationId,{tamper:b=>{b.itemTransactions[0].subMerchantKey=SM_TECH2;}})))
    .itemRetrieve(input);
  assert.equal(t.outcome,'verified');
  assert.equal(verifyMarketplaceItem(t,expectation()).ok,false);
  // Partial capture (T153 M: price 100, paidPrice 60).
  const partial=await adapterWith(fakeTransport(p=>signedDetail(p.conversationId,{paidPrice:60,
    items:[item({paidPrice:60,subMerchantPayoutAmount:42})]}))).itemRetrieve(retrieveInput('d2',{capturedAmount:'60.00'}));
  assert.equal(partial.outcome,'verified');
  assert.equal(partial.items[0].subMerchantPayoutMinor,4200n);
});

function expectation(over={}){
  return {paymentTransactionId:PTX,subMerchantKey:SM_TECH1,subMerchantPriceMinor:7000n,stage:'pre_approval',
    now:'2026-12-13T10:00:00Z',...over};
}

test('A2-11 doğrulama: yanlış teknisyen, yanlış tutar, durum, imzasız sonuç ve ölçülemeyen payout onayı engeller',async()=>{
  const retrieve=async(opts)=>adapterWith(fakeTransport(p=>signedDetail(p.conversationId,opts))).itemRetrieve(retrieveInput('x'));
  const good=await retrieve();
  const ok=verifyMarketplaceItem(good,expectation());
  assert.equal(ok.ok,true);assert.equal(ok.evidence.subMerchantPayoutMinor,7000n);
  assert.ok(Object.isFrozen(ok.evidence));
  const reasons=[
    [good,expectation({subMerchantKey:SM_TECH2}),'submerchant_mismatch'],
    [good,expectation({subMerchantPriceMinor:6999n}),'submerchant_price_mismatch'],
    [good,expectation({paymentTransactionId:'900000009'}),'item_not_found'],
    [good,expectation({stage:'post_approval'}),'item_status_mismatch'],
    [good,expectation({expectedPayoutMinor:6900n}),'payout_amount_mismatch'],
    [await retrieve({items:[item({transactionStatus:2})]}),expectation(),'item_status_mismatch'],
    [await retrieve({items:[item({subMerchantPayoutAmount:69})]}),expectation(),'payout_amount_mismatch'],
    [await retrieve({phase:'PRE_AUTH'}),expectation(),'item_not_capturable_phase'],
    [await retrieve({items:[item(),item()]}),expectation(),'item_not_found'],
    [{...good,signatureVerified:false},expectation(),'unverified_provider_state'],
    [{...good,outcome:'accepted_unverified'},expectation(),'unverified_provider_state'],
    [{...good,operation:'item_update'},expectation(),'unverified_provider_state'],
    [good,expectation({now:'yarın'}),'invalid_clock'],
  ];
  for(const [result,exp,reason] of reasons){
    const v=verifyMarketplaceItem(result,exp);
    assert.equal(v.ok,false,reason);assert.equal(v.reason,reason);
  }
  // Partial capture without an expected payout cannot be verified → blocks.
  const partialResult=await adapterWith(fakeTransport(p=>signedDetail(p.conversationId,{paidPrice:60,
    items:[item({paidPrice:60,subMerchantPayoutAmount:42})]}))).itemRetrieve(retrieveInput('x2',{capturedAmount:'60.00'}));
  assert.equal(verifyMarketplaceItem(partialResult,expectation()).reason,'payout_unverifiable');
  assert.equal(verifyMarketplaceItem(partialResult,expectation({expectedPayoutMinor:4200n})).ok,true);
  // Post-approval confirmation.
  const approved=await retrieve({items:[item({transactionStatus:2,subMerchantKey:SM_TECH2})]});
  assert.equal(verifyMarketplaceItem(approved,expectation({stage:'post_approval',subMerchantKey:SM_TECH2})).ok,true);
});

async function approveWithEvidence(transport,{now='2026-12-13T10:05:00Z',completed='2026-12-12T09:00:00Z',evidenceNow='2026-12-13T10:00:00Z'}={}){
  const signed=await adapterWith(fakeTransport(p=>signedDetail(p.conversationId))).itemRetrieve(retrieveInput('pre'));
  const v=verifyMarketplaceItem(signed,expectation({now:evidenceNow}));
  assert.equal(v.ok,true);
  return adapterWith(transport).itemApprove({...ctx('a'),paymentTransactionId:PTX,serviceCompletedAt:completed,now,
    evidence:v.evidence});
}

test('A2-12 item_approve: 24 saat kapısı, yalnız doğrulayıcının ürettiği taze kanıt, imzasız başarı kesin değildir',async()=>{
  const okBody=p=>({status:'success',locale:'tr',systemTime:1,conversationId:p.conversationId,paymentTransactionId:PTX});
  // Success → accepted_unverified only.
  const t1=fakeTransport(okBody);
  const r1=await approveWithEvidence(t1);
  assert.deepEqual(t1.calls[0],{method:'POST',path:'/payment/iyzipos/item/approve',
    payload:{locale:'tr',conversationId:'conv-a',paymentTransactionId:PTX}});
  assert.equal(r1.outcome,'accepted_unverified');assert.equal(r1.signatureVerified,false);

  // 24 h hold: 1 ms early is refused without a network call; exactly 24 h is allowed.
  const completed='2026-12-12T10:00:00.000Z';
  const early=new Date(Date.parse(completed)+MARKETPLACE_PAYOUT_HOLD_MS-1).toISOString();
  const exact=new Date(Date.parse(completed)+MARKETPLACE_PAYOUT_HOLD_MS).toISOString();
  const t2=fakeTransport(okBody);
  const r2=await approveWithEvidence(t2,{completed,now:early,evidenceNow:early});
  assert.equal(r2.outcome,'declined');assert.equal(r2.errorCode,'payout_hold_24h');assert.equal(t2.calls.length,0);
  const t3=fakeTransport(okBody);
  const r3=await approveWithEvidence(t3,{completed,now:exact,evidenceNow:exact});
  assert.equal(r3.outcome,'accepted_unverified');assert.equal(t3.calls.length,1);

  // Forged / stale / mismatched evidence.
  const t4=fakeTransport(okBody);
  const adapter=adapterWith(t4);
  const forged=Object.freeze({verified:true,paymentTransactionId:PTX,subMerchantKey:SM_TECH1,subMerchantPayoutMinor:7000n,
    verifiedAt:'2026-12-13T10:00:00Z'});
  const base={...ctx('a2'),paymentTransactionId:PTX,serviceCompletedAt:'2026-12-12T09:00:00Z',now:'2026-12-13T10:05:00Z'};
  assert.equal((await adapter.itemApprove({...base,evidence:forged})).errorCode,'missing_pre_approval_evidence');
  assert.equal((await adapter.itemApprove({...base,evidence:undefined})).errorCode,'missing_pre_approval_evidence');
  const signed=await adapterWith(fakeTransport(p=>signedDetail(p.conversationId))).itemRetrieve(retrieveInput('pre2'));
  const fresh=verifyMarketplaceItem(signed,expectation({now:'2026-12-13T10:00:00Z'})).evidence;
  assert.equal((await adapter.itemApprove({...base,now:'2026-12-13T10:20:00Z',evidence:fresh})).errorCode,'stale_pre_approval_evidence');
  assert.equal((await adapter.itemApprove({...base,paymentTransactionId:'900000002',evidence:fresh})).errorCode,
    'evidence_transaction_mismatch');
  const postEvidence=verifyMarketplaceItem(await adapterWith(fakeTransport(p=>signedDetail(p.conversationId,
    {items:[item({transactionStatus:2})]}))).itemRetrieve(retrieveInput('post')),expectation({stage:'post_approval'})).evidence;
  assert.equal((await adapter.itemApprove({...base,evidence:postEvidence})).errorCode,'missing_pre_approval_evidence',
    'onay sonrası kanıt yeni onay yetkisi vermez');
  assert.equal(t4.calls.length,0);

  // Answer for another transaction → unknown.
  const r5=await approveWithEvidence(fakeTransport(p=>({status:'success',conversationId:p.conversationId,paymentTransactionId:'1'})));
  assert.equal(r5.outcome,'unknown');assert.equal(r5.errorCode,'transaction_reference_mismatch');
});

test('A2-13 alt üye create/detail: imzasız, kişisel veri sonuçta yok, yalnız son 4 hane',async()=>{
  const detail=p=>({status:'success',locale:'tr',systemTime:1,conversationId:p.conversationId,name:'Sentetik',
    email:'synthetic@example.invalid',gsmNumber:'+900000000000',address:'Sentetik',iban:'TR000000000000000000001234',
    bankCountry:'TR',currency:'TRY',contactName:'S',contactSurname:'T',subMerchantExternalId:p.subMerchantExternalId,
    identityNumber:'00000000098',subMerchantType:'PERSONAL',subMerchantKey:SM_PLATFORM});
  const t=fakeTransport(detail);
  const r=await adapterWith(t).submerchantRetrieve({...ctx('smd'),subMerchantExternalId:'ext-platform'});
  assert.deepEqual(t.calls[0],{method:'POST',path:'/onboarding/submerchant/detail',
    payload:{locale:'tr',conversationId:'conv-smd',subMerchantExternalId:'ext-platform'}});
  assert.equal(r.outcome,'accepted_unverified');assert.equal(r.signatureVerified,false);
  assert.deepEqual({...r.submerchant},{subMerchantKey:SM_PLATFORM,subMerchantExternalId:'ext-platform',
    subMerchantType:'PERSONAL',ibanLast4:'1234',identityLast4:'0098'});
  const serialized=JSON.stringify(r);
  for(const pii of ['TR000000000000000000001234','00000000098','synthetic@example.invalid','+900000000000'])
    assert.ok(!serialized.includes(pii),pii);
  const mismatch=await adapterWith(fakeTransport(p=>({...detail(p),subMerchantExternalId:'other'})))
    .submerchantRetrieve({...ctx('smd2'),subMerchantExternalId:'ext-platform'});
  assert.equal(mismatch.outcome,'unknown');assert.equal(mismatch.errorCode,'submerchant_reference_mismatch');

  const tc=fakeTransport(p=>({status:'success',conversationId:p.conversationId,subMerchantKey:SM_TECH1}));
  const created=await adapterWith(tc).submerchantCreate({...ctx('smc'),subMerchantExternalId:'ext-tech1',
    subMerchantType:'PERSONAL',name:'Sentetik Usta',email:'synthetic@example.invalid',gsmNumber:'+900000000000',
    address:'Sentetik adres',iban:'TR00-SYNTHETIC-NOT-AN-IBAN',contactName:'Sentetik',contactSurname:'Usta',
    identityNumber:'00000000000'});
  assert.equal(tc.calls[0].path,'/onboarding/submerchant');assert.equal(tc.calls[0].payload.currency,'TRY');
  assert.equal(created.outcome,'accepted_unverified');
  assert.equal(created.submerchant.subMerchantKey,SM_TECH1);
  assert.ok(!JSON.stringify(created).includes('SYNTHETIC-NOT-AN-IBAN'));
});

test('A2-14 komisyon: ana hizmet %70 half_up_technician (BigInt, PG round eşdeğeri), ek ücret %100 teknisyen',()=>{
  assert.equal(marketplaceTechnicianShareMinor(10000n),7000n);
  assert.equal(marketplaceTechnicianShareMinor(1n),1n);      // 0.7 → 1 (half-up favours technician)
  assert.equal(marketplaceTechnicianShareMinor(5n),4n);      // 3.5 → 4
  assert.equal(marketplaceTechnicianShareMinor(3n),2n);      // 2.1 → 2
  assert.equal(marketplaceTechnicianShareMinor(0n),0n);
  assert.equal(marketplaceTechnicianShareMinor(10000n,2500n),9500n);
  assert.equal(marketplaceTechnicianShareMinor(0n,2500n),2500n);
  // Exhaustive equivalence with exact half-up (as PostgreSQL round(numeric)) for 0..200000.
  for(let t=0n;t<=200000n;t++){
    const tenTimes=t*7n;            // share*10
    const exact=tenTimes/10n+((tenTimes%10n)>=5n?1n:0n);
    if(marketplaceTechnicianShareMinor(t)!==exact)assert.fail(`t=${t}`);
  }
  assert.equal(marketplaceTechnicianShareMinor(99999999999999n),69999999999999n);
  assert.throws(()=>marketplaceTechnicianShareMinor(-1n));
  assert.throws(()=>marketplaceTechnicianShareMinor(100));
  assert.equal(minorUnitsToTryAmount(7000n),'70.00');
  assert.equal(minorUnitsToTryAmount(5n),'0.05');
  assert.equal(minorUnitsToTryAmount(0n),'0.00');
});

test('A2-15 parmak izi: sürüm ayrımı, hedef/tutar farkı yeni parmak izi, kişisel veri ve ham anahtar yok',()=>{
  const u={...ctx('f'),paymentTransactionId:PTX,subMerchantKey:SM_TECH1,subMerchantPrice:'70.00'};
  const a=fingerprintIyzicoMarketplaceOperation('item_update',u);
  assert.match(a,/^[0-9a-f]{64}$/);
  assert.equal(a,fingerprintIyzicoMarketplaceOperation('item_update',{...u}));
  assert.notEqual(a,fingerprintIyzicoMarketplaceOperation('item_update',{...u,subMerchantKey:SM_TECH2}));
  assert.notEqual(a,fingerprintIyzicoMarketplaceOperation('item_update',{...u,subMerchantPrice:'69.99'}));
  assert.notEqual(a,fingerprintIyzicoMarketplaceOperation('item_approve',{...ctx('f'),paymentTransactionId:PTX}));
  const create={...ctx('fc'),subMerchantExternalId:'ext-1',subMerchantType:'PERSONAL',name:'A',email:'a@example.invalid',
    gsmNumber:'+900000000000',address:'x',iban:'TR00-SYNTHETIC-NOT-AN-IBAN',identityNumber:'00000000000'};
  assert.equal(fingerprintIyzicoMarketplaceOperation('submerchant_create',create),
    fingerprintIyzicoMarketplaceOperation('submerchant_create',{...create,iban:'TR00-OTHER-SYNTHETIC',name:'B'}),
    'kişisel veri parmak izine girmez');
  // Never equals a standard v1 fingerprint for the same context.
  const std=fingerprintIyzicoOperation('retrieve',{...ctx('f'),amount:'100.00',currency:'TRY',basketId:BASKET,paymentId:PAYMENT});
  assert.notEqual(std,fingerprintIyzicoMarketplaceOperation('item_retrieve',retrieveInput('f')));
});

test('A2-16 maskeleme: alt üye anahtarı, IBAN, kimlik ve iletişim alanları loga girmez',()=>{
  const log=sanitizeIyzicoLog({operation:'item_update',paymentTransactionId:PTX,subMerchantKey:SM_TECH1,iban:'TR00X',
    identityNumber:'00000000000',gsmNumber:'+900000000000',taxNumber:'1',contactName:'S',legalCompanyTitle:'L',
    conversationId:'c',outcome:'accepted_unverified'});
  assert.deepEqual(log,{operation:'item_update',paymentTransactionId:PTX,conversationId:'c',outcome:'accepted_unverified'});
  const masked=maskSubMerchantKey(SM_TECH1);
  assert.match(masked,/^\[SM:[0-9a-f]{10}\]$/);
  assert.ok(!masked.includes(SM_TECH1));
  assert.equal(masked,maskSubMerchantKey(SM_TECH1));
  assert.notEqual(masked,maskSubMerchantKey(SM_TECH2));
  assert.equal(maskSubMerchantKey(''),'[SM:none]');
});

test('A2-17 T153 kalem ayrıştırıcısı: sayı biçimli tutarlar kuruşa, durum kodu tamsayıya çevrilir',()=>{
  const items=parseIyzicoItemTransactions({itemTransactions:[item({price:25.2,paidPrice:25.2,subMerchantPrice:17.64,
    subMerchantPayoutAmount:17.64,merchantPayoutAmount:6.62,transactionStatus:'2'})]});
  assert.equal(items[0].priceMinor,2520n);assert.equal(items[0].subMerchantPriceMinor,1764n);
  assert.equal(items[0].transactionStatus,2);
  assert.throws(()=>parseIyzicoItemTransactions({itemTransactions:[item({paymentTransactionId:undefined})]}));
  assert.throws(()=>parseIyzicoItemTransactions({itemTransactions:[item({subMerchantPrice:1.005})]}));
  assert.throws(()=>parseIyzicoItemTransactions({itemTransactions:[item({transactionStatus:'x'})]}));
  assert.throws(()=>parseIyzicoItemTransactions({}));
});
