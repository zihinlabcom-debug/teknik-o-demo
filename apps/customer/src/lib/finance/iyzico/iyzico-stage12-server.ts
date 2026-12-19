import 'server-only';
import {randomUUID} from 'node:crypto';
import type {FinanceProviderAdapter,FinanceProviderResult} from '../provider-contract';
import {IyzicoOperationManager,type IyzicoManagedResult} from './iyzico-operation-manager';
import {
  IyzicoAttemptsExhaustedError,stage12IyzicoOperationKeys,type IyzicoStage12Scope,
} from './iyzico-stage12-contract';
import {canonicalTryAmount,tryAmountToMinorUnits,type TryAmount} from './iyzico-money';
import type {IyzicoOperationRecord,IyzicoOperationStore} from './iyzico-operation-store';
import type {DeclineReportEvidence,DeclineReportReader} from './iyzico-decline-report';
import type {
  IyzicoAddress,IyzicoAuthorizeInput,IyzicoBuyer,IyzicoCancelInput,IyzicoCaptureInput,IyzicoDirectChargeInput,
  IyzicoPaymentCard,IyzicoRefundInput,IyzicoRetrieveInput,
} from './iyzico-types';

type Adapter=FinanceProviderAdapter<
  IyzicoAuthorizeInput,IyzicoDirectChargeInput,IyzicoCaptureInput,IyzicoCancelInput,IyzicoRefundInput,IyzicoRetrieveInput
>;

export type IyzicoStage12Outcome=Readonly<{
  result:FinanceProviderResult;
  coreApplied:boolean;
  distributionStarted:boolean;
  reconciliationRequired:boolean;
}>;

export type Stage12AuthorizePayload=Readonly<{
  paymentCard:IyzicoPaymentCard;
  buyer:IyzicoBuyer;
  shippingAddress:IyzicoAddress;
  billingAddress:IyzicoAddress;
  basketItems:IyzicoAuthorizeInput['basketItems'];
}>;
export type T143DirectChargePayload=Stage12AuthorizePayload;

export type Stage12CapturePayload=Readonly<{jobId:string;ip:string}>;
/** jobId must come from the server-side T142 claim (t142_claim_additional_finance_action), never from a client. */
export type Stage12DecisionCapturePayload=Readonly<{decisionId:string;jobId:string;amount:TryAmount;ip:string}>;
export type Stage12CancelPayload=Readonly<{
  ip:string;reason?:IyzicoCancelInput['reason'];description?:string;
  /** Only for server-claimed T142 actions: binds the provider claim to the case's job (pre_t143_claim). */
  jobId?:string;
}>;

const SERVER_JOB_ID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function serverJobId(value:unknown):string{
  if(typeof value!=='string'||!SERVER_JOB_ID.test(value))throw new Error('iyzico_stage12_job_scope_invalid');
  return value;
}
export type Stage12RefundPayload=Readonly<{
  refundKey:string;amount:TryAmount;paymentTransactionId:string;ip:string;
  reason?:IyzicoRefundInput['reason'];description?:string;
  /** Only for server-claimed T103 parts: binds the provider claim to the finalization's job. */
  jobId?:string;
}>;

export interface IyzicoStage12RepositoryPort {
  reservedAmount?(intent:string,job:string,operation:string,reservation:string):Promise<string>;
  finalizationPartContext?(partId:string,customerId:string):Promise<{amount:string;jobId:string;intentId:string;key:string}>;
  cancellationContext?(finalizationId:string,customerId:string):Promise<{amount:string;jobId:string;intentId:string}>;
  assertEnabled(env:Record<string,string|undefined>):Promise<void>;
  scope(intentId:string,customerId:string):Promise<IyzicoStage12Scope>;
  store(scope:IyzicoStage12Scope,jobId?:string):IyzicoOperationStore;
  apply(intentId:string,operationId:string):Promise<unknown>;
  release(serviceRequestId:string,operationId:string):Promise<unknown>;
  issue(scope:IyzicoStage12Scope,code:string):Promise<void>;
  authorizeAdditionalPayment?(intentId:string,customerId:string,operationId:string):Promise<void>;
  recordDirectChargeOutcome?(intentId:string,operationId:string,outcome:string):Promise<void>;
  /** T154 G13 §5: atomically records the report-verified 10051 decline and its failed attempt (service role). */
  closeReportedDecline?(intentId:string,operationId:string,evidence:DeclineReportEvidence):Promise<string>;
}

