// T154 A5/A6 — marketplace payout worker: POST_AUTH (or T143 AUTH) -> item_update -> item_retrieve -> item_approve.
//
// Safety rules (plan §2.4–§2.5, §8.4–§8.5):
// - Every provider call is claimed in the database ledger first (finance_marketplace_operations) under a lease of the
//   assignment row; a lost lease stops the worker before any call.
// - item_update / item_approve answers are unsigned: they are at most 'accepted'. Only a later SIGNED item_retrieve
//   decides; the database compares it with the assignment (key digest, share, payout, transactionStatus).
// - An uncertain mutation is never replayed blindly: the next step is always a signed retrieve. A retry happens only
//   after the retrieve proved it did not land, with the same fingerprint and target, and is bounded.
// - Approval: the database gate (t154_payout_approve_gate) decides under the row lock — 24 h hold on the database
//   clock, target derived from the finalized job, fresh signed evidence, no refund, no open financial issue, no
//   unresolved provider operation. Complaints are never consulted. The A2 adapter re-checks hold and evidence.
// - No logging; the raw target key never leaves this process and is never part of a returned value.
import type {MarketplaceItemState,MarketplaceProviderResult} from '../provider-contract';
import type {verifyMarketplaceItem} from '../iyzico/iyzico-adapter';
import type {IyzicoItemApproveInput,IyzicoItemRetrieveInput,IyzicoItemUpdateInput} from '../iyzico/iyzico-types';
import {
  PAYOUT_MAX_STEPS_PER_LEASE,PayoutError,keySha256,minorToTryAmount,payoutBackoffSeconds,payoutOperationFingerprint,
  type PayoutCandidate,type PayoutLease,type PayoutObservation,
} from './payout-contract';
import type {PayoutStore} from './payout-repository';

export interface PayoutProviderPort{
  itemRetrieve(input:IyzicoItemRetrieveInput):Promise<MarketplaceProviderResult>;
  itemUpdate(input:IyzicoItemUpdateInput):Promise<MarketplaceProviderResult>;
  itemApprove(input:IyzicoItemApproveInput):Promise<MarketplaceProviderResult>;
}

/**
 * The A2 verifier. It must be the real verifyMarketplaceItem of the adapter instance that sends item_approve: the
 * adapter accepts only evidence objects issued by its own module (WeakSet), so a forged evidence object is refused.
 */
export type PayoutItemVerifier=typeof verifyMarketplaceItem;

export type PayoutRunResult=Readonly<{assignmentId:string;state:string;code?:string;steps:number;stoppedByBudget?:true}>;
/** A6 (B5): returns false once the tick's time budget is spent; checked before every provider call. */
export type PayoutBudget=()=>boolean;
const UNLIMITED:PayoutBudget=()=>true;
export type PayoutRegisterResult=Readonly<{intentId:string;state:'registered'|'unverified'|'error';code?:string}>;

/**
 * iyzico deterministic declines (T153): 5225 update during PRE_AUTH; 5223 "already approved" on item_update. A6 (B4):
 * 5223 on item_approve is NOT final — a concurrent or delayed earlier approve may have landed, so it is recorded as
 * unknown and the next signed item_retrieve decides (status 2 -> approved). Nothing else is final.
 */
const DETERMINISTIC_DECLINES:Readonly<Record<'item_update'|'item_approve',ReadonlySet<string>>>=Object.freeze({
  item_update:new Set(['5223','5225']),item_approve:new Set(['5225'])});
const TERMINAL=new Set(['approved','blocked','failed','superseded']);

function safeCode(value:unknown,fallback:string):string{
  return typeof value==='string'&&/^[a-z0-9_]{3,100}$/.test(value)?value:fallback;
}

