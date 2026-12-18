import type {IyzicoSandboxAdapter} from './iyzico-adapter';
import type {PayoutProviderPort} from '../marketplace/payout-service';
import {canonicalTryAmount} from './iyzico-money';

type Transfer='transferred'|'confirmed_unpaid'|'not_approved';
export type Instruction={
 refundKey:string;intentId:string;customerId:string;operationId:string;amountMinor:number;
 paymentId:string;paymentTransactionId:string;approved:boolean;priorMinor:number;originalMinor?:number;
 targetMinor:number|null;full:boolean;targetKey:string;basketId:string;capturedMinor:number;authorizedMinor:number;
};
type Evidence={
 verified:boolean;paymentTransactionId:string;transfer:Transfer|'unknown';reference:string;
 operationId:string;sellerDeductionMinor?:number;remainingShareMinor?:number;
};
type Database={query:(sql:string,params:unknown[])=>Promise<{rows:Record<string,unknown>[]}>};
/** T154 G10 F02: committed write-ahead progress. 'dispatching' is the only gate in front of a provider refund. */
export type Mark=(stage:'share_updating'|'share_confirmed'|'dispatching'|'provider_answered'|'observed'|'review'|'restored',
 input?:Record<string,unknown>)=>Promise<void>;
export type ReviewedPorts={
 mark?:Mark;
 db:Database;provider:Pick<IyzicoSandboxAdapter,'refund'>;market:Pick<PayoutProviderPort,'itemUpdate'|'itemRetrieve'>;
 // A payment approval or an unsigned settlement file never satisfies this interface.
 evidence:(item:string,operation:string,phase:'before'|'after')=>Promise<Evidence>;
};
type Ports=ReviewedPorts;

function amount(minor:number){
 if(!Number.isSafeInteger(minor)||minor<=0)throw Error('invalid_minor');
 return canonicalTryAmount((minor/100).toFixed(2));
}
function keys(i:Instruction,step:string){
 const key=i.operationId+'-'+step;
 return {operationId:key,conversationId:key,businessOperationKey:key};
}
export async function readShare(i:Instruction,market:Ports['market'],step:string){
 const request=keys(i,step);
 const r=await market.itemRetrieve({...request,paymentId:i.paymentId,basketId:i.basketId,
  authorizationAmount:amount(i.authorizedMinor),capturedAmount:amount(i.capturedMinor)});
 const items=r.items?.filter(x=>x.paymentTransactionId===i.paymentTransactionId);
 if(r.operation!=='item_retrieve'||r.operationId!==request.operationId||r.outcome!=='verified'||r.signatureVerified!==true||
    r.paymentId!==i.paymentId||items?.length!==1||items[0].subMerchantKey!==i.targetKey||
    items[0].transactionStatus!==1||items[0].paidPriceMinor!==BigInt(i.capturedMinor))throw Error('item_unverified');
 return items[0];
}
async function prepareShare(i:Instruction,market:Ports['market'],mark?:Mark){
 if(!i.targetKey||!i.basketId||i.targetMinor===null||i.targetMinor<0||(i.priorMinor!==0&&i.originalMinor===undefined))throw Error('manual_allocation_required');
 const target=BigInt(i.targetMinor);
 const matches=(item:Awaited<ReturnType<typeof readShare>>)=>item.subMerchantPriceMinor===target&&item.subMerchantPayoutMinor===target;
 const current=await readShare(i,market,'before');
 const before=String(current.subMerchantPriceMinor);
 if(matches(current)){await mark?.('share_confirmed',{share:String(target),before});return;}
 if(i.approved||current.subMerchantPriceMinor!==target+BigInt(i.amountMinor)||current.subMerchantPayoutMinor!==current.subMerchantPriceMinor)throw Error('unexpected_share');
 if(target===BigInt(0))return; // No speculative zero-price mutation. Require exact post-refund evidence.
 await mark?.('share_updating',{before});
 const update=keys(i,'update');
 const response=await market.itemUpdate({...update,paymentTransactionId:i.paymentTransactionId,subMerchantKey:i.targetKey,subMerchantPrice:amount(i.targetMinor)});
 // The lock reason keeps the provider's own answer (code only, no payload) for the recovery view.
 if(response.operationId!==update.operationId||response.paymentTransactionId!==i.paymentTransactionId||response.outcome!=='accepted_unverified')
  throw Error(('update_refused:'+response.outcome+':'+String(response.errorCode??'')).replace(/[^\w:.-]/g,'').slice(0,64));
 const confirmed=await readShare(i,market,'confirm');
 if(!matches(confirmed))throw Error(('update_unverified:'+confirmed.subMerchantPriceMinor+'/'+confirmed.subMerchantPayoutMinor).slice(0,64));
 await mark?.('share_confirmed',{share:String(target),before});
}
const review={state:'review'} as const;

