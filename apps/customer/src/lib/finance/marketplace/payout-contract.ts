// T154 A5/A6 — marketplace payout: shared types, parsing of server rows and the payout operation fingerprint.
// Pure module: no I/O, no logging. Raw sub-merchant keys stay in server memory only; they never enter a fingerprint
// (sha256 digests only) and never reach a client.
import {createHash} from 'node:crypto';
import type {TryAmount} from '../iyzico/iyzico-money';

export class PayoutError extends Error{
  constructor(readonly code:string,readonly status:number,message:string){super(message);this.name='PayoutError';}
}

/** item_update: bounded retries with the same target (plan §2.4). item_approve: first try + one bounded retry. */
export const PAYOUT_MAX_UPDATE_ATTEMPTS=3;
export const PAYOUT_MAX_APPROVE_ATTEMPTS=2;
/** Steps one lease may run (retrieve/update/retrieve/approve/retrieve + reserve). */
export const PAYOUT_MAX_STEPS_PER_LEASE=8;

export type PayoutAssignmentState='planned'|'updating'|'updated'|'verified'|'approving'|'approved'|'blocked'|'failed'|'superseded';
export type PayoutPurpose='service'|'additional';

export type PayoutCandidate=Readonly<{
  intentId:string;purpose:PayoutPurpose;serviceRequestId:string;paymentId:string;basketId:string;
  authorizationAmount:string;capturedAmount:string;
}>;

/** One leased assignment (t154_payout_claim_next). targetSubmerchantKey is server-only. */
export type PayoutLease=Readonly<{
  assignmentId:string;leaseToken:string;state:PayoutAssignmentState;purpose:PayoutPurpose;assignmentRevision:number;
  intentId:string;itemId:string;paymentId:string;paymentTransactionId:string;basketId:string|null;
  itemPriceMinor:bigint;paidMinor:bigint;technicianMinor:bigint;submerchantPriceMinor:bigint;
  targetSubmerchantKey:string;serviceCompletedAt:string;approveNotBefore:string;databaseNow:string;
  unresolvedOperations:number;updateAttempts:number;approveAttempts:number;
  /** A6 (B9): releases so far; drives the backoff. */
  attemptCount:number;
}>;

export type PayoutClaim=Readonly<{operationId:string;businessOperationKey:string;conversationId:string;claimToken:string;attempt:number}>;
export type PayoutMutationClaim=Readonly<({kind:'claimed'}&PayoutClaim)|{kind:'refused';code:string;blocked?:boolean}>;
export type PayoutStepState=Readonly<{state:string;code?:string}>;

/** Signed item_retrieve facts for one item, in kuruş; the key only as a sha256 digest. */
export type PayoutObservation=Readonly<{
  paymentTransactionId:string;keySha256:string;priceMinor:bigint;paidMinor:bigint;submerchantPriceMinor:bigint;
  payoutMinor:bigint;transactionStatus:number;phase:'AUTH'|'PRE_AUTH'|'POST_AUTH';
  /** A6 (B6): signed per-item figures, or null when the answer does not carry them. Never guessed. The fee is
   * iyziCommissionMinor + iyziFeeMinor; merchantPayoutMinor nets blockages too and is informational only. */
  feeRate8?:string;feeFixed8?:string;
  /** T154 G10 F01: raw signed subMerchantPayoutAmount (1e-8 TL) and its deviation from payoutMinor. */
  payoutRaw8?:string;payoutDeviation8?:string;
  merchantPayoutMinor:bigint|null;iyziCommissionMinor:bigint|null;iyziFeeMinor:bigint|null;
  blockageMerchantMinor:bigint|null;blockageSubMerchantMinor:bigint|null;
}>;

const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const OP_ID=/^[A-Za-z0-9:_-]{8,128}$/;
const STATES=new Set(['planned','updating','updated','verified','approving','approved','blocked','failed','superseded']);
const ISO=/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}:\d{2})$/;

function invalid():never{throw new PayoutError('payout_record_invalid',503,'Hak ediş kaydı okunamadı.');}
function obj(value:unknown):Record<string,unknown>{
  if(!value||typeof value!=='object'||Array.isArray(value))invalid();
  return value as Record<string,unknown>;
}
function uuid(value:unknown):string{if(typeof value!=='string'||!UUID.test(value))invalid();return value;}
function str(value:unknown,max=200):string{if(typeof value!=='string'||value.length<1||value.length>max)invalid();return value;}
function minor(value:unknown):bigint{
  const text=typeof value==='number'&&Number.isSafeInteger(value)?String(value):typeof value==='string'?value:'';
  if(!/^(0|[1-9]\d{0,15})$/.test(text))invalid();
  return BigInt(text);
}
function count(value:unknown):number{
  const n=typeof value==='number'?value:typeof value==='string'&&/^\d{1,6}$/.test(value)?Number(value):NaN;
  if(!Number.isSafeInteger(n)||n<0)invalid();
  return n;
}
/** Postgres timestamptz JSON ("2026-12-12T10:00:00.123+00:00") normalized to an ISO string the A2 adapter accepts. */
function iso(value:unknown):string{
  if(typeof value!=='string')invalid();
  const normalized=value.replace(' ','T').replace(/([+-]\d{2})$/,'$1:00');
  if(!ISO.test(normalized)||!Number.isFinite(Date.parse(normalized)))invalid();
  return normalized;
}

