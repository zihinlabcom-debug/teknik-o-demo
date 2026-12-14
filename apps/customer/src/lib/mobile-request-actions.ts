import {adminSupabase} from './account-supabase';
import 'server-only';
import {customerT100State,customerT100Action} from './t100-server';
import {OperationError} from './operation-error';
import {T100Error} from '../../../../src/lib/t100-rpc';
import {verifyMobilePassword} from '../../../../src/lib/mobile-password';
import {mobileAccount,MobileError} from '../../../../src/lib/mobile-principal';
export async function mobileRequestOperation<T>(read:()=>Promise<T>){try{return await read()}catch(error){if(error instanceof T100Error||error instanceof OperationError)throw new MobileError(error.status>=500?503:error.status,error.code);throw error}}
export async function readOwnRequestActions(id:string){
 const actor=mobileAccount();if(actor?.role!=='customer')throw new MobileError(403,'account_unavailable');
 const state=await customerT100State(id);
 const {data:payment,error}=await adminSupabase().from('finance_payment_intents').select('provider,environment,status,currency').eq('customer_id',actor.id).eq('service_request_id',id).eq('purpose','initial').maybeSingle();
 if(error)throw new MobileError(503,'payments_unavailable');
 const lower=state.completion&&!state.completion.voided_at?await adminSupabase().from('t154_final_price_reports').select('final_amount').eq('service_request_id',id).eq('job_id',state.jobId).maybeSingle():null;
 if(lower?.error)throw new MobileError(503,'payments_unavailable');
 const currency=payment?.currency==='TRY'?'TRY':null;
 const simulation=payment?.provider==='fake'&&payment.environment==='sandbox'&&process.env.T100_SIMULATION_ONLY==='true';
 const sandbox=payment?.provider==='iyzico'&&payment.environment==='sandbox'&&process.env.T100_IYZICO_EXECUTION_ENABLED==='true'&&process.env.STAGE12_IYZICO_SANDBOX_ENABLED==='true';
 const financeReady=!!currency&&(simulation||sandbox);

 return {requestId:state.requestId,jobId:state.jobId,jobStatus:state.jobStatus,serverNow:state.serverNow,
 currency,financeReady,execution:simulation?'simulation':sandbox?'sandbox':'blocked',
 writeEnabled:process.env.T137_MOBILE_REQUEST_ACTIONS_ENABLED==='true',policy:state.policy,
 completion:state.completion?{finalAmount:lower?.data?.final_amount,version:state.completion.version,response:state.completion.response,deadline:state.completion.deadline,voided:state.completion.voided_at!==null}:null,
 reviewOpen:state.review?.status==='open',held:state.operationalHold===true,
 finalization:state.finalization?{action:state.finalization.action,state:state.finalization.state}:null};
}
export async function writeOwnRequestAction(id:string,raw:unknown,signal?:AbortSignal){
 if(!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(id))throw new MobileError(400,'invalid_request');
 const actor=mobileAccount();if(actor?.role!=='customer')throw new MobileError(403,'account_unavailable');
 if(!raw||typeof raw!=='object'||Array.isArray(raw))throw new MobileError(400,'invalid_action');
 const body=raw as Record<string,unknown>;let command:Record<string,unknown>;
 if(body.action==='cancel'){
  if(Object.keys(body).some(k=>!['action','version','reason','currentPassword'].includes(k))||typeof body.version!=='string'||body.version.length<1||body.version.length>128||typeof body.reason!=='string'||body.reason.trim().length<2||body.reason.trim().length>1000)throw new MobileError(400,'invalid_action');
  command={action:'cancel',version:body.version,reason:body.reason.trim()};
 }else if(body.action==='answer'){
  if(Object.keys(body).some(k=>!['action','jobId','reportVersion','answer','currentPassword'].includes(k))||typeof body.jobId!=='string'||!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(body.jobId)||typeof body.reportVersion!=='string'||body.reportVersion.length<1||body.reportVersion.length>128||(body.answer!=='yes'&&body.answer!=='no'))throw new MobileError(400,'invalid_action');
  command={action:'answer',jobId:body.jobId,reportVersion:body.reportVersion,answer:body.answer};
 }else if(body.action==='review'){
  if(Object.keys(body).some(k=>!['action','currentPassword'].includes(k)))throw new MobileError(400,'invalid_action');command={action:'review'};
 }else throw new MobileError(400,'invalid_action');
 const before=await readOwnRequestActions(id);if((command.action==='cancel'||command.action==='answer'&&command.answer==='yes')&&!before.financeReady)throw new MobileError(503,'financial_execution_unavailable');
 if(!await verifyMobilePassword(actor.id,body.currentPassword))throw new MobileError(403,'invalid_password');
 if(signal?.aborted)throw new MobileError(503,'request_cancelled');
 await customerT100Action(id,command);
 const state=await readOwnRequestActions(id);
 if(command.action==='cancel'&&state.finalization?.action!=='cancel')throw new MobileError(503,'action_unconfirmed');
 if(command.action==='review'&&!state.reviewOpen)throw new MobileError(503,'action_unconfirmed');
 if(command.action==='answer'&&state.completion?.response!==command.answer)throw new MobileError(503,'action_unconfirmed');
 return {state};
}