/** Defensive scan bound for attempt lookup only; it is not a customer retry limit. */
const MAX_AUTHORIZE_ATTEMPT_SCAN=50;
/** T154 G1 / A02: attempt 1 keeps the historical 'initial' identifiers; later attempts are distinct. */
export function initialAuthorizeDiscriminator(attempt:number):string{
  if(!Number.isInteger(attempt)||attempt<1)throw new Error('iyzico_authorize_attempt_invalid');
  return attempt===1?'initial':`initial:retry:${attempt}`;
}

/** T154 G1 / C06 (locked): three payment attempts per accepted additional cost, the first included. */
export const MAX_ADDITIONAL_PAYMENT_ATTEMPTS=3;
export const ADDITIONAL_PAYMENT_EXHAUSTED_MESSAGE=
  'Ek ödeme için üç deneme hakkı kullanıldı. Ana hizmetiniz iptal edilmedi; ek ödeme beklemede ve ustanız bilgilendirildi.';
export function directChargeDiscriminator(attempt:number):string{
  if(!Number.isInteger(attempt)||attempt<1||attempt>MAX_ADDITIONAL_PAYMENT_ATTEMPTS)
    throw new Error('t143_direct_charge_attempt_invalid');
  return attempt===1?'customer-authorized':`customer-authorized:retry:${attempt}`;
}

function resultCode(operation:string,result:FinanceProviderResult):string{
  const suffix=result.outcome==='unknown'?'unknown':'persistence_failed';
  return `iyzico_${operation}_${suffix}`;
}

export class IyzicoStage12Server {
  constructor(
    private readonly adapter:Adapter,
    private readonly repository:IyzicoStage12RepositoryPort,
    private readonly env:Record<string,string|undefined>=process.env,
    private readonly declineReport?:DeclineReportReader,
  ){}

  /** T154 G13 §5: the attempt as the customer sees it after a report-verified decline (unsigned, nothing charged). */
  private reportDeclinedOutcome(record:IyzicoOperationRecord):IyzicoStage12Outcome{
    return Object.freeze({result:Object.freeze({provider:'iyzico' as const,operation:'direct_charge' as const,
      operationId:record.operationId,conversationId:record.conversationId,outcome:'declined' as const,
      money:record.money,signatureVerified:false,retryable:false,errorCode:'10051'}),
      coreApplied:true,distributionStarted:false,reconciliationRequired:false});
  }

  /**
   * T154 G13 §5 (founder-approved, narrow): only an attempt that received iyzico's own status=failure/10051 answer
   * (stored as unknown with that code) may be closed, and only when the reporting detail shows paymentStatus=0 for
   * the same conversation, amount and currency with no contradiction. Any doubt returns undefined: the lock stays.
   */
  private async closeDeclineFromReport(scope:IyzicoStage12Scope,record:IyzicoOperationRecord){
    if(!this.declineReport||!this.repository.closeReportedDecline||record.operation!=='direct_charge'||
      record.state!=='unknown'||record.result?.errorCode!=='10051'||record.result.signatureVerified!==false||
      record.result.paymentId||record.money.currency!=='TRY')return undefined;
    try{
      const evidence=await this.declineReport({conversationId:record.conversationId,currency:'TRY',
        amountMinor:Number(tryAmountToMinorUnits(canonicalTryAmount(record.money.amount)))});
      const state=await this.repository.closeReportedDecline(scope.intentId,record.operationId,evidence);
      return state==='report_declined'?this.reportDeclinedOutcome(record):undefined;
    }catch{return undefined;}
  }

  private async context(intentId:string,customerId:string):Promise<IyzicoStage12Scope>{
    await this.repository.assertEnabled(this.env);
    const scope=await this.repository.scope(intentId,customerId);
    if(scope.intentId!==intentId||scope.customerId!==customerId)
      throw new Error('iyzico_stage12_intent_scope_mismatch');
    return scope;
  }

