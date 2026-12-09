import 'server-only';
import {adminSupabase} from './account-supabase';
import {customerRequestDetail} from './operation-server';
import {customerDecideAdditionalCost} from './stage10-server';
import {OperationError} from './operation-error';
import {mobileAccount,MobileError} from '../../../../src/lib/mobile-principal';
import {verifyMobilePassword} from '../../../../src/lib/mobile-password';
import {mobileMoneyMinor} from '../../../../src/lib/mobile-money';
import {t142CostView,type T142AdditionalCostState} from '../../../../src/lib/t142-additional-cost-state';
export async function additionalOperation<T>(operation:()=>Promise<T>){try{return await operation()}catch(error){if(error instanceof OperationError)throw new MobileError(error.status>=500?503:error.status,error.code);throw error}}
export async function readCustomerCosts(requestId:string){
 const actor=mobileAccount();if(actor?.role!=='customer')throw new MobileError(403,'account_unavailable');
 await customerRequestDetail(requestId);
 const {data,error}=await adminSupabase().from('service_additional_cost_requests').select('id,service_request_id,requested_amount,reason,status,version,created_at,final_total').eq('service_request_id',requestId).order('created_at',{ascending:false}).limit(51);
 if(error)throw new MobileError(503,'additional_costs_unavailable');const rows=(data??[]).slice(0,50),ids=rows.map(row=>row.id);
 const finance=ids.length?await adminSupabase().from('t142_additional_cost_cases').select('id,additional_cost_id,state,decision,admin_deadline,action_amount,updated_at').in('additional_cost_id',ids):{data:[],error:null};
 if(finance.error)throw new MobileError(503,'additional_costs_unavailable');const byCost=new Map((finance.data??[]).map(row=>[row.additional_cost_id,t142CostView(row as T142AdditionalCostState)]));
 return {ownerId:actor.id,parentId:requestId,writeEnabled:process.env.T137_MOBILE_ADDITIONAL_COSTS_ENABLED==='true',truncated:(data??[]).length>50,items:rows.map(row=>({id:row.id,requestId:row.service_request_id,amountMinor:mobileMoneyMinor(row.requested_amount),reason:row.reason,status:row.status,version:row.version,createdAt:row.created_at,finalTotalMinor:row.final_total===null?null:mobileMoneyMinor(row.final_total),finance:byCost.get(row.id)??null}))};
}
export async function decideCustomerCost(requestId:string,raw:unknown,signal:AbortSignal){
 if(!raw||typeof raw!=='object'||Array.isArray(raw))throw new MobileError(400,'invalid_cost_decision');const body=raw as Record<string,unknown>;
 if(Object.keys(body).some(key=>!['id','accept','version','currentPassword'].includes(key))||typeof body.id!=='string'||!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(body.id)||typeof body.accept!=='boolean'||!Number.isSafeInteger(body.version)||Number(body.version)<1)throw new MobileError(400,'invalid_cost_decision');
 const before=await readCustomerCosts(requestId),cost=before.items.find(row=>row.id===body.id);
 if(!cost||cost.status!=='pending_customer'||cost.version!==body.version)throw new MobileError(409,'cost_changed');
 if(!await verifyMobilePassword(before.ownerId,body.currentPassword))throw new MobileError(403,'invalid_password');if(signal.aborted)throw new MobileError(503,'request_cancelled');
 await customerDecideAdditionalCost(body.id,body.accept,Number(body.version));
 const saved=await readCustomerCosts(requestId),current=saved.items.find(row=>row.id===body.id);
 if(!current||current.status!==(body.accept?'customer_accepted':'customer_rejected')||current.version<=cost.version)throw new MobileError(503,'cost_decision_unconfirmed');return saved;
}
