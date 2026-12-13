// T154 S1 — item_retrieve amount parsing. The first real Sandbox POST_AUTH (2026-12-13) was read back three times as
// unknown/invalid_item_transactions: iyzico /payment/detail writes amounts with up to 8 decimals, and the item parser
// only took 2. Offline only: fake transport, synthetic keys, no network and no real iyzico call.
import test from 'node:test';
import assert from 'node:assert/strict';
import {parseIyzicoSandboxConfig} from '../apps/customer/src/lib/finance/iyzico/iyzico-config-contract.ts';
import {IyzicoMarketplaceClient} from '../apps/customer/src/lib/finance/iyzico/iyzico-client.ts';
import {IyzicoMarketplaceAdapter,parseIyzicoItemTransactions} from '../apps/customer/src/lib/finance/iyzico/iyzico-adapter.ts';
import {computeIyzicoResponseSignature} from '../apps/customer/src/lib/finance/iyzico/iyzico-response-signature.ts';

const config=parseIyzicoSandboxConfig({IYZICO_SANDBOX_API_KEY:'sandbox-api-key-test',IYZICO_SANDBOX_SECRET_KEY:'sandbox-secret-key-test'});
const ON=Object.freeze({enabled:true});
const SM_PLATFORM='synthetic-sm-platform-key';
const PTX='900000001',PAYMENT='800000001',BASKET='basket-t154-s1';

// Shaped like an iyzico /payment/detail item right after POST_AUTH on the platform sub-merchant (subMerchantPrice 0).
function docItem(over={}){
  return {itemId:'item-s1',paymentTransactionId:PTX,transactionStatus:1,price:'1322.50000000',paidPrice:'1322.50000000',
    subMerchantKey:SM_PLATFORM,subMerchantPrice:'0.00000000',subMerchantPayoutRate:'0.00000000',subMerchantPayoutAmount:'0.00000000',
    merchantCommissionRate:'100.00000000',merchantCommissionRateAmount:'1322.50000000',
    iyziCommissionRateAmount:'35.71000000',iyziCommissionFee:'0.25000000',merchantPayoutAmount:'1286.54000000',
    blockageRate:'0.00000000',blockageRateAmountMerchant:'0.00000000',blockageRateAmountSubMerchant:'0.00000000',...over};
}
const parseOne=over=>parseIyzicoItemTransactions({itemTransactions:[docItem(over)]})[0];

test('S1-A1 8 ondalıklı iyzico tutarları kuruşa tam çevrilir',()=>{
  const it=parseOne({});
  assert.equal(it.priceMinor,132250n);assert.equal(it.paidPriceMinor,132250n);
  assert.equal(it.subMerchantPriceMinor,0n);assert.equal(it.subMerchantPayoutMinor,0n);
  assert.equal(it.iyziFeeMinor,25n);assert.equal(it.blockageMerchantMinor,0n);assert.equal(it.blockageSubMerchantMinor,0n);
  assert.equal(it.iyziCommissionMinor,3571n);
  assert.equal(it.merchantPayoutMinor,128654n);
  // JSON numbers too.
  const n=parseOne({price:1322.5,paidPrice:1322.5,subMerchantPrice:0,subMerchantPayoutAmount:0,iyziCommissionFee:0.25});
  assert.equal(n.priceMinor,132250n);assert.equal(n.subMerchantPriceMinor,0n);assert.equal(n.iyziFeeMinor,25n);
});

test('S1-A2 kuruş altı bilgi tutarı tahmin edilmez: yuvarlanmaz, gözlenmemiş kalır',()=>{
  const it=parseOne({iyziCommissionRateAmount:'35.70630000',merchantPayoutAmount:'1286.54370000',iyziCommissionFee:'0.25000000'});
  assert.equal(it.iyziCommissionMinor,undefined);
  assert.equal(it.merchantPayoutMinor,undefined);
  assert.equal(it.iyziFeeMinor,25n);
  assert.ok(!('iyziCommissionMinor' in it));
});

test('S1-A3 asıl tutarlarda kuruş altı değer güvenli durur',()=>{
  for(const field of ['price','paidPrice','subMerchantPrice','subMerchantPayoutAmount'])
    assert.throws(()=>parseOne({[field]:'925.75400000'}),e=>e.code==='invalid_item_amount',field);
});

test('S1-A4 bozuk tutarlar hâlâ reddedilir',()=>{
  for(const bad of ['abc','-1.00','1,00','1e-8','0E-8',' 1.00','01.00','1.0000000000001'])
    for(const field of ['price','iyziCommissionRateAmount','blockageRateAmountMerchant'])
      assert.throws(()=>parseOne({[field]:bad}),e=>e.code==='invalid_item_amount',`${field}=${bad}`);
  assert.throws(()=>parseIyzicoItemTransactions({itemTransactions:[]}),e=>e.code==='invalid_item_transactions');
  assert.throws(()=>parseOne({paymentTransactionId:''}),e=>e.code==='invalid_item_transactions');
});

function fakeTransport(body){
  const calls=[];
  const reply=async(method,path,payload)=>{calls.push({method,path});return {httpStatus:200,body:body(payload),trust:'pinned_https_sandbox'};};
  return {calls,post:(p,b)=>reply('POST',p,b),put:(p,b)=>reply('PUT',p,b)};
}
function signedDetail(conversationId,items){
  const body={status:'success',locale:'tr',systemTime:1,conversationId,price:'1322.50000000',paidPrice:'1322.50000000',
    installment:1,paymentId:PAYMENT,fraudStatus:1,basketId:BASKET,currency:'TRY',itemTransactions:items,phase:'POST_AUTH',
    paymentStatus:'SUCCESS'};
  body.signature=computeIyzicoResponseSignature('retrieve',body,config.secretKey);
  return body;
}
const input=tag=>({operationId:`op-${tag}`,businessOperationKey:`bok-${tag}`,conversationId:`conv-${tag}`,paymentId:PAYMENT,
  basketId:BASKET,authorizationAmount:'1322.50',capturedAmount:'1322.50'});

test('S1-A5 item_retrieve: imzalı 8 ondalıklı yanıt verified; kuruş altı asıl tutar unknown/invalid_item_amount',async()=>{
  const ok=await new IyzicoMarketplaceAdapter(config,ON,new IyzicoMarketplaceClient(fakeTransport(p=>signedDetail(p.conversationId,[docItem()]))))
    .itemRetrieve(input('ok'));
  assert.equal(ok.outcome,'verified');assert.equal(ok.signatureVerified,true);assert.equal(ok.providerPhase,'POST_AUTH');
  assert.equal(ok.items[0].priceMinor,132250n);assert.equal(ok.items[0].subMerchantPriceMinor,0n);
  const bad=await new IyzicoMarketplaceAdapter(config,ON,new IyzicoMarketplaceClient(fakeTransport(p=>signedDetail(p.conversationId,
    [docItem({subMerchantPrice:'0.00100000'})])))).itemRetrieve(input('bad'));
  assert.equal(bad.outcome,'unknown');assert.equal(bad.errorCode,'invalid_item_amount');
  const shape=await new IyzicoMarketplaceAdapter(config,ON,new IyzicoMarketplaceClient(fakeTransport(p=>signedDetail(p.conversationId,
    [docItem({paymentTransactionId:null})])))).itemRetrieve(input('shape'));
  assert.equal(shape.outcome,'unknown');assert.equal(shape.errorCode,'invalid_item_transactions');
});