// Server-only composition. The claim is committed before any external effect.
// The client is a dedicated, autocommit worker connection, never a browser client.
export async function executeReviewedRefund(actor:{id:string;role:string},decisionId:string,ip:string,port:Ports){
 if(actor.role!=='admin')throw Error('forbidden');
 try{
  const {rows}=await port.db.query('select t100_private.t154_refund_instruction($1,$2) instruction',[actor.id,decisionId]);
  const i=rows[0]?.instruction as Instruction;
  if(!i||i.refundKey!==decisionId||!i.paymentTransactionId||!i.paymentId||!i.operationId)return review;
  amount(i.amountMinor);
  // A full decision covers only the unrefunded balance. Never promote a partial decision.
  if(!Number.isSafeInteger(i.capturedMinor)||!Number.isSafeInteger(i.priorMinor)||
     i.priorMinor<0||i.priorMinor>=i.capturedMinor)return review;
  const remaining=i.capturedMinor-i.priorMinor;
  if(i.amountMinor>remaining||i.full!==(i.amountMinor===remaining))return review;
  if(!i.full&&i.originalMinor!==undefined&&(!Number.isSafeInteger(i.originalMinor)||i.amountMinor>i.originalMinor-i.priorMinor||
    i.targetMinor!==i.originalMinor-i.priorMinor-i.amountMinor))return review;
  const before=await port.evidence(i.paymentTransactionId,i.operationId,'before');
  if(!validEvidence(i,before)||before.transfer==='unknown'||i.approved===(before.transfer==='not_approved'))return review;
  const claim=(await port.db.query('select t100_private.t154_claim_reviewed($1,$2) claim',[actor.id,decisionId])).rows[0]?.claim as {kind:string;claimToken:string};
  if(claim?.kind!=='claimed'||!claim.claimToken)return review;
  // This committed, non-replayable claim also owns any preceding item mutation.
  if(before.transfer!=='transferred'&&!i.full)await prepareShare(i,port.market,port.mark);
  return await dispatchRefund(i,decisionId,claim.claimToken,ip,port,before.transfer);
 }catch(error){
  // F03: a stop after the claim is recorded with its reason; the committed stage decides what may follow.
  await port.mark?.('review',{reason:error instanceof Error?error.message.slice(0,64):'execute_review'}).catch(()=>undefined);
  return review;
 }
}
function checkInstruction(i:Instruction){
 if(!Number.isSafeInteger(i.capturedMinor)||!Number.isSafeInteger(i.priorMinor)||i.priorMinor<0||i.priorMinor>=i.capturedMinor)return false;
 const remaining=i.capturedMinor-i.priorMinor;
 if(i.amountMinor>remaining||i.full!==(i.amountMinor===remaining))return false;
 return i.full||(i.originalMinor!==undefined&&Number.isSafeInteger(i.originalMinor)&&i.amountMinor<=i.originalMinor-i.priorMinor&&
  i.targetMinor===i.originalMinor-i.priorMinor-i.amountMinor);
}
// One provider call per decision: the committed 'dispatching' mark is refused for a second caller.
async function dispatchRefund(i:Instruction,decisionId:string,token:string,ip:string,port:Ports,transfer:Transfer){
 const payment=amount(i.amountMinor);
 await port.mark?.('dispatching');
 const r=await port.provider.refund({operationId:i.operationId,conversationId:i.operationId,businessOperationKey:'refund:'+decisionId,
   paymentId:i.paymentId,paymentTransactionId:i.paymentTransactionId,amount:payment,currency:'TRY',ip,reason:'BUYER_REQUEST'});
 const answered=(reason:string)=>port.mark?.('provider_answered',{outcome:r.outcome,reason}).catch(()=>undefined);
 if(r.signatureVerified!==true||r.operation!=='refund'||r.operationId!==i.operationId||r.provider!=='iyzico'){
  await answered(r.errorCode??'provider_result_unverified');return review;
 }
 if(r.outcome==='declined'){
  if(!port.mark)return {state:'declined'} as const;
  await port.db.query('select t100_private.g10_decline($1,$2)',[token,JSON.stringify(r)]);
  return await restoreShare(i,port);
 }
 if(r.outcome!=='succeeded'||r.paymentId!==i.paymentId||r.paymentTransactionId!==i.paymentTransactionId||
    r.money.currency!=='TRY'||r.money.amount!==payment||r.conversationId!==i.operationId){
  await answered('provider_result_mismatch');return review;
 }
 await port.db.query('select t100_private.t154_apply_reviewed($1,$2,$3,$4)',[decisionId,token,i.operationId,JSON.stringify(r)]);
 return await reconcileReviewedRefund(i,port,transfer);
}
// F02 case 5: after a signed decline the reduced provider share goes back to the pre-decision value.
async function restoreShare(i:Instruction,port:Ports){
 if(i.full||i.originalMinor===undefined||i.targetMinor===null)return {state:'declined'} as const;
 const original=BigInt(i.originalMinor-i.priorMinor);
 try{
  const current=await readShare(i,port.market,'restore-read');
  if(current.subMerchantPriceMinor!==original||current.subMerchantPayoutMinor!==original){
   if(current.subMerchantPriceMinor!==BigInt(i.targetMinor))throw Error('declined_share_unknown');
   const update=keys(i,'restore');
   const response=await port.market.itemUpdate({...update,paymentTransactionId:i.paymentTransactionId,subMerchantKey:i.targetKey,subMerchantPrice:amount(Number(original))});
   const back=await readShare(i,port.market,'restore-confirm');
   if(response.outcome!=='accepted_unverified'||back.subMerchantPriceMinor!==original||back.subMerchantPayoutMinor!==original)throw Error('restore_unverified');
  }
  await port.mark?.('restored',{share:String(original)});
  return {state:'declined'} as const;
 }catch(error){
  await port.mark?.('review',{reason:error instanceof Error?error.message.slice(0,64):'restore_review'}).catch(()=>undefined);
  return review;
 }
}
/**
 * F02 cases 1 and 2: continue a decision whose refund was provably never dispatched (no committed 'dispatching'
 * mark). The signed item decides between "share not yet reduced" and "share already reduced"; anything else waits
 * for review. The database hands out the existing claim only under these conditions.
 */
