import 'server-only';
import {createHash} from 'node:crypto';
import {adminSupabase} from './account-supabase';
import {createCustomerServiceRequest} from './operation-server';
import {decodeConversationState} from './service-conversation';
import {acceptedMaximumPrice} from './service-request-accepted-price';
import {OperationError} from './operation-error';
import {mobileAccount,MobileError} from '../../../../src/lib/mobile-principal';
import {readOwnMobileAddresses} from '../../../../src/lib/mobile-profile-reader';
import {mobileMoneyMinor} from '../../../../src/lib/mobile-money';
function ownConversation(raw:unknown){
 const actor=mobileAccount();if(actor?.role!=='customer')throw new MobileError(403,'account_unavailable');
 if(typeof raw!=='string'||!raw.trim().startsWith('service.')||raw.length>250000)throw new MobileError(400,'invalid_conversation');const token=raw.trim();
 let state;try{state=decodeConversationState(token)}catch{throw new MobileError(400,'invalid_conversation')}
 if(!state||state.customerId!==actor.id)throw new MobileError(403,'conversation_unavailable');return {actor,token,state,key:'conversation:'+createHash('sha256').update(token).digest('hex')};
}
async function lookupCreation(rawToken:unknown){
 const {actor,key}=ownConversation(rawToken),db=adminSupabase();
 const {data:request,error}=await db.from('service_requests').select('id,status,address_id,requested_service_mode,requested_service_date').eq('customer_id',actor.id).eq('request_key',key).maybeSingle();
 if(error)throw new MobileError(503,'request_unavailable');if(!request)return null;
 const {data:payment,error:paymentError}=await db.from('finance_payment_intents').select('id,provider,environment,status,currency,amount').eq('customer_id',actor.id).eq('service_request_id',request.id).eq('purpose','initial').maybeSingle();
 if(paymentError||!payment||payment.environment!=='sandbox'||payment.currency!=='TRY'||!['fake','iyzico'].includes(payment.provider))throw new MobileError(503,'request_payment_unconfirmed');
 return {request,payment,receipt:{found:true as const,id:request.id,requestStatus:request.status,paymentIntentId:payment.id,paymentStatus:payment.status,provider:payment.provider,environment:'sandbox' as const,currency:'TRY' as const,amountMinor:mobileMoneyMinor(payment.amount)}};
}
export async function readOwnCreation(raw:unknown){
 if(!raw||typeof raw!=='object'||Array.isArray(raw)||Object.keys(raw).some(k=>k!=='conversationToken')||!('conversationToken' in raw))throw new MobileError(400,'invalid_lookup');
 const found=await lookupCreation(raw.conversationToken);return found?found.receipt:{found:false};
}
export async function createOwnMobileRequest(raw:unknown,signal?:AbortSignal){
 if(!raw||typeof raw!=='object'||Array.isArray(raw))throw new MobileError(400,'invalid_request');const body=raw as Record<string,unknown>;
 if(Object.keys(body).some(k=>!['conversationToken','requestedServiceMode','requestedServiceDate','acceptedTotalMinor','addressId'].includes(k))||typeof body.addressId!=='string'||!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(body.addressId)||!Number.isSafeInteger(body.acceptedTotalMinor)||Number(body.acceptedTotalMinor)<=0||(body.requestedServiceMode!=='immediate'&&body.requestedServiceMode!=='scheduled')||!(body.requestedServiceDate===null||typeof body.requestedServiceDate==='string'))throw new MobileError(400,'invalid_request');
 const {token,state}=ownConversation(body.conversationToken),price=acceptedMaximumPrice(state);
 if(!price||Math.round(price.totalAmount*100)!==body.acceptedTotalMinor)throw new MobileError(409,'price_changed');
 const confirm=(found:NonNullable<Awaited<ReturnType<typeof lookupCreation>>>)=>{if(found.request.address_id!==body.addressId||found.request.requested_service_mode!==body.requestedServiceMode||(found.request.requested_service_date??null)!==body.requestedServiceDate||found.receipt.amountMinor!==body.acceptedTotalMinor)throw new MobileError(409,'request_selection_changed');return found.receipt};
 const prior=await lookupCreation(token);if(prior)return confirm(prior);
 const addresses=await readOwnMobileAddresses(),address=addresses.find(row=>row.id===body.addressId);if(!address)throw new MobileError(409,'address_changed');
 if(signal?.aborted)throw new MobileError(503,'request_cancelled');
 try{await createCustomerServiceRequest({conversationToken:token,requestedServiceMode:body.requestedServiceMode,requestedServiceDate:body.requestedServiceDate,selectedAddressId:body.addressId,expectedAddressId:body.addressId})}
 catch(error){
  if(error instanceof OperationError)throw new MobileError(error.status>=500?503:error.status,error.code);
  if(error&&typeof error==='object'&&(('status'in error&&typeof error.status==='number'&&error.status>=400&&error.status<=599)||('code'in error&&typeof error.code==='string'&&error.code.trim().length>0)))throw error;
  const saved=await lookupCreation(token);if(saved)return confirm(saved);throw error;
 }
 const saved=await lookupCreation(token);if(!saved)throw new MobileError(503,'request_write_unconfirmed');return confirm(saved);
}