/** Signed item facts for one payment item, or null when the answer is not a usable signed retrieve. */
export function payoutObservation(result:MarketplaceProviderResult,paymentTransactionId:string|null):PayoutObservation|null{
  if(result.operation!=='item_retrieve'||result.outcome!=='verified'||result.signatureVerified!==true)return null;
  const phase=result.providerPhase;
  if(phase!=='AUTH'&&phase!=='PRE_AUTH'&&phase!=='POST_AUTH')return null;
  const items=result.items??[];
  const matches:readonly MarketplaceItemState[]=paymentTransactionId===null?items:
    items.filter(item=>item.paymentTransactionId===paymentTransactionId);
  if(matches.length!==1)return null;
  const item=matches[0];
  if(typeof item.subMerchantKey!=='string'||item.subMerchantPriceMinor===undefined||item.transactionStatus===undefined)return null;
  // A zero share pays out nothing; any other share needs iyzico's own payout figure.
  const payout=item.subMerchantPayoutMinor??(item.subMerchantPriceMinor===BigInt(0)?BigInt(0):undefined);
  if(payout===undefined)return null;
  return Object.freeze({paymentTransactionId:item.paymentTransactionId,keySha256:keySha256(item.subMerchantKey),
    priceMinor:item.priceMinor,paidMinor:item.paidPriceMinor,submerchantPriceMinor:item.subMerchantPriceMinor,
    payoutMinor:payout,transactionStatus:item.transactionStatus,phase,merchantPayoutMinor:item.merchantPayoutMinor??null,
    ...(item.feeRate8!==undefined?{feeRate8:item.feeRate8}:{}),...(item.feeFixed8!==undefined?{feeFixed8:item.feeFixed8}:{}),
    ...(item.subMerchantPayoutRaw8!==undefined&&item.subMerchantPayoutMinor!==undefined
      ?{payoutRaw8:item.subMerchantPayoutRaw8,payoutDeviation8:item.subMerchantPayoutDeviation8??'0'}:{}),
    iyziCommissionMinor:item.iyziCommissionMinor??null,iyziFeeMinor:item.iyziFeeMinor??null,
    blockageMerchantMinor:item.blockageMerchantMinor??null,blockageSubMerchantMinor:item.blockageSubMerchantMinor??null});
}

function mutationOutcome(operation:'item_update'|'item_approve',result:MarketplaceProviderResult):'accepted'|'declined'|'unknown'{
  if(result.outcome==='accepted_unverified')return 'accepted';
  // Local refusals (flag off, validation, hold, evidence) never reached iyzico: recorded as unknown so that only a
  // signed retrieve can close them; only iyzico's deterministic declines are final.
  if(result.outcome==='declined'&&typeof result.errorCode==='string'&&DETERMINISTIC_DECLINES[operation].has(result.errorCode))return 'declined';
  return 'unknown';
}

export class PayoutService{
  constructor(private readonly store:PayoutStore,private readonly provider:PayoutProviderPort,
    private readonly verifyItem:PayoutItemVerifier){}

  /** Registers captured marketplace payments (item row + planned assignment) from a signed item_retrieve. */
  async registerCandidates(limit=10,budget:PayoutBudget=UNLIMITED):Promise<PayoutRegisterResult[]>{
    const out:PayoutRegisterResult[]=[];
    if(!budget())return out;
    for(const candidate of await this.store.candidates(limit)){
      if(!budget())break;
      out.push(await this.registerOne(candidate));
    }
    return out;
  }

  private async registerOne(c:PayoutCandidate):Promise<PayoutRegisterResult>{
    try{
      const fingerprint=payoutOperationFingerprint({operation:'item_retrieve',assignmentId:null,assignmentRevision:null,
        intentId:c.intentId,paymentTransactionId:'',targetKeySha256:'',submerchantPriceMinor:null,payoutMinor:null});
      const claim=await this.store.claimRetrieve(c.intentId,null,null,fingerprint);
      // A6 (B2): a throwing provider must not leave the claimed read in_flight; it is closed as unknown at once.
      let result:MarketplaceProviderResult;
      try{
        result=await this.provider.itemRetrieve({operationId:claim.operationId,businessOperationKey:claim.businessOperationKey,
          conversationId:claim.conversationId,paymentId:c.paymentId,basketId:c.basketId,
          authorizationAmount:c.authorizationAmount as IyzicoItemRetrieveInput['authorizationAmount'],
          capturedAmount:c.capturedAmount as IyzicoItemRetrieveInput['capturedAmount']});
      }catch{
        result={provider:'iyzico',operation:'item_retrieve',operationId:claim.operationId,conversationId:claim.conversationId,
          outcome:'unknown',signatureVerified:false,retryable:false,errorCode:'iyzico_unexpected_error'};
      }
      const observation=payoutObservation(result,null);
      await this.store.finalizeRetrieve(claim.operationId,claim.claimToken,observation,
        observation?null:safeCode(result.errorCode,'item_retrieve_unverified'));
      if(!observation)return Object.freeze({intentId:c.intentId,state:'unverified' as const,code:safeCode(result.errorCode,'item_retrieve_unverified')});
      const itemId=await this.store.registerItem(c.intentId,claim.operationId);
      await this.store.planAssignment(itemId);
      return Object.freeze({intentId:c.intentId,state:'registered' as const});
    }catch(error){
      return Object.freeze({intentId:c.intentId,state:'error' as const,
        code:error instanceof PayoutError?error.code:'payout_register_failed'});
    }
  }

