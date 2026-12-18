// T154 G10 F01 — provider sub-kuruş payout precision. G9 proved that iyzico Sandbox signs item payouts such as
// 1351.50000006 (S1) and 1388.63000004 (S3); the kuruş-only parser threw invalid_item_amount and the payout and
// refund evidence steps could never pass. Offline only: fake transport, synthetic keys, no network.
import test from 'node:test';
import assert from 'node:assert/strict';
import {parseIyzicoSandboxConfig} from '../apps/customer/src/lib/finance/iyzico/iyzico-config-contract.ts';
import {IyzicoMarketplaceClient} from '../apps/customer/src/lib/finance/iyzico/iyzico-client.ts';
import {IyzicoMarketplaceAdapter,parseIyzicoItemTransactions,payoutFromProvider,providerUnits8,PROVIDER_PAYOUT_TOLERANCE_8,
  verifyMarketplaceItem} from '../apps/customer/src/lib/finance/iyzico/iyzico-adapter.ts';
import {computeIyzicoResponseSignature} from '../apps/customer/src/lib/finance/iyzico/iyzico-response-signature.ts';
import {parseProviderBody,plainDecimalToken,decimal8} from '../apps/customer/src/lib/finance/iyzico/g3-precision.ts';

const config=parseIyzicoSandboxConfig({IYZICO_SANDBOX_API_KEY:'sandbox-api-key-test',IYZICO_SANDBOX_SECRET_KEY:'sandbox-secret-key-test'});
const ON=Object.freeze({enabled:true});
const KEY='synthetic-sm-tech-key',PTX='900000010',PAYMENT='800000010',BASKET='basket-t154-g10';
function item(over={}){
  return {itemId:'item-g10',paymentTransactionId:PTX,transactionStatus:1,price:'2645.00000000',paidPrice:'2645.00000000',
    subMerchantKey:KEY,subMerchantPrice:'1351.50000000',subMerchantPayoutRate:'70.00000000',subMerchantPayoutAmount:'1351.50000006',
    iyziCommissionRateAmount:'71.41500000',iyziCommissionFee:'0.25000000',merchantPayoutAmount:'1222.33499994',
    blockageRate:'0.00000000',blockageRateAmountMerchant:'0.00000000',blockageRateAmountSubMerchant:'0.00000000',...over};
}
const one=over=>parseIyzicoItemTransactions({itemTransactions:[item(over)]})[0];

test('G10-F01-1 G9 sağlayıcı değerleri kuruşa güvenle iner, ham değer korunur',()=>{
  const s1=one({});
  assert.equal(s1.subMerchantPayoutMinor,135150n);assert.equal(s1.subMerchantPayoutRaw8,'135150000006');
  assert.equal(s1.subMerchantPayoutDeviation8,'6');
  const s3=one({price:'1983.75000000',paidPrice:'1983.75000000',subMerchantPrice:'1388.63000000',subMerchantPayoutAmount:'1388.63000004'});
  assert.equal(s3.subMerchantPayoutMinor,138863n);assert.equal(s3.subMerchantPayoutRaw8,'138863000004');
  const below=one({subMerchantPayoutAmount:'1351.49999999'});
  assert.equal(below.subMerchantPayoutMinor,135150n);assert.equal(below.subMerchantPayoutDeviation8,'-1');
});

test('G10-F01-2 tam kuruş, tam sayı ve sıfır değişmeden kalır',()=>{
  assert.deepEqual(payoutFromProvider('1351.50'),{minor:135150n,raw8:135150000000n,deviation8:0n});
  assert.deepEqual(payoutFromProvider('1351.50000000'),{minor:135150n,raw8:135150000000n,deviation8:0n});
  assert.deepEqual(payoutFromProvider(1500),{minor:150000n,raw8:150000000000n,deviation8:0n});
  assert.deepEqual(payoutFromProvider('0'),{minor:0n,raw8:0n,deviation8:0n});
  assert.deepEqual(payoutFromProvider('0.00000000'),{minor:0n,raw8:0n,deviation8:0n});
  assert.ok(!('subMerchantPayoutRaw8' in one({subMerchantPayoutAmount:'1351.50'})));
});

test('G10-F01-3 tolerans sınırı: 0,0001 TL dahil kabul, üstü ret',()=>{
  assert.equal(PROVIDER_PAYOUT_TOLERANCE_8,10000n);
  assert.equal(payoutFromProvider('1351.50010000').minor,135150n);
  assert.equal(payoutFromProvider('1351.49990000').minor,135150n);
  for(const v of ['1351.50010001','1351.49989999','1351.50400000','1351.50500000','1351.505'])
    assert.throws(()=>payoutFromProvider(v),e=>e.code==='invalid_amount',v);
});

