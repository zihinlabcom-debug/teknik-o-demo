import type {SupabaseClient} from '@supabase/supabase-js';
import {parseIyzicoMarketplaceConfig,parseIyzicoSandboxConfig} from './iyzico-config-contract';
import {IyzicoHttpTransport} from './iyzico-transport';
import {IyzicoMarketplaceAdapter} from './iyzico-adapter';
import {IyzicoMarketplaceClient} from './iyzico-client';
import {resumedRefundWorker,reviewedRefundWorker} from './iyzico-reviewed-worker';
import {observeAmbiguousRefund,reconcileReviewedRefund,readShare,type Instruction,type Mark,type ReviewedPorts} from './iyzico-reviewed-refund';
import {matchRefundReport,readDualRefundReport,readRefundReport} from './iyzico-refund-report';

// The existing authenticated T100 tick takes at most one explicitly opted-in TEST decision.
// No arbitrary statement, actor, proof or target can be submitted from the HTTP request.
export async function runReviewedTick(db:SupabaseClient,env=process.env){
 if(env.NEXT_PUBLIC_SUPABASE_URL!=='https://ysbaycbflopdmzwfhhnc.supabase.co'||
   env.STAGE12_IYZICO_SANDBOX_ENABLED!=='true'||env.T100_IYZICO_EXECUTION_ENABLED!=='true'||
   env.IYZICO_MARKETPLACE_ENABLED!=='true'||env.T100_SIMULATION_ONLY==='true')return 'disabled';
 const config=parseIyzicoSandboxConfig(env);
 const probe=await db.rpc('t154_claim_dual_refund_probe');
 if(!probe.error&&probe.data){
  try{
   const {decisionId,...scope}=probe.data;
   const evidence=await readDualRefundReport(config,scope);
   const closed=await db.rpc('t154_close_reported_refund',{p_decision:decisionId,p_evidence:evidence});
   if(closed.error)throw Error('dual_refund_database_close');
   return closed.data;
  }catch(error){
   const message=error instanceof Error?error.message:'';
   console.warn('t154_dual_refund_unverified',/^[a-z][a-z0-9_]{0,63}$/.test(message)?message:'unverified');
  }
 }
 const next=await db.rpc('t154_review_step',{p_step:'next'});
 if(next.error)return 'unavailable';
 if(!next.data)return 'idle';
 const {decision,admin}=next.data;
 const marketplace=parseIyzicoMarketplaceConfig(env);
 const transport=new IyzicoHttpTransport(config,fetch,undefined,marketplace);
 const market=new IyzicoMarketplaceAdapter(config,marketplace,new IyzicoMarketplaceClient(transport));
 let instruction:Instruction|undefined;
 const step=async(p_step:string,p_input:Record<string,unknown>={})=>{
  const r=await db.rpc('t154_review_step',{p_step,p_admin:admin,p_decision:decision,p_input});
  if(r.error)throw Error('review_step_failed');
  return r.data;
 };
 // TEMPORARY T154 TEST probe (kalan işler §8). Pinned to one new synthetic Sandbox payment, a 300 TRY partial
 // refund, a fixed expiry and this Preview branch; never request-controlled. Removed after the recovery is verified.
 const faultProbe=(i:Instruction|undefined)=>env.VERCEL_ENV==='preview'&&
  env.VERCEL_GIT_COMMIT_REF==='codex/t112-native-mobile'&&
  config.baseUrl==='https://sandbox-api.iyzipay.com'&&
  Date.now()<Date.parse('2026-12-19T16:00:00Z')&&
  i?.intentId==='196c6c4f-73f4-416f-96fa-5b489cc0dac6'&&
  i.full===false&&i.priorMinor===0&&i.amountMinor===30000&&i.capturedMinor===132250&&i.approved===false;
 const port:ReviewedPorts['db']={async query(statement,args){
  if(statement.startsWith('select exists('))return {rows:[{enabled:await step('runtime')}]};
  if(statement.includes('t154_refund_instruction(')){
   instruction=await step('open',{writeAhead:true});
   return {rows:[{instruction}]};
  }
  if(statement.includes('t154_claim_reviewed('))return {rows:[{claim:await step('claim')}]};
  if(statement.includes('t154_apply_reviewed(')){
   const proof=JSON.parse(String(args[3]));
   // Lose the local receipt only after iyzico's signed success for this exact refund. No retry, no receipt is made up.
   if(faultProbe(instruction)&&proof.signatureVerified===true&&proof.outcome==='succeeded'&&proof.operationId===instruction?.operationId)
    throw Error('TEST_signed_reply_interrupted_before_apply');
   const input={token:args[1],proof:{provider:proof.provider,operation:proof.operation,operationId:proof.operationId,
    conversationId:proof.conversationId,signatureVerified:proof.signatureVerified,outcome:proof.outcome,
    paymentId:proof.paymentId,paymentTransactionId:proof.paymentTransactionId,money:proof.money}};
   try{await step('apply',input)}catch{await step('apply',input)} // only the signed DB receipt, never the provider call
   return {rows:[]};
  }
  if(statement.includes('g10_decline(')){
   const proof=JSON.parse(String(args[1]));
   await step('decline',{token:args[0],proof:{provider:proof.provider,operation:proof.operation,operationId:proof.operationId,
    signatureVerified:proof.signatureVerified,outcome:proof.outcome,errorCode:proof.errorCode}});
   return {rows:[]};
  }
  if(statement.includes('t154_book_refund('))return {rows:[{journal:await step('book',{
   operation:args[1],transfer:args[2],deduction:args[3],reference:args[4],remaining:args[5],item:instruction?.paymentTransactionId})}]};
  throw Error('unsupported_step');
 }};
 const mark:Mark=async(stage,input={})=>{await step('mark',{...input,stage});};
 const evidence:ReviewedPorts['evidence']=async(paymentTransactionId,operationId,phase)=>{
  const i=instruction;
  if(!i||i.approved||i.paymentTransactionId!==paymentTransactionId||operationId!==i.operationId||
    i.originalMinor===undefined||i.targetMinor===null)throw Error('transfer_review');
  const row=await readShare(i,market,'verify-'+phase);
  const historical=BigInt(i.originalMinor-i.priorMinor);
  if(phase==='after'&&i.full&&i.targetMinor===0&&row.subMerchantPriceMinor===historical&&row.subMerchantPayoutMinor===historical){
   // F05: a signed full refund does not move iyzico's item share. The local payout closes to zero; the provider's
   // historical share is tracked on its own and is never read as a transfer (transactionStatus 1 = not approved).
   await mark('observed',{providerState:'historical_share_open',share:String(historical)});
   return {paymentTransactionId,operationId,verified:true,transfer:'not_approved',reference:operationId+'-verify-'+phase,
    remainingShareMinor:0,sellerDeductionMinor:0};
  }
  const expected=BigInt(phase==='before'?i.originalMinor-i.priorMinor:i.targetMinor);
  // An additional deduction, missing allocation, approval or stale gross must stay on hold.
  if(row.subMerchantPriceMinor!==expected||row.subMerchantPayoutMinor!==expected)throw Error('allocation_review');
  return {paymentTransactionId,operationId,verified:true,transfer:'not_approved',reference:operationId+'-verify-'+phase,
   remainingShareMinor:Number(expected),sellerDeductionMinor:0};
 };
 const mode=next.data.mode;
 if(mode==='resume'){
  const resumed=await step('resume');
  instruction=resumed?.instruction;
  if(!instruction||resumed?.claim?.kind!=='claimed')return 'review';
  return (await resumedRefundWorker(port,config,transport,evidence,mark)(decision,instruction,resumed.claim.claimToken)).state;
 }
 if(mode==='ambiguous'||mode==='book'){
  const original:Instruction=await step('observe2');
  instruction=original;
  if(mode==='ambiguous'){
   const observed=(await observeAmbiguousRefund({market,mark},original)).state;
   // G12 F08: unsigned report evidence is recorded next to the lock. It never books, unlocks or resends.
   let report:Record<string,unknown>={state:'unreadable'};
   try{
    report={...matchRefundReport({paymentId:original.paymentId,paymentTransactionId:original.paymentTransactionId,
     operationId:original.operationId,amountMinor:original.amountMinor},await readRefundReport(config,original.paymentId))};
   }catch{/* A failed or incomplete read is not evidence either way. */}
   await db.rpc('t154_refund_report_evidence',{p_decision:decision,p_input:{...report,operationId:original.operationId}});
   return observed;
  }
  return (await reconcileReviewedRefund(original,{db:port,evidence},'not_approved')).state;
 }
 if(next.data.recover===true){
  const original:Instruction=await step('observe');
  instruction=original;
  // A detail response alone never proves a customer refund. Booking also requires
  // the signed matching refund operation and applied customer ledger in PostgreSQL.
  return (await reconcileReviewedRefund(original,{db:port,evidence},'not_approved')).state;
 }
 const run=reviewedRefundWorker(port,config,transport,evidence,mark);
 return (await run({id:admin,role:'admin'},decision,'127.0.0.1')).state;
}