export async function resumeReviewedRefund(decisionId:string,ip:string,port:Ports,i:Instruction,token:string){
 try{
  if(!port.mark||!i||i.refundKey!==decisionId||!i.paymentTransactionId||!i.paymentId||!i.operationId||!token||!checkInstruction(i))return review;
  const current=await readShare(i,port.market,'resume');
  const original=BigInt((i.originalMinor??-1)-i.priorMinor);
  if(i.full){
   if(current.subMerchantPriceMinor!==original)throw Error('unexpected_share');
  }else if(i.targetMinor!==null&&current.subMerchantPriceMinor===BigInt(i.targetMinor)&&current.subMerchantPayoutMinor===BigInt(i.targetMinor)){
   await port.mark('share_confirmed',{share:String(i.targetMinor)});
  }else if(current.subMerchantPriceMinor===original&&current.subMerchantPayoutMinor===original){
   await prepareShare(i,port.market,port.mark);
  }else throw Error('unexpected_share');
  return await dispatchRefund(i,decisionId,token,ip,port,'not_approved');
 }catch(error){
  await port.mark?.('review',{reason:error instanceof Error?error.message.slice(0,64):'resume_review'}).catch(()=>undefined);
  return review;
 }
}
/** F03: a refund that may have been dispatched is only observed, never sent again. */
export async function observeAmbiguousRefund(port:Pick<Ports,'market'|'mark'>,i:Instruction){
 let state:'share_original'|'share_target'|'share_other'|'unreadable'='unreadable';
 try{
  const current=await readShare(i,port.market,'observe');
  const original=BigInt((i.originalMinor??-1)-i.priorMinor);
  state=current.subMerchantPriceMinor===original?'share_original':
   i.targetMinor!==null&&current.subMerchantPriceMinor===BigInt(i.targetMinor)?'share_target':'share_other';
 }catch{state='unreadable';}
 await port.mark?.('observed',{providerState:state});
 return review;
}
function validEvidence(i:Pick<Instruction,'paymentTransactionId'|'operationId'>,e:Evidence){
 return e.verified===true&&e.paymentTransactionId===i.paymentTransactionId&&e.operationId===i.operationId&&
  ['transferred','confirmed_unpaid','not_approved'].includes(e.transfer)&&typeof e.reference==='string'&&e.reference.trim().length>=8;
}
// Read-only provider recovery, never sends another refund. SQL verifies the signed original operation independently.
export async function reconcileReviewedRefund(i:Pick<Instruction,'refundKey'|'operationId'|'paymentTransactionId'|'targetMinor'>,
 port:Pick<Ports,'db'|'evidence'>,expected:Transfer){
 const e=await port.evidence(i.paymentTransactionId,i.operationId,'after');
 if(!validEvidence(i,e)||e.transfer!==expected||e.sellerDeductionMinor!==0||
    (expected!=='transferred'&&(i.targetMinor===null||e.remainingShareMinor!==i.targetMinor)))return review;
 const {rows}=await port.db.query('select t100_private.t154_book_refund($1,$2,$3,$4,$5,$6) journal',
 [i.refundKey,i.operationId,e.transfer,e.sellerDeductionMinor,e.reference,e.remainingShareMinor??null]);
 return typeof rows[0]?.journal==='string'?{state:'booked' as const,journal:rows[0].journal}:review;
}
