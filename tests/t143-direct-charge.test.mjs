import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {canonicalTryAmount} from '../apps/customer/src/lib/finance/iyzico/iyzico-money.ts';
import {computeIyzicoResponseSignature} from '../apps/customer/src/lib/finance/iyzico/iyzico-response-signature.ts';
import {parseIyzicoSandboxConfig} from '../apps/customer/src/lib/finance/iyzico/iyzico-config-contract.ts';
import {IyzicoClient} from '../apps/customer/src/lib/finance/iyzico/iyzico-client.ts';
import {IyzicoSandboxAdapter} from '../apps/customer/src/lib/finance/iyzico/iyzico-adapter.ts';

const migration=readFileSync(new URL('../supabase/migrations/20261210113828_t143_direct_additional_charge.sql',import.meta.url),'utf8');
const server=readFileSync(new URL('../apps/customer/src/lib/finance/iyzico/iyzico-stage12-server.ts',import.meta.url),'utf8');
const action=readFileSync(new URL('../apps/customer/src/lib/finance/iyzico/iyzico-stage12-actions.ts',import.meta.url),'utf8');
const config=parseIyzicoSandboxConfig({IYZICO_SANDBOX_API_KEY:'sandbox-api-key-test',IYZICO_SANDBOX_SECRET_KEY:'sandbox-secret-key-test'});

test('T143 migration forbids additional PRE_AUTH and reserves one customer-authorized direct charge',()=>{
 assert.match(migration,/T143 additional PRE_AUTH is forbidden/);
 assert.match(migration,/p_operation<>'direct_charge'/);
 assert.match(migration,/p_job_id is not null/);
 assert.match(migration,/initial_intent\.quote_id=i\.quote_id/);
 assert.match(migration,/t143_additional_payment_authorities/);
 assert.match(migration,/T143 additional payment already reserved/);
 assert.match(migration,/p_payment_id is not null or p_payment_transaction_id is not null/);
 assert.match(server,/async directCharge\([\s\S]*intentId:string,customerId:string,payload:T143DirectChargePayload/);
 assert.match(server,/customer-authorized/);
 assert.match(action,/scope\.purpose==='additional'[\s\S]*server\.directCharge/);
});

test('T143 migration releases work only after two verified captures and preserves fail-closed recovery',()=>{
 assert.match(migration,/t143_initial_capture_verified/);
 assert.match(migration,/t143_direct_charge_verified/);
 assert.match(migration,/t143_case_ready/);
 assert.match(migration,/provider_phase='AUTH'/);
 assert.match(migration,/additional_payment_failed/);
 assert.match(migration,/additional_payment_unknown/);
 assert.match(migration,/awaiting_3ds/);
 assert.match(migration,/t143_initial_capture_refund_review/);
 assert.match(migration,/finance_assert_distribution_ready/);
 assert.match(migration,/revoke all on function public\.t143_authorize_additional_payment/);
 assert.match(migration,/grant execute on function public\.t143_authorize_additional_payment[\s\S]*to service_role/);
});

test('T143 adapter sends one signed AUTH direct payment to the non-3DS auth endpoint',async()=>{
 const amount=canonicalTryAmount('500');
 const input={operationId:'t143-direct-1',businessOperationKey:'t143:direct:1',conversationId:'t143-conversation-1',
  amount,currency:'TRY',basketId:'t143-basket',paymentCard:{cardHolderName:'TEST USER',cardNumber:'TEST-NOT-REAL',expireMonth:'12',expireYear:'2030',cvc:'000',registerCard:'0'},
  buyer:{id:'test',name:'Test',surname:'User',gsmNumber:'+900000000000',email:'test@example.invalid',identityNumber:'00000000000',lastLoginDate:'2026-12-10 10:00:00',registrationDate:'2026-12-10 09:00:00',registrationAddress:'Test only',ip:'127.0.0.1',city:'Istanbul',country:'Turkey'},
  shippingAddress:{contactName:'Test User',city:'Istanbul',country:'Turkey',address:'Test only'},billingAddress:{contactName:'Test User',city:'Istanbul',country:'Turkey',address:'Test only'},
  basketItems:[{id:'t143-basket',price:amount,name:'Additional service',category1:'Service',itemType:'VIRTUAL'}]};
 const response={status:'success',paymentId:'t143-payment',paymentTransactionId:'t143-item',itemTransactions:[{paymentTransactionId:'t143-item'}],currency:'TRY',basketId:'t143-basket',conversationId:input.conversationId,paidPrice:'500.00',price:'500.00',paymentStatus:'SUCCESS',fraudStatus:1,phase:'AUTH'};
 response.signature=computeIyzicoResponseSignature('direct_charge',response,config.secretKey);
 const requests=[];
 const transport={post:async(path,payload)=>{requests.push({path,payload});return {httpStatus:200,body:response,trust:'pinned_https_sandbox'}}};
 const result=await new IyzicoSandboxAdapter(config,new IyzicoClient(transport)).directCharge(input);
 assert.equal(result.outcome,'succeeded');
 assert.equal(result.signatureVerified,true);
 assert.equal(result.providerPhase,'AUTH');
 assert.deepEqual(requests.map(x=>x.path),['/payment/auth']);
 assert.equal(requests[0].payload.price,'500.00');
 assert.equal(requests[0].payload.paymentCard.registerCard,'0');
});