  private retrieveInput(lease:PayoutLease,claim:{operationId:string;businessOperationKey:string;conversationId:string}):IyzicoItemRetrieveInput{
    return {operationId:claim.operationId,businessOperationKey:claim.businessOperationKey,conversationId:claim.conversationId,
      paymentId:lease.paymentId,basketId:lease.basketId as string,authorizationAmount:minorToTryAmount(lease.itemPriceMinor),
      capturedAmount:minorToTryAmount(lease.paidMinor)};
  }

  private fingerprint(lease:PayoutLease,operation:'item_update'|'item_approve'|'item_retrieve'){
    return payoutOperationFingerprint({operation,assignmentId:lease.assignmentId,assignmentRevision:lease.assignmentRevision,
      intentId:lease.intentId,paymentTransactionId:lease.paymentTransactionId,targetKeySha256:keySha256(lease.targetSubmerchantKey),
      submerchantPriceMinor:lease.submerchantPriceMinor,payoutMinor:lease.technicianMinor});
  }

  private async retrieve(lease:PayoutLease){
    const claim=await this.store.claimRetrieve(lease.intentId,lease.assignmentId,lease.leaseToken,this.fingerprint(lease,'item_retrieve'));
    let result:MarketplaceProviderResult;
    try{result=await this.provider.itemRetrieve(this.retrieveInput(lease,claim));}
    catch{result={provider:'iyzico',operation:'item_retrieve',operationId:claim.operationId,conversationId:claim.conversationId,
      outcome:'unknown',signatureVerified:false,retryable:false,errorCode:'iyzico_unexpected_error'};}
    const observation=payoutObservation(result,lease.paymentTransactionId);
    const step=await this.store.finalizeRetrieve(claim.operationId,claim.claimToken,observation,
      observation?null:safeCode(result.errorCode,'item_retrieve_unverified'));
    return {step,result:observation?result:null};
  }

  private async mutate(lease:PayoutLease,operation:'item_update'|'item_approve',
    send:(claim:{operationId:string;businessOperationKey:string;conversationId:string})=>Promise<MarketplaceProviderResult>){
    const claim=await this.store.claimMutation({assignmentId:lease.assignmentId,leaseToken:lease.leaseToken,operation,
      fingerprint:this.fingerprint(lease,operation),assignmentRevision:lease.assignmentRevision,
      targetKeySha256:keySha256(lease.targetSubmerchantKey),submerchantPriceMinor:lease.submerchantPriceMinor,
      payoutMinor:lease.technicianMinor});
    if(claim.kind==='refused')return {state:claim.blocked?'blocked':'refused',code:claim.code};
    let result:MarketplaceProviderResult;
    try{result=await send(claim);}
    catch{result={provider:'iyzico',operation,operationId:claim.operationId,conversationId:claim.conversationId,
      outcome:'unknown',signatureVerified:false,retryable:false,errorCode:'iyzico_unexpected_error'};}
    const outcome=mutationOutcome(operation,result);
    const step=await this.store.finalizeMutation(claim.operationId,claim.claimToken,outcome,
      typeof result.errorCode==='string'?result.errorCode:null);
    return {state:step.state==='failed'?'failed':outcome,code:typeof result.errorCode==='string'?result.errorCode:undefined};
  }

  private preApprovalEvidence(lease:PayoutLease,result:MarketplaceProviderResult|null){
    if(!result)return null;
    const verification=this.verifyItem(result,{paymentTransactionId:lease.paymentTransactionId,
      subMerchantKey:lease.targetSubmerchantKey,subMerchantPriceMinor:lease.submerchantPriceMinor,
      expectedPayoutMinor:lease.technicianMinor,stage:'pre_approval',now:lease.databaseNow});
    return verification.ok?verification.evidence:null;
  }

