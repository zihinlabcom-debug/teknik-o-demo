import 'server-only';
import type {SupabaseClient} from '@supabase/supabase-js';
import {t100Rpc,type T100Db} from './t100-rpc';
import {processT100Finalization,processT103Finalization,processT142AdditionalFinanceAction} from './t100-finance-server';
import {createIyzicoStage12Server} from '../../apps/customer/src/lib/finance/iyzico/iyzico-stage12-factory';
import {parseIyzicoSandboxConfig} from '../../apps/customer/src/lib/finance/iyzico/iyzico-config-contract';
import {readCancelReport} from '../../apps/customer/src/lib/finance/iyzico/iyzico-cancel-report';
export type T100ProcessingOutcome={state:string;code?:string};
function outcome(value:unknown):T100ProcessingOutcome{if(typeof value==='string')return {state:value};if(value&&typeof value==='object'&&typeof (value as T100ProcessingOutcome).state==='string')return value as T100ProcessingOutcome;throw new Error('processing_failed');}
export async function processRequestFinalization(db:SupabaseClient,requestId:string):Promise<T100ProcessingOutcome>{
 const {data:row,error}=await db.from('t100_finalizations').select('id,intent_id,state,action,multi_payment').eq('service_request_id',requestId).maybeSingle();
 if(error)throw new Error('database_unavailable');if(!row)return {state:'not_found'};if(row.state!=='pending')return {state:String(row.state)};
 // No compatibility settlement for old unfunded requests. New creation is guarded atomically.
 if(!row.intent_id)return {state:'blocked',code:'payment_intent_required'};
 const {data:intent,error:intentError}=await db.from('finance_payment_intents').select('provider,status').eq('id',row.intent_id).maybeSingle();
 if(intentError)throw new Error('database_unavailable');if(!intent)return {state:'blocked',code:'payment_intent_required'};
 if(['pending_authorization','authorization_failed'].includes(intent.status)){
  if(row.action==='distribute')return {state:'blocked',code:'provider_state_unavailable'};
  return outcome(await t100Rpc(db as unknown as T100Db,'t100_finalize_unstarted_authorization',{p_id:row.id}));
 }
 if(row.multi_payment)return outcome(await processT103Finalization(db as unknown as T100Db,String(row.id),String(intent.provider)));
 return outcome(await processT100Finalization(db as unknown as T100Db,String(row.id),String(intent.provider)));
}
export async function runT100Tick(db:SupabaseClient,deadline=Infinity,batchTest=false){
 const rpc=db as unknown as T100Db;
 let queue:unknown,additionalQueueValue:unknown;
 if(batchTest){
  const prepared=await t100Rpc(rpc,'t154_prepare_test_tick',{}) as {main:unknown;additional:unknown};
  queue=prepared.main;
  additionalQueueValue=prepared.additional;
 }else{
  await t100Rpc(rpc,'t100_expire_finance_reservations',{});
  await t100Rpc(rpc,'t142_expire_additional_finance_reservations',{});
  await t100Rpc(rpc,'t142_additional_review_tick',{p_limit:50});
  await t100Rpc(rpc,'t142_reconcile_additional_finance_actions',{});
  await t100Rpc(rpc,'t100_completion_tick',{p_limit:50});
  queue=await t100Rpc(rpc,'t100_pending_finance_queue',{p_limit:50});
  additionalQueueValue=await t100Rpc(rpc,'t142_pending_additional_finance_queue',{p_limit:50});
 }
 if(!Array.isArray(queue))throw new Error('t100_queue_read_failed');
  // `0` is retained only for older isolated RPC test doubles; a real missing RPC throws above.
  const additionalQueue=!batchTest&&additionalQueueValue===0?[]:additionalQueueValue;
  if(!Array.isArray(additionalQueue))throw new Error('t142_queue_read_failed');
  const result={checked:queue.length,additionalChecked:additionalQueue.length,verified:0,pending:0,unknown:0,blocked:0,failed:0,executionDisabled:0,errors:0,deferred:0,unresolved:0};
 for(const row of queue){if(Date.now()>=deadline)break;let code:string|null=null;
  try{const value=await processRequestFinalization(db,String(row.service_request_id));
   if(value.state==='verified')result.verified++;else if(value.state==='unknown')result.unknown++;else if(value.state==='failed')result.failed++;else if(value.state==='blocked'){result.blocked++;code=value.code??'provider_state_unavailable';}else if(value.state==='execution_disabled'){result.executionDisabled++;code='execution_disabled';}else result.pending++;
  }catch{result.errors++;code='processing_failed';}
  if(code){try{await t100Rpc(rpc,'t100_defer_finalization',{p_id:row.id,p_code:code});result.deferred++;}catch{result.errors++;}}
 }
  for(const row of additionalQueue){
   if(Date.now()>=deadline)break;
   try{
    const value=await processT142AdditionalFinanceAction(rpc,String(row.id),String(row.provider));
    if(value.state==='execution_disabled')result.executionDisabled++;
    else if(value.state==='unknown')result.unknown++;
    else if(value.state==='requires_review')result.blocked++;
    else if(['awaiting_additional_authorization','resolved_customer_favour','resolved_partial_capture'].includes(value.state))result.verified++;
    else result.pending++;
   }catch{result.errors++;}
  }
  let cancelProbes=0,cancelReportsClosed=0;
  if(batchTest&&Date.now()<deadline){
   const probes=await t100Rpc(rpc,'t154_claim_unknown_cancels',{p_limit:1});
   if(!Array.isArray(probes))throw new Error('t154_cancel_probe_queue_failed');
   for(const probe of probes){
    try{
     const p=probe as {id:string;intentId:string;customerId:string;operationId:string};
     const observed=await createIyzicoStage12Server().observeUnknownCancel(p.intentId,p.customerId,p.operationId);
     const evidence=observed.result;
     await t100Rpc(rpc,'t154_record_cancel_observation',{
      p_id:p.id,p_probe:evidence.operationId,p_outcome:evidence.outcome,
      p_phase:evidence.providerPhase??null,p_signed:evidence.signatureVerified===true,
      p_error:evidence.errorCode??null,
     });
     cancelProbes++;
     // A signed detail result can still say PRE_AUTH after a successful cancel.
     // Independently match the unsigned transaction detail and every daily page.
     // A missing or contradictory report leaves the original unknown lock intact.
     let reportStage='operation';
     try{
      const {data:original,error}=await db.from('finance_iyzico_operations')
       .select('payment_id,conversation_id,amount,currency,service_request_id')
       .eq('intent_id',p.intentId).eq('operation_id',p.operationId).maybeSingle();
      if(error||!original)throw Error('cancel_operation_unavailable');
      const {data:authorization,error:authorizationError}=await db.from('finance_iyzico_operations')
       .select('conversation_id,payment_id,amount,signature_verified')
       .eq('intent_id',p.intentId).eq('operation','authorize').eq('state','succeeded').maybeSingle();
      if(authorizationError||!authorization||authorization.signature_verified!==true||
       authorization.payment_id!==original.payment_id||Number(authorization.amount)!==Number(original.amount))
       throw Error('cancel_authorization_unavailable');
      reportStage='provider_report';
      const evidence=await readCancelReport({paymentId:String(original.payment_id),
       requestId:String(original.service_request_id),authorizationConversationId:String(authorization.conversation_id),
       conversationId:String(original.conversation_id),
       amountMinor:Math.round(Number(original.amount)*100),currency:original.currency},
       parseIyzicoSandboxConfig(process.env));
      reportStage='database_close';
      const state=await t100Rpc(rpc,'t154_close_reported_cancel',{p_finalization:p.id,p_evidence:evidence});
      if(state==='verified')cancelReportsClosed++;
     }catch(error){
      // No report proof means no financial closure or second cancel. Keep only a
      // bounded diagnostic code in runtime logs; never log a provider payload.
      const message=error instanceof Error?error.message:'';
      const code=/^[a-z][a-z0-9_]{0,63}$/.test(message)?message:'unverified';
      console.warn('t154_cancel_report_unverified',{stage:reportStage,code});
     }
    }catch{result.errors++;}
   }
  }
  result.unresolved=result.checked+result.additionalChecked-result.verified;
  return {...result,cancelProbes,cancelReportsClosed};
}
