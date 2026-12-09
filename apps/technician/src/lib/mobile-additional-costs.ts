import 'server-only';
import {adminSupabase} from './account-supabase';
import {readOwnJob} from './mobile-job';
import {createTechnicianAdditionalCost} from './stage10-server';
import {OperationError} from './operation-error';
import {mobileAccount,MobileError} from '../../../../src/lib/mobile-principal';
import {verifyMobilePassword} from '../../../../src/lib/mobile-password';
import {mobileMoneyMinor} from '../../../../src/lib/mobile-money';
import {t142CostView,type T142AdditionalCostState} from '../../../../src/lib/t142-additional-cost-state';
export async function additionalOperation<T>(operation:()=>Promise<T>){try{return await operation()}catch(error){if(error instanceof OperationError)throw new MobileError(error.status>=500?503:error.status,error.code);throw error}}
export async function readTechnicianCosts(jobId:string){
 const actor=mobileAccount();if(actor?.role!=='technician')throw new MobileError(403,'account_unavailable');await readOwnJob(jobId);
 const {data,error}=await adminSupabase().from('service_additional_cost_requests').select('id,service_request_id,requested_amount,reason,status,version,created_at,final_total,idempotency_key').eq('job_id',jobId).eq('technician_id',actor.id).order('created_at',{ascending:false}).limit(51);
 if(error)throw new MobileError(503,'additional_costs_unavailable');const rows=(data??[]).slice(0,50),ids=rows.map(row=>row.id);
 const finance=ids.length?await adminSupabase().from('t142_additional_cost_cases').select('id,additional_cost_id,state,decision,admin_deadline,action_amount,updated_at').in('additional_cost_id',ids):{data:[],error:null};
 if(finance.error)throw new MobileError(503,'additional_costs_unavailable');const byCost=new Map((finance.data??[]).map(row=>[row.additional_cost_id,t142CostView(row as T142AdditionalCostState)]));
 return {ownerId:actor.id,parentId:jobId,writeEnabled:process.env.T137_MOBILE_ADDITIONAL_COSTS_ENABLED==='true',truncated:(data??[]).length>50,items:rows.map(row=>({id:row.id,intentKey:row.idempotency_key,requestId:row.service_request_id,amountMinor:mobileMoneyMinor(row.requested_amount),reason:row.reason,status:row.status,version:row.version,createdAt:row.created_at,finalTotalMinor:row.final_total===null?null:mobileMoneyMinor(row.final_total),finance:byCost.get(row.id)??null}))};
}
export async function createTechnicianCost(jobId:string,form:FormData,signal:AbortSignal){
 const actor=mobileAccount();if(actor?.role!=='technician')throw new MobileError(403,'account_unavailable');
 const key=form.get('idempotencyKey'),reason=form.get('reason'),amount=form.get('amountMinor'),file=form.get('evidence'),password=form.get('currentPassword');
 if(typeof key!=='string'||!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(key)||typeof reason!=='string'||reason.trim().length<20||reason.trim().length>1000||typeof amount!=='string'||!/^[1-9][0-9]{0,8}$/.test(amount)||Number(amount)>100000000||file!==null&&!(file instanceof File))throw new MobileError(400,'invalid_additional_cost');
 const amountMinor=Number(amount),description=reason.trim();await readOwnJob(jobId);
 async function lookup(){const {data,error}=await adminSupabase().from('service_additional_cost_requests').select('id,job_id,requested_amount,reason').eq('technician_id',actor!.id).eq('idempotency_key',key).maybeSingle();if(error)throw new MobileError(503,'additional_costs_unavailable');if(data&&(data.job_id!==jobId||mobileMoneyMinor(data.requested_amount)!==amountMinor||data.reason!==description))throw new MobileError(409,'cost_intent_conflict');return data}
 if(await lookup())return readTechnicianCosts(jobId);
 if(file&&process.env.T137_MOBILE_STORAGE_ENABLED!=='true')throw new MobileError(503,'mobile_write_disabled');
 if(!await verifyMobilePassword(actor.id,password))throw new MobileError(403,'invalid_password');if(signal.aborted)throw new MobileError(503,'request_cancelled');
 try{await createTechnicianAdditionalCost({jobId,amount:amountMinor/100,reason:description,idempotencyKey:key,files:file?[file]:[]})}catch(error){if(!await lookup())throw error}
 if(!await lookup())throw new MobileError(503,'cost_creation_unconfirmed');return readTechnicianCosts(jobId);
}