  private async approve(lease:PayoutLease,result:MarketplaceProviderResult|null){
    const evidence=this.preApprovalEvidence(lease,result);
    if(!evidence)return {state:'refused',code:'pre_approval_evidence_unavailable'};
    return this.mutate(lease,'item_approve',claim=>this.provider.itemApprove({operationId:claim.operationId,
      businessOperationKey:claim.businessOperationKey,conversationId:claim.conversationId,
      paymentTransactionId:lease.paymentTransactionId,serviceCompletedAt:lease.serviceCompletedAt,now:lease.databaseNow,evidence}));
  }

  private update(lease:PayoutLease){
    return this.mutate(lease,'item_update',claim=>this.provider.itemUpdate({operationId:claim.operationId,
      businessOperationKey:claim.businessOperationKey,conversationId:claim.conversationId,
      paymentTransactionId:lease.paymentTransactionId,subMerchantKey:lease.targetSubmerchantKey,
      subMerchantPrice:minorToTryAmount(lease.submerchantPriceMinor)}));
  }

  /**
   * Leases the next due assignment and advances it as far as one lease allows. Every mutation is preceded and
   * followed by a signed retrieve ("fresh" evidence); the database decides each state change.
   */
  async processNext(leaseSeconds=180,budget:PayoutBudget=UNLIMITED):Promise<PayoutRunResult|null>{
    if(!budget())return null;
    const lease=await this.store.claimNext(leaseSeconds);
    if(!lease)return null;
    let state:string=lease.state;let code:string|undefined;let steps=0;let delay=0;let stopped=false;
    // A6 (B9): backoff grows with the assignment's own release count (capped at 1 h).
    const backoff=(floor=0)=>payoutBackoffSeconds(Math.max((lease.attemptCount??0)+1,floor));
    let fresh=false;let evidence:MarketplaceProviderResult|null=null;
    const holdSeconds=()=>Math.max(60,Math.ceil((Date.parse(lease.approveNotBefore)-Date.parse(lease.databaseNow))/1000));
    try{
      if(!lease.basketId){code='payout_basket_unknown';delay=backoff(lease.unresolvedOperations+1);}
      else while(steps<PAYOUT_MAX_STEPS_PER_LEASE&&!TERMINAL.has(state)){
        // A6 (B5): never start a provider call after the budget; the row is released due now and resumes with a
        // fresh signed retrieve on the next tick (state lives in the database).
        if(!budget()){stopped=true;code=code??'payout_tick_budget';break;}
        steps++;
        if(!fresh){
          const r=await this.retrieve(lease);
          if(r.step.state==='unknown'){code='item_retrieve_unverified';delay=backoff(lease.unresolvedOperations+1);break;}
          state=r.step.state;code=r.step.code;evidence=r.result;fresh=true;
          continue;
        }
        let m:{state:string;code?:string};
        if(state==='planned'||state==='updating'){
          // planned: still on the initial target; updating: a signed retrieve proved the last update did not land
          m=await this.update(lease);
        }else if(state==='verified'){
          if(Date.parse(lease.databaseNow)<Date.parse(lease.approveNotBefore)){delay=holdSeconds();break;}
          m=await this.approve(lease,evidence);
        }else if(state==='approving'){
          // a signed retrieve proved the approve did not land: one bounded retry (the database allows it once)
          m=await this.approve(lease,evidence);
        }else break;
        if(m.state==='blocked'||m.state==='failed'){state=m.state;code=m.code;break;}
        if(m.state==='refused'){
          code=m.code;
          delay=m.code==='payout_hold_24h'?holdSeconds():backoff(Math.max(lease.updateAttempts,lease.approveAttempts)+1);
          break;
        }
        state=state==='verified'?'approving':state==='planned'?'updating':state;
        fresh=false;evidence=null;
      }
    }catch(error){
      code=error instanceof PayoutError?error.code:'payout_step_failed';delay=backoff(1);
      if(code==='payout_lease_lost')return Object.freeze({assignmentId:lease.assignmentId,state,code,steps});
    }
    if(!TERMINAL.has(state)){
      try{await this.store.release(lease.assignmentId,lease.leaseToken,stopped?0:(delay||backoff(1)),code??null);}
      catch{/* the lease simply expires */}
    }
    return Object.freeze({assignmentId:lease.assignmentId,state,...(code?{code}:{}),steps,...(stopped?{stoppedByBudget:true as const}:{})});
  }
}
