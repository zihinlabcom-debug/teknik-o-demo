import 'server-only';
import {adminSupabase} from './account-supabase';
import {authorizeAndReleaseFakePayment} from './finance/sandbox-finance-server';
import {assertSandboxEnabled,FinanceInputError} from './finance/sandbox-contract';
import {OperationError} from './operation-error';
import {mobileAccount,MobileError} from '../../../../src/lib/mobile-principal';
import {verifyMobilePassword} from '../../../../src/lib/mobile-password';
import {mobileMoneyMinor} from '../../../../src/lib/mobile-money';
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
function executable(){
 if(process.env.T137_MOBILE_FINANCE_ENABLED!=='true'||process.env.T100_SIMULATION_ONLY!=='true'||process.env.NEXT_PUBLIC_SUPABASE_URL!=='https://ysbaycbflopdmzwfhhnc.supabase.co')return false;
 try{assertSandboxEnabled(process.env);return true}catch{return false}
}
export async function readOwnSandboxPayment(requestId:string){
 const actor=mobileAccount();if(actor?.role!=='customer'||actor.is_test!==true)throw new MobileError(403,'account_unavailable');if(!uuid.test(requestId))throw new MobileError(400,'invalid_request');
 const db=adminSupabase();const {data:request,error:requestError}=await db.from('service_requests').select('id,finance_gate_required').eq('id',requestId).eq('customer_id',actor.id).maybeSingle();
 if(requestError)throw new MobileError(503,'payment_unavailable');if(!request)throw new MobileError(404,'payment_not_found');
 const {data:payment,error}=await db.from('finance_payment_intents').select('id,provider,environment,status,currency,amount,authorized_amount,captured_amount,refunded_amount').eq('service_request_id',requestId).eq('customer_id',actor.id).eq('purpose','initial').eq('environment','sandbox').maybeSingle();
 if(error)throw new MobileError(503,'payment_unavailable');if(!payment)throw new MobileError(404,'payment_not_found');
 if(!uuid.test(payment.id)||!['fake','iyzico'].includes(payment.provider)||payment.environment!=='sandbox'||payment.currency!=='TRY'||!['pending_authorization','authorization_failed','authorized','capture_failed','captured','voided','partially_refunded','refunded','cancelled','requires_review'].includes(payment.status))throw new MobileError(503,'payment_unavailable');
 return {ownerId:actor.id,requestId,intentId:payment.id,provider:payment.provider,environment:'sandbox' as const,currency:'TRY' as const,status:payment.status,amountMinor:mobileMoneyMinor(payment.amount),authorizedMinor:mobileMoneyMinor(payment.authorized_amount),capturedMinor:mobileMoneyMinor(payment.captured_amount),refundedMinor:mobileMoneyMinor(payment.refunded_amount),canDecide:executable()&&request.finance_gate_required===true&&payment.provider==='fake'&&['pending_authorization','authorization_failed'].includes(payment.status)};
}
export async function decideOwnSandboxPayment(requestId:string,raw:unknown,signal:AbortSignal){
 if(!raw||typeof raw!=='object'||Array.isArray(raw)||Object.keys(raw).length!==2||Object.keys(raw).some(k=>!['approve','currentPassword'].includes(k))||!('approve'in raw)||typeof raw.approve!=='boolean'||!('currentPassword'in raw))throw new MobileError(400,'invalid_payment_decision');
 const before=await readOwnSandboxPayment(requestId);if(!before.canDecide)throw new MobileError(503,'sandbox_payment_disabled');
 if(signal.aborted)throw new MobileError(503,'request_cancelled');if(!await verifyMobilePassword(before.ownerId,raw.currentPassword))throw new MobileError(403,'invalid_password');if(signal.aborted)throw new MobileError(503,'request_cancelled');
 // Exactly the existing web key, shared across mobile/web and explicit retries.
 const key='stage12-'+(raw.approve?'approve':'decline')+'-'+before.intentId;
 try{
  const result=await authorizeAndReleaseFakePayment({intentId:before.intentId,idempotencyKey:key,approve:raw.approve});
  if(result.intentId!==before.intentId||!['authorized','authorization_failed','requires_review'].includes(result.paymentStatus)||typeof result.distributionStarted!=='boolean'||typeof result.reconciliationRequired!=='boolean'||result.distributionStarted&&(result.paymentStatus!=='authorized'||result.reconciliationRequired))throw new MobileError(503,'payment_result_unconfirmed');
  const payment=await readOwnSandboxPayment(requestId);if(payment.intentId!==before.intentId||payment.status!==result.paymentStatus)throw new MobileError(503,'payment_result_unconfirmed');
  return {payment,outcome:{intentId:result.intentId,paymentStatus:result.paymentStatus,distributionStarted:result.distributionStarted,reconciliationRequired:result.reconciliationRequired}};
 }catch(error){if(error instanceof FinanceInputError)throw new MobileError(error.statusCode>=500?503:error.statusCode,error.code);if(error instanceof OperationError)throw new MobileError(error.status>=500?503:error.status,error.code);throw error}
}
