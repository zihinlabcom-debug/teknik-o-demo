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
export type ReviewedPorts={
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
async function prepareShare(i:Instruction,market:Ports['market']){
 if(!i.targetKey||!i.basketId||i.targetMinor===null||i.targetMinor<0||(i.priorMinor!==0&&i.originalMinor===undefined))throw Error('manual_allocation_required');
 const target=BigInt(i.targetMinor);
 const matches=(item:Awaited<ReturnType<typeof readShare>>)=>item.subMerchantPriceMinor===target&&item.subMerchantPayoutMinor===target;
 const current=await readShare(i,market,'before');
 if(matches(current))return;
 if(i.approved||current.subMerchantPriceMinor!==target+BigInt(i.amountMinor)||current.subMerchantPayoutMinor!==current.subMerchantPriceMinor)throw Error('unexpected_share');
 if(target===BigInt(0))return; // No speculative zero-price mutation. Require exact post-refund evidence.
 const update=keys(i,'update');
 const response=await market.itemUpdate({...update,paymentTransactionId:i.paymentTransactionId,subMerchantKey:i.targetKey,subMerchantPrice:amount(i.targetMinor)});
 if(response.operationId!==update.operationId||response.paymentTransactionId!==i.paymentTransactionId||
    response.outcome!=='accepted_unverified'||!matches(await readShare(i,market,'confirm')))throw Error('update_unverified');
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
  const payment=amount(i.amountMinor);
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
  if(before.transfer!=='transferred'&&!i.full)await prepareShare(i,port.market);
  const r=await port.provider.refund({operationId:i.operationId,conversationId:i.operationId,businessOperationKey:'refund:'+decisionId,
    paymentId:i.paymentId,paymentTransactionId:i.paymentTransactionId,amount:payment,currency:'TRY',ip,reason:'BUYER_REQUEST'});
  if(r.signatureVerified!==true||r.operation!=='refund'||r.operationId!==i.operationId||r.provider!=='iyzico')return review;
  if(r.outcome==='declined')return {state:'declined'} as const;
  if(r.outcome!=='succeeded'||r.paymentId!==i.paymentId||r.paymentTransactionId!==i.paymentTransactionId||
     r.money.currency!=='TRY'||r.money.amount!==payment||r.conversationId!==i.operationId)return review;
  await port.db.query('select t100_private.t154_apply_reviewed($1,$2,$3,$4)',[decisionId,claim.claimToken,i.operationId,JSON.stringify(r)]);
  return await reconcileReviewedRefund(i,port,before.transfer);
 }catch{return review;}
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
