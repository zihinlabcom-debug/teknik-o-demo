import 'server-only';
import {adminSupabase} from '@/lib/account-supabase';
import {canonicalTryAmount} from './iyzico-money';
import {
  assertIyzicoStage12Enabled,type IyzicoRuntimeStatus,type IyzicoStage12Scope,
} from './iyzico-stage12-contract';
import {
  SupabaseIyzicoOperationStore,type IyzicoOperationScope,type IyzicoRpcClient,
} from './supabase-iyzico-operation-store';
import type {AdditionalChargeTarget,Stage12MarketplaceBasketPorts} from './iyzico-marketplace-basket';
import {SupabaseSubmerchantRepository,type SubmerchantRpcClient} from '../marketplace/submerchant-repository';

type RpcResult=Readonly<{data:unknown;error:Readonly<{message?:string}>|null}>;
// T154 A4: minimal read-only table surface of the service_role client (one row by primary key).
type TableClient=Readonly<{from(table:string):{select(columns:string):{eq(column:string,value:unknown):{
  maybeSingle():PromiseLike<RpcResult>;
}}}}>;

function object(value:unknown):Record<string,unknown>{
  if(!value||typeof value!=='object'||Array.isArray(value))
    throw new Error('iyzico_stage12_invalid_database_response');
  return value as Record<string,unknown>;
}

function rpcClient():IyzicoRpcClient{
  return adminSupabase() as unknown as IyzicoRpcClient;
}

async function rpc(db:IyzicoRpcClient,name:string,args:Record<string,unknown>):Promise<unknown>{
  const {data,error}=await db.rpc(name,args) as RpcResult;
  if(error)throw new Error(`iyzico_stage12_${name}_failed`);
  return data;
}

export class IyzicoStage12Repository {
  constructor(private readonly db:IyzicoRpcClient=rpcClient()){}

  async reservedAmount(intent:string,job:string,operation:string,reservation:string){
    const amount=await rpc(this.db,'g3_capture_amount',{
      p_intent:intent,p_job:job,p_operation:operation,p_reservation:reservation,
    });
    if(typeof amount!=='string')throw new Error('reservation_missing');
    return canonicalTryAmount(amount);
  }

  async runtime():Promise<IyzicoRuntimeStatus>{
    const raw=object(await rpc(this.db,'finance_iyzico_integration_status',{}));
    if(typeof raw.enabled!=='boolean'||typeof raw.gateMode!=='string'||
        typeof raw.provider!=='string'||typeof raw.environment!=='string')
      throw new Error('iyzico_stage12_invalid_runtime_status');
    return Object.freeze({enabled:raw.enabled,gateMode:raw.gateMode,
      provider:raw.provider,environment:raw.environment});
  }

  async scope(intentId:string,customerId:string):Promise<IyzicoStage12Scope>{
    const raw=object(await rpc(this.db,'finance_iyzico_intent_context',{
      p_intent_id:intentId,p_customer_id:customerId,
    }));
    for(const field of ['intentId','serviceRequestId','customerId','quoteId','basketId','intentStatus'])
      if(typeof raw[field]!=='string')throw new Error('iyzico_stage12_invalid_intent_context');
    if(raw.currency!=='TRY'||typeof raw.amount!=='string')
      throw new Error('iyzico_stage12_invalid_intent_context');
    return Object.freeze({
      purpose:raw.purpose==='additional'?'additional':'initial',intentId:raw.intentId as string,serviceRequestId:raw.serviceRequestId as string,
      customerId:raw.customerId as string,quoteId:raw.quoteId as string,
      amount:canonicalTryAmount(raw.amount),currency:'TRY',basketId:raw.basketId as string,
      intentStatus:raw.intentStatus as string,
      ...(typeof raw.paymentId==='string'?{paymentId:raw.paymentId}:{}),
    });
  }

  store(scope:IyzicoStage12Scope,jobId?:string){
    const operationScope:IyzicoOperationScope={
      intentId:scope.intentId,serviceRequestId:scope.serviceRequestId,
      customerId:scope.customerId,...(jobId?{jobId}:{}),
    };
    return new SupabaseIyzicoOperationStore(this.db,operationScope);
  }

  async finalizationPartContext(partId:string,customerId:string){
    const raw=object(await rpc(this.db,'t103_part_context',{p_id:partId,p_customer_id:customerId}));
    if(typeof raw.amount!=='string'||typeof raw.jobId!=='string'||typeof raw.intentId!=='string'||typeof raw.key!=='string')throw new Error('t103_invalid_part_context');
    return {amount:raw.amount,jobId:raw.jobId,intentId:raw.intentId,key:raw.key};
  }