test('G10-F01-4 gerçek 0,01 TL uyuşmazlığı gizlenmez',()=>{
  const it=one({subMerchantPayoutAmount:'1351.51000000'});
  assert.equal(it.subMerchantPayoutMinor,135151n);
  const verdict=verifyMarketplaceItem({operation:'item_retrieve',outcome:'verified',signatureVerified:true,providerPhase:'POST_AUTH',
    items:[it]},{stage:'pre_approval',paymentTransactionId:PTX,subMerchantKey:KEY,subMerchantPriceMinor:135150n,
    expectedPayoutMinor:135150n,now:'2026-12-18T05:00:00.000Z'});
  assert.equal(verdict.ok,false);assert.equal(verdict.reason,'payout_amount_mismatch');
  const ok=verifyMarketplaceItem({operation:'item_retrieve',outcome:'verified',signatureVerified:true,providerPhase:'POST_AUTH',
    items:[one({})]},{stage:'pre_approval',paymentTransactionId:PTX,subMerchantKey:KEY,subMerchantPriceMinor:135150n,
    expectedPayoutMinor:135150n,now:'2026-12-18T05:00:00.000Z'});
  assert.equal(ok.ok,true);
});

test('G10-F01-5 negatif, bozuk ve sınır dışı değerler reddedilir',()=>{
  for(const bad of ['-1.00','-0.00000001','abc','1,00','1e-8',' 1.00','01.00','1.000000001','1.0000000000001','',null,NaN,Infinity,'9999999999999.00'])
    assert.throws(()=>payoutFromProvider(bad),e=>e.code==='invalid_amount',String(bad));
  assert.throws(()=>providerUnits8('1.000000001'),e=>e.code==='invalid_amount');
  assert.equal(providerUnits8('1.000000000'),100000000n);
  for(const bad of ['-1.00','abc','1351.50400000'])
    assert.throws(()=>one({subMerchantPayoutAmount:bad}),e=>e.code==='invalid_item_amount',bad);
});

test('G10-F01-6 tahsilat, ödenen ve satıcı fiyatı kesin kuruşta kalır',()=>{
  for(const field of ['price','paidPrice','subMerchantPrice'])
    assert.throws(()=>one({[field]:'1351.50000006'}),e=>e.code==='invalid_item_amount',field);
});

test('G10-F01-7 sekiz ondalıklı giderler ve kayıpsız JSON ayrıştırma',()=>{
  const body=parseProviderBody('{"price":2645.0,"itemTransactions":[{"subMerchantPayoutAmount":1351.50000006,'+
    '"merchantPayoutAmount":1222.33499994,"iyziCommissionRateAmount":71.41500000,"iyziCommissionFee":0.25000000},'+
    '{"subMerchantPayoutAmount":0E-8,"merchantPayoutAmount":1.5E+2}]}');
  assert.equal(body.price,2645);
  assert.equal(body.itemTransactions[0].subMerchantPayoutAmount,'1351.50000006');
  assert.equal(body.itemTransactions[0].iyziCommissionRateAmount,'71.41500000');
  assert.equal(body.itemTransactions[1].subMerchantPayoutAmount,'0.00000000');
  assert.equal(body.itemTransactions[1].merchantPayoutAmount,'150');
  assert.equal(plainDecimalToken('1.2E-3'),'0.0012');assert.equal(plainDecimalToken('12'),'12');
  assert.throws(()=>plainDecimalToken('1E-99'));
  assert.equal(decimal8('71.41500000'),7141500000n);
  const it=one(body.itemTransactions[0]);
  assert.equal(it.feeRate8,'7141500000');assert.equal(it.feeFixed8,'25000000');
  assert.equal(it.merchantPayoutMinor,undefined);// informational, sub-kuruş: still not guessed
});

function fakeTransport(body){
  return {post:async(_p,b)=>({httpStatus:200,body:body(b),trust:'pinned_https_sandbox'}),put:async()=>{throw Error('no put');}};
}
function signedDetail(conversationId,items,tamper=false){
  const body={status:'success',locale:'tr',systemTime:1,conversationId,price:'2645.00000000',paidPrice:'2645.00000000',
    installment:1,paymentId:PAYMENT,fraudStatus:1,basketId:BASKET,currency:'TRY',itemTransactions:items,phase:'POST_AUTH',paymentStatus:'SUCCESS'};
  body.signature=computeIyzicoResponseSignature('retrieve',body,config.secretKey);
  if(tamper)body.paidPrice='2644.00000000';
  return body;
}
const input=tag=>({operationId:`op-g10-${tag}`,businessOperationKey:`bok-g10-${tag}`,conversationId:`conv-g10-${tag}`,paymentId:PAYMENT,
  basketId:BASKET,authorizationAmount:'2645.00',capturedAmount:'2645.00'});

test('G10-F01-8 imzalı item_retrieve: G9 değeri verified, imza bozulursa unknown, tolerans dışı unknown',async()=>{
  const run=(items,tag,tamper)=>new IyzicoMarketplaceAdapter(config,ON,new IyzicoMarketplaceClient(fakeTransport(p=>
    signedDetail(p.conversationId,items,tamper)))).itemRetrieve(input(tag));
  const ok=await run([item()],'ok');
  assert.equal(ok.outcome,'verified');assert.equal(ok.signatureVerified,true);
  assert.equal(ok.items[0].subMerchantPayoutMinor,135150n);assert.equal(ok.items[0].subMerchantPayoutRaw8,'135150000006');
  const forged=await run([item()],'forged',true);
  assert.notEqual(forged.outcome,'verified');
  const far=await run([item({subMerchantPayoutAmount:'1351.50400000'})],'far');
  assert.equal(far.outcome,'unknown');assert.equal(far.errorCode,'invalid_item_amount');
});