export function parsePayoutLease(value:unknown):PayoutLease|null{
  if(value===null||value===undefined)return null;
  const r=obj(value);
  if(typeof r.state!=='string'||!STATES.has(r.state)||(r.purpose!=='service'&&r.purpose!=='additional'))invalid();
  const revision=count(r.assignmentRevision);if(revision<1)invalid();
  return Object.freeze({
    assignmentId:uuid(r.assignmentId),leaseToken:uuid(r.leaseToken),state:r.state as PayoutAssignmentState,
    purpose:r.purpose,assignmentRevision:revision,intentId:uuid(r.intentId),itemId:uuid(r.itemId),
    paymentId:str(r.paymentId),paymentTransactionId:str(r.paymentTransactionId),
    basketId:r.basketId===null||r.basketId===undefined?null:str(r.basketId,128),
    itemPriceMinor:minor(r.itemPriceMinor),paidMinor:minor(r.paidMinor),technicianMinor:minor(r.technicianMinor),
    submerchantPriceMinor:minor(r.submerchantPriceMinor),targetSubmerchantKey:str(r.targetSubmerchantKey),
    serviceCompletedAt:iso(r.serviceCompletedAt),approveNotBefore:iso(r.approveNotBefore),databaseNow:iso(r.databaseNow),
    unresolvedOperations:count(r.unresolvedOperations),updateAttempts:count(r.updateAttempts),
    approveAttempts:count(r.approveAttempts),
    attemptCount:r.attemptCount===undefined?0:count(r.attemptCount),
  });
}

export function parsePayoutCandidates(value:unknown):PayoutCandidate[]{
  if(!Array.isArray(value))invalid();
  return value.map(row=>{
    const r=obj(row);
    if(r.purpose!=='service'&&r.purpose!=='additional')invalid();
    const amount=(v:unknown)=>{if(typeof v!=='string'||!/^(0|[1-9]\d{0,11})\.\d{2}$/.test(v))invalid();return v;};
    return Object.freeze({intentId:uuid(r.intentId),purpose:r.purpose,serviceRequestId:uuid(r.serviceRequestId),
      paymentId:str(r.paymentId),basketId:str(r.basketId,128),authorizationAmount:amount(r.authorizationAmount),
      capturedAmount:amount(r.capturedAmount)});
  });
}

export function parsePayoutClaim(value:unknown):PayoutClaim{
  const r=obj(value);
  for(const key of ['operationId','conversationId'] as const)if(typeof r[key]!=='string'||!OP_ID.test(r[key] as string))invalid();
  if(typeof r.businessOperationKey!=='string'||!/^[A-Za-z0-9:_-]{8,200}$/.test(r.businessOperationKey))invalid();
  return Object.freeze({operationId:r.operationId as string,businessOperationKey:r.businessOperationKey,
    conversationId:r.conversationId as string,claimToken:uuid(r.claimToken),attempt:count(r.attempt)});
}

export function parsePayoutMutationClaim(value:unknown):PayoutMutationClaim{
  const r=obj(value);
  if(r.kind==='claimed')return Object.freeze({kind:'claimed' as const,...parsePayoutClaim(r)});
  if(r.kind==='refused'&&typeof r.code==='string'&&/^[a-z0-9_]{3,100}$/.test(r.code))
    return Object.freeze({kind:'refused' as const,code:r.code,...(r.blocked===true?{blocked:true}:{})});
  return invalid();
}

export function parsePayoutStep(value:unknown):PayoutStepState{
  const r=obj(value);
  if(typeof r.state!=='string'||!/^[a-z_]{3,40}$/.test(r.state))invalid();
  return Object.freeze({state:r.state,...(typeof r.code==='string'&&/^[a-z0-9_]{3,100}$/.test(r.code)?{code:r.code}:{})});
}

export function keySha256(key:string):string{return createHash('sha256').update(key,'utf8').digest('hex');}

/**
 * Payout operation fingerprint (requirement A5-9). Binds operation, assignment and its revision, the item, the
 * target sub-merchant (digest only) and both amounts. Any change of target, share or revision gives a new value, and
 * the database refuses a different fingerprint for the same assignment/operation.
 */
export function payoutOperationFingerprint(args:Readonly<{
  operation:'item_update'|'item_approve'|'item_retrieve';assignmentId:string|null;assignmentRevision:number|null;
  intentId:string;paymentTransactionId:string;targetKeySha256:string;submerchantPriceMinor:bigint|null;payoutMinor:bigint|null;
}>):string{
  const payload={version:'t154-payout-v1',operation:args.operation,assignmentId:args.assignmentId??'',
    assignmentRevision:args.assignmentRevision??0,intentId:args.intentId,paymentTransactionId:args.paymentTransactionId,
    targetKeySha256:args.targetKeySha256,submerchantPriceMinor:args.submerchantPriceMinor===null?'':String(args.submerchantPriceMinor),
    payoutMinor:args.payoutMinor===null?'':String(args.payoutMinor)};
  return createHash('sha256').update(JSON.stringify(payload),'utf8').digest('hex');
}

/** Kuruş -> canonical TRY amount ("70.00"); same format the A2 adapter validates. */
export function minorToTryAmount(value:bigint):TryAmount{
  if(typeof value!=='bigint'||value<BigInt(0))throw new PayoutError('payout_record_invalid',503,'Hak ediş kaydı okunamadı.');
  const hundred=BigInt(100);const rest=String(value%hundred).padStart(2,'0');
  return `${value/hundred}.${rest}` as unknown as TryAmount;
}

/** Bounded exponential backoff for a released lease (1 min .. 1 h; A6/B9 reaches the 1 h cap at attempt 7). */
export function payoutBackoffSeconds(attempt:number):number{
  const n=Number.isSafeInteger(attempt)&&attempt>0?Math.min(attempt,7):1;
  return Math.min(60*2**(n-1),3600);
}