  private async settle(
    scope:IyzicoStage12Scope,operation:string,managed:IyzicoManagedResult,
  ):Promise<IyzicoStage12Outcome>{
    if(managed.result.outcome==='unknown'){
      await this.repository.issue(scope,resultCode(operation,managed.result));
      if(operation==='direct_charge'&&this.repository.recordDirectChargeOutcome)
        await this.repository.recordDirectChargeOutcome(scope.intentId,managed.result.operationId,'unknown');
      return Object.freeze({result:managed.result,coreApplied:false,
        distributionStarted:false,reconciliationRequired:true});
    }
    try{
      await this.repository.apply(scope.intentId,managed.result.operationId);
    }catch{
      await this.repository.issue(scope,resultCode(operation,managed.result));
      return Object.freeze({result:managed.result,coreApplied:false,
        distributionStarted:false,reconciliationRequired:true});
    }
    if(operation==='direct_charge'&&this.repository.recordDirectChargeOutcome)
      await this.repository.recordDirectChargeOutcome(scope.intentId,managed.result.operationId,managed.result.outcome);
    if(operation!=='authorize'||managed.result.outcome!=='succeeded'||scope.purpose==='additional')
      return Object.freeze({result:managed.result,coreApplied:true,
        distributionStarted:false,reconciliationRequired:false});
    try{
      const released=await this.repository.release(
        scope.serviceRequestId,managed.result.operationId,
      ) as {distributionStarted?:unknown};
      if(released?.distributionStarted!==true)throw new Error('distribution_not_confirmed');
      return Object.freeze({result:managed.result,coreApplied:true,
        distributionStarted:true,reconciliationRequired:false});
    }catch{
      await this.repository.issue(scope,'iyzico_distribution_release_failed');
      return Object.freeze({result:managed.result,coreApplied:true,
        distributionStarted:false,reconciliationRequired:true});
    }
  }

  async intentScope(intentId:string,customerId:string):Promise<IyzicoStage12Scope>{
    return this.context(intentId,customerId);
  }

  async authorize(
    intentId:string,customerId:string,payload:Stage12AuthorizePayload,
  ):Promise<IyzicoStage12Outcome>{
    const scope=await this.context(intentId,customerId);
    // T154 G1 / A02: a verified (signed) decline opens a new attempt with its own deterministic
    // identifiers, so the customer may retry with the same or another card. An unresolved attempt
    // is verified first and never followed by a second money movement.
    let attempt=1;
    const latest=await this.latestAuthorizeAttempt(scope);
    if(latest){
      if(latest.record.state==='unknown')
        return this.reconcile(intentId,customerId,latest.record.operationId);
      if(latest.record.state==='declined'&&latest.record.result?.signatureVerified===true){
        if(scope.intentStatus==='pending_authorization')
          await this.repository.apply(intentId,latest.record.operationId);
        const current=scope.intentStatus==='pending_authorization'?await this.context(intentId,customerId):scope;
        attempt=current.intentStatus==='authorization_failed'?latest.attempt+1:latest.attempt;
      }else attempt=latest.attempt;
    }
    const keys=stage12IyzicoOperationKeys(scope,'authorize',initialAuthorizeDiscriminator(attempt));
    const manager=new IyzicoOperationManager(this.adapter,this.repository.store(scope));
    const managed=await manager.authorize({...keys,amount:scope.amount,currency:scope.currency,
      basketId:scope.basketId,...payload});
    // A02: an undetermined provider answer gets one automatic read-only status lookup at once.
    if(managed.result.outcome==='unknown'&&managed.source==='provider'){
      try{return await this.reconcile(intentId,customerId,keys.operationId);}catch{/* settle as unknown */}
    }
    return this.settle(scope,'authorize',managed);
  }

  /** C06: the newest additional-cost direct charge attempt (attempt 1 = historical 'customer-authorized' key). */
  private async latestDirectChargeAttempt(scope:IyzicoStage12Scope){
    const store=this.repository.store(scope);
    let latest:{attempt:number;record:IyzicoOperationRecord}|undefined;
    for(let attempt=1;attempt<=MAX_ADDITIONAL_PAYMENT_ATTEMPTS;attempt++){
      const record=await store.get(
        stage12IyzicoOperationKeys(scope,'direct_charge',directChargeDiscriminator(attempt)).operationId);
      if(!record)return latest;
      latest={attempt,record};
    }
    return latest;
  }

  /** The newest initial PRE_AUTH attempt recorded for this intent (attempt 1 = historical 'initial' key). */
  private async latestAuthorizeAttempt(scope:IyzicoStage12Scope){
    const store=this.repository.store(scope);
    let latest:{attempt:number;record:IyzicoOperationRecord}|undefined;
    for(let attempt=1;attempt<=MAX_AUTHORIZE_ATTEMPT_SCAN;attempt++){
      const record=await store.get(
        stage12IyzicoOperationKeys(scope,'authorize',initialAuthorizeDiscriminator(attempt)).operationId);
      if(!record)return latest;
      latest={attempt,record};
    }
    throw new Error('iyzico_authorize_attempt_scan_limit');
  }