  async cancellationContext(finalizationId:string,customerId:string){
    const raw=object(await rpc(this.db,'t100_cancellation_capture_context',{p_id:finalizationId,p_customer_id:customerId}));
    if(typeof raw.amount!=='string'||typeof raw.jobId!=='string'||typeof raw.intentId!=='string')
      throw new Error('t100_invalid_cancellation_context');
    return {amount:raw.amount,jobId:raw.jobId,intentId:raw.intentId};
  }

  async apply(intentId:string,operationId:string):Promise<unknown>{
    return rpc(this.db,'finance_apply_iyzico_operation',{
      p_intent_id:intentId,p_operation_id:operationId,
    });
  }

  async release(serviceRequestId:string,operationId:string):Promise<unknown>{
    return rpc(this.db,'finance_release_iyzico_sandbox_request',{
      p_request_id:serviceRequestId,p_operation_id:operationId,
    });
  }

  async issue(scope:IyzicoStage12Scope,code:string):Promise<void>{
    await rpc(this.db,'finance_iyzico_mark_manual_review',{
      p_intent_id:scope.intentId,p_code:code,p_detail:{source:'iyzico_stage12_server'},
    });
  }

  async authorizeAdditionalPayment(intentId:string,customerId:string,operationId:string):Promise<void>{
    await rpc(this.db,'t143_authorize_additional_payment',{
      p_intent_id:intentId,p_customer_id:customerId,p_operation_id:operationId,
    });
  }

  async recordDirectChargeOutcome(intentId:string,operationId:string,outcome:string):Promise<void>{
    await rpc(this.db,'t143_record_direct_charge_outcome',{
      p_intent_id:intentId,p_operation_id:operationId,p_outcome:outcome,
    });
  }

  async closeReportedDecline(intentId:string,operationId:string,evidence:unknown):Promise<string>{
    const state=await rpc(this.db,'t154_close_reported_decline',{
      p_intent_id:intentId,p_operation_id:operationId,p_evidence:evidence,
    });
    if(state!=='report_declined')throw new Error('t154_report_decline_not_closed');
    return state;
  }

  async assertEnabled(env:Record<string,string|undefined>):Promise<void>{
    assertIyzicoStage12Enabled(env,await this.runtime());
  }

  /**
   * T154 A4: read-only facts for the marketplace basket. Called only when IYZICO_MARKETPLACE_ENABLED is on; the
   * standard path never reaches it. Sub-merchant rows come from the A3 service_role RPCs; no write happens here.
   */
  marketplaceBasketPorts(intentId:string):Stage12MarketplaceBasketPorts{
    const submerchants=new SupabaseSubmerchantRepository(this.db as unknown as SubmerchantRpcClient);
    const tables=this.db as unknown as TableClient;
    const row=async(table:string,columns:string,id:unknown):Promise<Record<string,unknown>|null>=>{
      const {data,error}=await tables.from(table).select(columns).eq('id',id).maybeSingle();
      if(error)throw new Error(`iyzico_stage12_${table}_read_failed`);
      return data===null||data===undefined?null:object(data);
    };
    const text=(value:unknown):string=>typeof value==='string'?value:'';
    return {
      merchantModel:async()=>(await row('finance_runtime_config','merchant_model',1))?.merchant_model,
      platformSubmerchant:environment=>submerchants.get(environment,'platform',null),
      additionalChargeTarget:async():Promise<AdditionalChargeTarget|null>=>{
        const intent=await row('finance_payment_intents','id,purpose,additional_cost_id',intentId);
        if(!intent||intent.purpose!=='additional'||typeof intent.additional_cost_id!=='string')return null;
        const cost=await row('service_additional_cost_requests','id,service_request_id,job_id,technician_id',intent.additional_cost_id);
        if(!cost||typeof cost.job_id!=='string')return null;
        const job=await row('service_jobs','id,service_request_id,technician_id,status',cost.job_id);
        if(!job)return null;
        // G12 F07: a G8 extra cost carries a 96/4 target; read-only, null for every other extra cost.
        const split=await rpc(this.db,'t154_extra_charge_split',{p_cost:text(cost.id)});
        const g8=split&&typeof split==='object'?split as Record<string,unknown>:null;
        if(g8&&!(Number.isSafeInteger(g8.target)&&Number.isSafeInteger(g8.sale)))throw new Error('iyzico_stage12_extra_split_invalid');
        return Object.freeze({costId:text(cost.id),serviceRequestId:text(cost.service_request_id),
          costTechnicianId:text(cost.technician_id),costJobId:text(cost.job_id),jobId:text(job.id),
          jobServiceRequestId:text(job.service_request_id),jobTechnicianId:text(job.technician_id),jobStatus:text(job.status),
          ...(g8?{g8TargetMinor:BigInt(g8.target as number),g8SaleMinor:BigInt(g8.sale as number)}:{})});
      },
      technicianEligibility:(environment,technicianId)=>submerchants.eligibility(environment,technicianId),
      technicianSubmerchant:(environment,technicianId)=>submerchants.get(environment,'technician',technicianId),
    };
  }
}
