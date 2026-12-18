// T154 A5/A6 — payout persistence through the A5 service_role RPCs only (no direct table writes). The RPC client is
// injected; this module performs no other I/O and never logs. Database error texts are mapped to stable codes.
import {
  PayoutError,parsePayoutCandidates,parsePayoutClaim,parsePayoutLease,parsePayoutMutationClaim,parsePayoutStep,
  type PayoutCandidate,type PayoutClaim,type PayoutLease,type PayoutMutationClaim,type PayoutObservation,
  type PayoutStepState,
} from './payout-contract';

export type PayoutRpcClient=Readonly<{
  rpc(name:string,args:Record<string,unknown>):PromiseLike<Readonly<{data:unknown;error:Readonly<{message?:string}>|null}>>;
}>;

export interface PayoutStore{
  candidates(limit:number):Promise<PayoutCandidate[]>;
  claimRetrieve(intentId:string,assignmentId:string|null,leaseToken:string|null,fingerprint:string):Promise<PayoutClaim>;
  finalizeRetrieve(operationId:string,claimToken:string,observation:PayoutObservation|null,errorCode:string|null):Promise<PayoutStepState>;
  registerItem(intentId:string,evidenceOperationId:string):Promise<string>;
  planAssignment(itemId:string):Promise<string>;
  claimNext(leaseSeconds:number):Promise<PayoutLease|null>;
  claimMutation(args:Readonly<{assignmentId:string;leaseToken:string;operation:'item_update'|'item_approve';fingerprint:string;
    assignmentRevision:number;targetKeySha256:string;submerchantPriceMinor:bigint;payoutMinor:bigint}>):Promise<PayoutMutationClaim>;
  finalizeMutation(operationId:string,claimToken:string,outcome:'accepted'|'declined'|'unknown',errorCode:string|null):Promise<PayoutStepState>;
  release(assignmentId:string,leaseToken:string,delaySeconds:number,errorCode:string|null):Promise<void>;
}

const minorArg=(v:bigint|null|undefined)=>v===null||v===undefined?null:String(v);

export function mapPayoutDbError(message:string|undefined):PayoutError{
  const raw=message??'';
  if(/lease lost/i.test(raw))return new PayoutError('payout_lease_lost',409,'Hak ediş işlemi başka bir çalışana geçti.');
  if(/fingerprint mismatch/i.test(raw))return new PayoutError('payout_fingerprint_mismatch',409,'Hak ediş işlemi parmak izi uyuşmuyor.');
  if(/marketplace disabled/i.test(raw))return new PayoutError('marketplace_disabled',503,'Pazaryeri kipi kapalı.');
  if(/registration in flight/i.test(raw))return new PayoutError('payout_registration_busy',409,'Hak ediş kaydı başka bir çalışanda.');
  if(/not claimed/i.test(raw))return new PayoutError('payout_operation_not_claimed',409,'Hak ediş işlemi sahiplenilmemiş.');
  if(/mismatch|invalid|not eligible|not completed|not verified|manual review|already registered/i.test(raw))
    return new PayoutError('payout_refused',409,'Hak ediş işlemi reddedildi.');
  return new PayoutError('payout_store_unavailable',503,'Hak ediş kaydı şu anda işlenemiyor.');
}