  async directCharge(
    intentId:string,customerId:string,payload:T143DirectChargePayload,
  ):Promise<IyzicoStage12Outcome>{
    const scope=await this.context(intentId,customerId);
    if(scope.purpose!=='additional'||!this.repository.authorizeAdditionalPayment)
      throw new Error('t143_direct_charge_scope_required');
    // T145: a repeated attempt first settles the earlier charge's definite state; it never
    // starts a second charge while that state is unknown.
    // T154 G1 / C06: after a verified, settled decline a new attempt (own identifiers) may follow, at most three
    // in total. The database counts attempts from the immutable journal and refuses anything beyond.
    let attempt=1;
    const latest=await this.latestDirectChargeAttempt(scope);
    if(latest){
      // G13 §5: a report-verified 10051 decline settles the attempt like a signed one (both are applied in the DB).
      const signedDecline=latest.record.state==='declined'&&latest.record.result?.signatureVerified===true||
        latest.record.state==='report_declined';
      if(!signedDecline)return this.reconcileDirectCharge(intentId,customerId);
      // Idempotent settlement of the decline (apply + outcome record, no provider call) before opening another.
      await this.reconcileDirectCharge(intentId,customerId);
      if(latest.attempt>=MAX_ADDITIONAL_PAYMENT_ATTEMPTS)
        throw new IyzicoAttemptsExhaustedError(ADDITIONAL_PAYMENT_EXHAUSTED_MESSAGE);
      attempt=latest.attempt+1;
    }
    const keys=stage12IyzicoOperationKeys(scope,'direct_charge',directChargeDiscriminator(attempt));
    await this.repository.authorizeAdditionalPayment(intentId,customerId,keys.operationId);
    const manager=new IyzicoOperationManager(this.adapter,this.repository.store(scope));
    const managed=await manager.directCharge({...keys,amount:scope.amount,currency:scope.currency,
      basketId:scope.basketId,...payload});
    const settled=await this.settle(scope,'direct_charge',managed);
    // G13 §5: iyzico's own unsigned 10051 failure gets one immediate read-only verification (signed retrieve, then
    // the reporting detail). Anything short of the full evidence leaves the attempt unknown and locked.
    if(settled.result.outcome==='unknown'&&managed.source==='provider'&&managed.result.errorCode==='10051'){
      try{return await this.reconcileDirectCharge(intentId,customerId);}catch{/* stays unknown */}
    }
    return settled;
  }

  async capture(
    intentId:string,customerId:string,payload:Stage12CapturePayload,claimedAmount:string,reservation:string,
  ):Promise<IyzicoStage12Outcome>{
    const scope=await this.context(intentId,customerId);
    if(!scope.paymentId)throw new Error('iyzico_stage12_payment_reference_missing');
    const keys=stage12IyzicoOperationKeys(scope,'capture',payload.jobId);
    const manager=new IyzicoOperationManager(
      this.adapter,this.repository.store(scope,payload.jobId),
    );
    // Only the server's reserved finalization supplies this value. Never use a client amount.
    if(!reservation||!claimedAmount||!this.repository.reservedAmount)throw new Error('reservation_required');
    const amount=canonicalTryAmount(claimedAmount);
    if(tryAmountToMinorUnits(amount)>tryAmountToMinorUnits(canonicalTryAmount(scope.amount)))
      throw new Error('t154_invalid_claim_amount');
    const expected=await this.repository.reservedAmount(intentId,payload.jobId,keys.operationId,reservation);
    if(canonicalTryAmount(expected)!==amount)throw new Error('reservation_amount_mismatch');
    const managed=await manager.capture({...keys,amount,authorizationAmount:scope.amount,currency:scope.currency,
      paymentId:scope.paymentId,basketId:scope.basketId,ip:payload.ip});
    return this.settle(scope,'capture',managed);
  }

  /** Server-owned capture for an accepted/reviewed additional-cost decision. */
  async captureDecision(
    intentId:string,customerId:string,payload:Stage12DecisionCapturePayload,
  ):Promise<IyzicoStage12Outcome>{
    const scope=await this.context(intentId,customerId);
    if(!scope.paymentId)throw new Error('iyzico_stage12_payment_reference_missing');
    const amount=canonicalTryAmount(payload.amount);
    if(Number(amount)<=0||Number(amount)>Number(scope.amount))
      throw new Error('iyzico_stage12_decision_capture_amount_invalid');
    const jobId=serverJobId(payload.jobId);
    const keys=stage12IyzicoOperationKeys(scope,'capture',`decision:${payload.decisionId}`);
    const manager=new IyzicoOperationManager(this.adapter,this.repository.store(scope,jobId));
    const managed=await manager.capture({...keys,amount,authorizationAmount:scope.amount,
      currency:scope.currency,paymentId:scope.paymentId,basketId:scope.basketId,ip:payload.ip});
    return this.settle(scope,'capture',managed);
  }

  async captureCancellation(intentId:string,customerId:string,finalizationId:string,ip:string):Promise<IyzicoStage12Outcome>{
    const scope=await this.context(intentId,customerId);
    if(!scope.paymentId||!this.repository.cancellationContext)throw new Error('t100_cancellation_context_missing');
    const context=await this.repository.cancellationContext(finalizationId,customerId);
    const amount=canonicalTryAmount(context.amount);
    if(context.intentId!==intentId||Number(amount)!==Math.min(100,Number(scope.amount))||!context.jobId)
      throw new Error('t100_cancellation_context_mismatch');
    const keys=stage12IyzicoOperationKeys(scope,'capture',finalizationId);
    const manager=new IyzicoOperationManager(this.adapter,this.repository.store(scope,context.jobId));
    const managed=await manager.capture({...keys,amount,authorizationAmount:scope.amount,currency:scope.currency,paymentId:scope.paymentId,
      basketId:scope.basketId,ip});
    return this.settle(scope,'capture',managed);
  }

  async capturePart(intentId:string,customerId:string,partId:string,ip:string):Promise<IyzicoStage12Outcome>{
    const scope=await this.context(intentId,customerId);
    if(!scope.paymentId||!this.repository.finalizationPartContext)throw new Error('t103_part_context_missing');
    const part=await this.repository.finalizationPartContext(partId,customerId);
    if(part.intentId!==intentId||part.key!==partId)throw new Error('t103_part_context_mismatch');
    const amount=canonicalTryAmount(part.amount),keys=stage12IyzicoOperationKeys(scope,'capture',partId);
    const manager=new IyzicoOperationManager(this.adapter,this.repository.store(scope,part.jobId));
    const managed=await manager.capture({...keys,amount,authorizationAmount:scope.amount,currency:scope.currency,paymentId:scope.paymentId,basketId:scope.basketId,ip});
    return this.settle(scope,'capture',managed);
  }

  async cancel(
    intentId:string,customerId:string,payload:Stage12CancelPayload,
  ):Promise<IyzicoStage12Outcome>{
    const scope=await this.context(intentId,customerId);
    if(!scope.paymentId)throw new Error('iyzico_stage12_payment_reference_missing');
    const {jobId,...cancel}=payload;
    const keys=stage12IyzicoOperationKeys(scope,'cancel','terminal');
    const store=jobId===undefined?this.repository.store(scope):this.repository.store(scope,serverJobId(jobId));
    const manager=new IyzicoOperationManager(this.adapter,store);
    const managed=await manager.cancel({...keys,amount:scope.amount,currency:scope.currency,
      paymentId:scope.paymentId,...cancel});
    return this.settle(scope,'cancel',managed);
  }

  async refund(
    intentId:string,customerId:string,payload:Stage12RefundPayload,
  ):Promise<IyzicoStage12Outcome>{
    const scope=await this.context(intentId,customerId);
    if(!scope.paymentId)throw new Error('iyzico_stage12_payment_reference_missing');
    const keys=stage12IyzicoOperationKeys(scope,'refund',payload.refundKey);
    const store=payload.jobId===undefined?this.repository.store(scope):this.repository.store(scope,serverJobId(payload.jobId));
    const manager=new IyzicoOperationManager(this.adapter,store);
    const managed=await manager.refund({...keys,amount:payload.amount,currency:scope.currency,
      paymentId:scope.paymentId,paymentTransactionId:payload.paymentTransactionId,
      ip:payload.ip,reason:payload.reason,description:payload.description});
    return this.settle(scope,'refund',managed);
  }

  async reconcileAuthorization(intentId:string,customerId:string):Promise<IyzicoStage12Outcome>{
    const scope=await this.context(intentId,customerId);
    const latest=await this.latestAuthorizeAttempt(scope);
    const operationId=latest?.record.operationId??
      stage12IyzicoOperationKeys(scope,'authorize',initialAuthorizeDiscriminator(1)).operationId;
    return this.reconcile(intentId,customerId,operationId);
  }