export class SupabasePayoutStore implements PayoutStore{
  constructor(private readonly db:PayoutRpcClient){}
  private async call(name:string,args:Record<string,unknown>):Promise<unknown>{
    let result;
    try{result=await this.db.rpc(name,args);}
    catch{throw new PayoutError('payout_store_unavailable',503,'Hak ediş kaydı şu anda işlenemiyor.');}
    if(result.error)throw mapPayoutDbError(result.error.message);
    return result.data;
  }
  async candidates(limit:number){return parsePayoutCandidates(await this.call('t154_payout_candidates',{p_limit:limit}));}
  async claimRetrieve(intentId:string,assignmentId:string|null,leaseToken:string|null,fingerprint:string){
    return parsePayoutClaim(await this.call('t154_payout_claim_retrieve',
      {p_intent_id:intentId,p_assignment_id:assignmentId,p_lease_token:leaseToken,p_fingerprint:fingerprint}));
  }
  async finalizeRetrieve(operationId:string,claimToken:string,o:PayoutObservation|null,errorCode:string|null){
    const step=parsePayoutStep(await this.call('t154_payout_finalize_retrieve',{
      p_operation_id:operationId,p_claim_token:claimToken,p_signed:o!==null,p_error_code:errorCode,
      p_payment_transaction_id:o?.paymentTransactionId??null,p_key_sha256:o?.keySha256??null,
      p_price_minor:o?String(o.priceMinor):null,p_paid_minor:o?String(o.paidMinor):null,
      p_submerchant_price_minor:o?String(o.submerchantPriceMinor):null,p_payout_minor:o?String(o.payoutMinor):null,
      p_transaction_status:o?o.transactionStatus:null,p_phase:o?.phase??null,
      p_merchant_payout_minor:minorArg(o?.merchantPayoutMinor),p_iyzi_commission_minor:minorArg(o?.iyziCommissionMinor),
      p_iyzi_fee_minor:minorArg(o?.iyziFeeMinor),p_blockage_merchant_minor:minorArg(o?.blockageMerchantMinor),
      p_blockage_submerchant_minor:minorArg(o?.blockageSubMerchantMinor)}));
    if(o&&(o.feeRate8!==undefined||o.feeFixed8!==undefined)&&process.env.NEXT_PUBLIC_SUPABASE_URL==='https://ysbaycbflopdmzwfhhnc.supabase.co'){
      await this.call('t154_observe_fee',{p_operation:operationId,p_rate:o.feeRate8??null,p_fixed:o.feeFixed8??null});
    }
    // T154 G10 F01: keep the raw signed payout (1e-8 TL). The database re-checks the bounded tolerance itself.
    if(o?.payoutRaw8!==undefined&&process.env.NEXT_PUBLIC_SUPABASE_URL==='https://ysbaycbflopdmzwfhhnc.supabase.co'){
      await this.call('t154_observe_provider_amount',{p_operation:operationId,p_field:'subMerchantPayoutAmount',
        p_raw8:o.payoutRaw8,p_minor:String(o.payoutMinor)});
    }
    return step;
  }
  async registerItem(intentId:string,evidenceOperationId:string){
    const id=await this.call('t154_payout_register_item',{p_intent_id:intentId,p_evidence_operation_id:evidenceOperationId});
    if(typeof id!=='string')throw new PayoutError('payout_record_invalid',503,'Hak ediş kaydı okunamadı.');
    return id;
  }
  async planAssignment(itemId:string){
    const id=await this.call('t154_payout_plan_assignment',{p_item_id:itemId});
    if(typeof id!=='string')throw new PayoutError('payout_record_invalid',503,'Hak ediş kaydı okunamadı.');
    return id;
  }
  async claimNext(leaseSeconds:number){return parsePayoutLease(await this.call('t154_payout_claim_next',{p_lease_seconds:leaseSeconds}));}
  async claimMutation(a:Parameters<PayoutStore['claimMutation']>[0]){
    return parsePayoutMutationClaim(await this.call('t154_payout_claim_mutation',{p_assignment_id:a.assignmentId,
      p_lease_token:a.leaseToken,p_operation:a.operation,p_fingerprint:a.fingerprint,p_assignment_revision:a.assignmentRevision,
      p_target_key_sha256:a.targetKeySha256,p_submerchant_price_minor:String(a.submerchantPriceMinor),
      p_payout_minor:String(a.payoutMinor)}));
  }
  async finalizeMutation(operationId:string,claimToken:string,outcome:'accepted'|'declined'|'unknown',errorCode:string|null){
    return parsePayoutStep(await this.call('t154_payout_finalize_mutation',
      {p_operation_id:operationId,p_claim_token:claimToken,p_outcome:outcome,p_error_code:errorCode}));
  }
  async release(assignmentId:string,leaseToken:string,delaySeconds:number,errorCode:string|null){
    await this.call('t154_payout_release',{p_assignment_id:assignmentId,p_lease_token:leaseToken,
      p_delay_seconds:delaySeconds,p_error_code:errorCode});
  }
}