  /** Fresh signed detail read for an uncertain cancel. This never retries the cancel or settles funds. */
  async observeUnknownCancel(intentId:string,customerId:string,originalOperationId:string):Promise<IyzicoManagedResult>{
    const scope=await this.context(intentId,customerId);
    if(!scope.paymentId)throw new Error('iyzico_stage12_payment_reference_missing');
    const store=this.repository.store(scope);
    const original=await store.get(originalOperationId);
    if(!original||original.operation!=='cancel'||original.state!=='unknown'||
      original.paymentId!==scope.paymentId||original.money.amount!==scope.amount)
      throw new Error('iyzico_stage12_cancel_not_observable');
    const keys=stage12IyzicoOperationKeys(scope,'retrieve',`${originalOperationId}:cancel-check:${randomUUID()}`);
    return new IyzicoOperationManager(this.adapter,store).retrieve({
      ...keys,amount:scope.amount,currency:scope.currency,paymentId:scope.paymentId,basketId:scope.basketId,
    });
  }

  // Read-only provider evidence retrieval; no settlement or payment replay.
  async reconcileEvidence(
    intentId:string,customerId:string,originalOperationId:string,
  ):Promise<IyzicoManagedResult>{
    const scope=await this.context(intentId,customerId);
    const store=this.repository.store(scope);
    const original=await store.get(originalOperationId);
    if(!original||original.state!=='unknown'||
        (original.operation!=='authorize'&&original.operation!=='direct_charge'&&original.operation!=='capture'))
      throw new Error('iyzico_stage12_operation_not_reconcilable');
    const partial=original.operation==='capture'&&original.money.amount!==scope.amount;
    // Mutation identifiers stay deterministic, but every read-only provider lookup must be fresh.
    // Reusing a retrieve identifier would replay a durable `unknown` record and never ask the
    // provider for newer evidence.
    const attempt=`${originalOperationId}:attempt:${randomUUID()}`;
    const keys=stage12IyzicoOperationKeys(scope,'retrieve',partial?`${attempt}:price-v2`:attempt);
    const manager=new IyzicoOperationManager(this.adapter,store);
    const managed=await manager.reconcile(originalOperationId,{
      ...keys,amount:original.money.amount,currency:original.money.currency,...(partial?{authorizationAmount:scope.amount}:{}),
      basketId:original.basketId??scope.basketId,
      ...(original.paymentId?{paymentId:original.paymentId}:
        {paymentConversationId:original.conversationId}),
    });
    return managed;
  }
  /**
   * T145: reconciles the additional-cost direct charge by its own server-derived operation.
   * Unknown → one read-only provider lookup. Signed terminal result not yet applied →
   * idempotent apply/record with no provider call. In flight → nothing is decided.
   */
  async reconcileDirectCharge(intentId:string,customerId:string):Promise<IyzicoStage12Outcome>{
    const scope=await this.context(intentId,customerId);
    if(scope.purpose!=='additional')throw new Error('t143_direct_charge_scope_required');
    const latest=await this.latestDirectChargeAttempt(scope);
    const operationId=latest?.record.operationId??
      stage12IyzicoOperationKeys(scope,'direct_charge',directChargeDiscriminator(1)).operationId;
    const record=await this.repository.store(scope).get(operationId);
    // The store is scoped to this intent/customer; the id is derived from that scope.
    if(!record||record.operation!=='direct_charge'||record.operationId!==operationId)
      throw new Error('t143_direct_charge_not_found');
    if(record.state==='unknown'){
      const reconciled=await this.reconcile(intentId,customerId,operationId);
      if(reconciled.result.outcome!=='unknown')return reconciled;
      return await this.closeDeclineFromReport(scope,record)??reconciled;
    }
    if(record.state==='report_declined')return this.reportDeclinedOutcome(record);
    if((record.state==='succeeded'||record.state==='declined')&&record.result?.signatureVerified===true&&
        record.result.operationId===operationId&&record.result.outcome===record.state)
      return this.settle(scope,'direct_charge',Object.freeze({result:record.result,replayed:true,
        source:'cache' as const,nextAction:'none' as const,automaticReplayAllowed:false as const}));
    throw new Error('t143_direct_charge_not_reconcilable');
  }

  async reconcile(intentId:string,customerId:string,originalOperationId:string):Promise<IyzicoStage12Outcome>{
    const scope=await this.context(intentId,customerId);
    const managed=await this.reconcileEvidence(intentId,customerId,originalOperationId);
    return this.settle(scope,managed.result.operation,managed);
  }
}
