import {decimal8} from './g3-precision';
import type {
  FinanceProviderAdapter,FinanceProviderOperation,FinanceProviderResult,
  MarketplaceItemState,MarketplaceProviderAdapter,MarketplaceProviderOperation,MarketplaceProviderOutcome,MarketplaceProviderResult,
} from '../provider-contract';
import type {IyzicoMarketplaceConfig,IyzicoSandboxConfig} from './iyzico-config-contract';
import {IyzicoError} from './iyzico-errors';
import {canonicalTryAmount,tryAmountToMinorUnits,type TryAmount} from './iyzico-money';
import {verifyIyzicoResponseSignature,type IyzicoSignedOperation} from './iyzico-response-signature';
import {IyzicoClient,type IyzicoMarketplaceClient} from './iyzico-client';
import type {IyzicoTransportResponse} from './iyzico-transport';
import type {
  IyzicoAuthorizeInput,IyzicoCancelInput,IyzicoCaptureInput,IyzicoDirectChargeInput,IyzicoOperationContext,
  IyzicoRefundInput,IyzicoResponse,IyzicoRetrieveInput,
  IyzicoItemApproveInput,IyzicoItemRetrieveInput,IyzicoItemUpdateInput,IyzicoMarketplaceBasketItem,IyzicoPreApprovalEvidence,
  IyzicoSubmerchantCreateInput,IyzicoSubmerchantRetrieveInput,
} from './iyzico-types';

type IyzicoInput=IyzicoAuthorizeInput|IyzicoDirectChargeInput|IyzicoCaptureInput|IyzicoCancelInput|IyzicoRefundInput|IyzicoRetrieveInput;
const idPattern=/^[A-Za-z0-9][A-Za-z0-9._:-]{0,199}$/;
const cancelReasons=new Set(['OTHER','FRAUD','BUYER_REQUEST','DOUBLE_PAYMENT']);

function text(value:unknown):string|undefined{
  return typeof value==='string'&&value.length>0?value:undefined;
}
function nonEmpty(value:unknown,max=500):value is string{
  return typeof value==='string'&&value.trim().length>0&&value.length<=max;
}
function validId(value:unknown):value is string{return typeof value==='string'&&idPattern.test(value);}
function isCanonicalAmount(value:unknown):boolean{
  if(typeof value!=='string')return false;
  try{return canonicalTryAmount(value)===value;}catch{return false;}
}
function invalidInput():never{
  throw new IyzicoError('invalid_operation_input','validation',false,'İyzico işlem girdisi geçersiz.');
}
function assertContext(input:IyzicoOperationContext):void{
  if(!validId(input.operationId)||!validId(input.businessOperationKey)||
      !validId(input.conversationId)||input.currency!=='TRY'||
      !isCanonicalAmount(input.amount))invalidInput();
}
export function assertIyzicoOperationInput(operation:FinanceProviderOperation,input:IyzicoInput):void{
  assertContext(input);
  if('authorizationAmount' in input&&input.authorizationAmount!==undefined&&(!isCanonicalAmount(input.authorizationAmount)||tryAmountToMinorUnits(input.authorizationAmount)<tryAmountToMinorUnits(input.amount)))invalidInput();
  if(operation==='authorize'||operation==='direct_charge'){
    const value=input as IyzicoAuthorizeInput;
    if(!validId(value.basketId)||!Array.isArray(value.basketItems)||value.basketItems.length!==1||
        !value.paymentCard||!value.buyer||!value.shippingAddress||!value.billingAddress)invalidInput();
    const item=value.basketItems[0];
    if(!item||!validId(item.id)||!isCanonicalAmount(item.price)||
        tryAmountToMinorUnits(item.price)!==tryAmountToMinorUnits(value.amount)||
        !nonEmpty(item.name,200)||!nonEmpty(item.category1,200)||
        (item.itemType!=='PHYSICAL'&&item.itemType!=='VIRTUAL'))invalidInput();
    if(!nonEmpty(value.paymentCard.cardHolderName,200)||!nonEmpty(value.paymentCard.cardNumber,32)||
        !nonEmpty(value.paymentCard.expireMonth,2)||!nonEmpty(value.paymentCard.expireYear,4)||
        !nonEmpty(value.paymentCard.cvc,4)||value.paymentCard.registerCard!=='0')invalidInput();
    if(!validId(value.buyer.id)||![value.buyer.name,value.buyer.surname,value.buyer.gsmNumber,
      value.buyer.email,value.buyer.identityNumber,value.buyer.lastLoginDate,value.buyer.registrationDate,
      value.buyer.registrationAddress,value.buyer.ip,value.buyer.city,value.buyer.country].every(v=>nonEmpty(v)))
      invalidInput();
    for(const address of [value.shippingAddress,value.billingAddress])
      if(![address.contactName,address.city,address.country,address.address].every(v=>nonEmpty(v)))invalidInput();
    return;
  }
  if(operation==='retrieve'){
    const value=input as IyzicoRetrieveInput;
    if(!validId(value.basketId)||
        (value.paymentId!==undefined&&!validId(value.paymentId))||
        (value.paymentConversationId!==undefined&&!validId(value.paymentConversationId))||
        (!value.paymentId&&!value.paymentConversationId))invalidInput();
    return;
  }
  if(!('paymentId' in input)||!validId(input.paymentId))invalidInput();
  if(operation==='capture'&&(!('basketId' in input)||!validId(input.basketId)))invalidInput();
  if(operation==='capture'||operation==='cancel'||operation==='refund'){
    if(!('ip' in input)||!nonEmpty(input.ip,64))invalidInput();
  }
  if(operation==='refund'&&(!('paymentTransactionId' in input)||!validId(input.paymentTransactionId)))
    invalidInput();
  if((operation==='cancel'||operation==='refund')&&'reason' in input&&input.reason!==undefined&&
      !cancelReasons.has(input.reason))invalidInput();
  if((operation==='cancel'||operation==='refund')&&'description' in input&&input.description!==undefined&&
      !nonEmpty(input.description,256))invalidInput();
}

function declined(
  operation:FinanceProviderOperation,input:IyzicoOperationContext,response:IyzicoResponse,
  signatureVerified=false,errorCode?:string,
):FinanceProviderResult{
  const providerCode=text(response.errorCode);
  const safeCode=providerCode&&/^[A-Za-z0-9_.:-]{1,100}$/.test(providerCode)?providerCode:undefined;
  return {provider:'iyzico',operation,operationId:input.operationId,conversationId:input.conversationId,
    outcome:'declined',money:{amount:input.amount,currency:input.currency},signatureVerified,
    retryable:response.retryable===true,errorCode:errorCode||safeCode||'provider_declined'};
}
function providerErrorCode(response:IyzicoResponse,fallback:string):string{
  const providerCode=text(response.errorCode);
  return providerCode&&/^[A-Za-z0-9_.:-]{1,100}$/.test(providerCode)?providerCode:fallback;
}
function unknown(
  operation:FinanceProviderOperation,input:IyzicoOperationContext,errorCode:string,retryable=false,
):FinanceProviderResult{
  return {provider:'iyzico',operation,operationId:input.operationId,conversationId:input.conversationId,
    outcome:'unknown',money:{amount:input.amount,currency:input.currency},signatureVerified:false,
    retryable,errorCode};
}
function paymentTransactionId(response:IyzicoResponse):string|undefined{
  const direct=text(response.paymentTransactionId);if(direct)return direct;
  if(!Array.isArray(response.itemTransactions)||response.itemTransactions.length!==1)return undefined;
  const item=response.itemTransactions[0];
  return item&&typeof item==='object'?text((item as Record<string,unknown>).paymentTransactionId):undefined;
}

type SignedOptions=Readonly<{
  expectedPaymentId?:string;
  expectedPrice?:string;
  expectedBasketId?:string;
  expectedTransactionId?:string;
  requireTransactionId?:boolean;
  requirePaidPrice?:boolean;
  requireFraudApproval?:boolean;
  retrieve?:boolean;
  expectedPhase?:'AUTH'|'PRE_AUTH'|'POST_AUTH';
}>;

export class IyzicoSandboxAdapter implements FinanceProviderAdapter<
  IyzicoAuthorizeInput,IyzicoDirectChargeInput,IyzicoCaptureInput,IyzicoCancelInput,IyzicoRefundInput,IyzicoRetrieveInput
>{
  constructor(private readonly config:IyzicoSandboxConfig,private readonly client:IyzicoClient){}

  private normalizeSigned(
    operation:IyzicoSignedOperation,input:IyzicoOperationContext,
    transport:IyzicoTransportResponse,options:SignedOptions,
  ):FinanceProviderResult{
    const response=transport.body;
    if(transport.trust!=='pinned_https_sandbox')
      return unknown(operation,input,'untrusted_provider_transport');
    if(response.status==='failure'){
      if(transport.httpStatus>=500)return unknown(operation,input,'provider_http_error',true);
      if(response.conversationId!==input.conversationId)return unknown(operation,input,'conversation_mismatch');
      // iyzico error responses do not carry the signed payment fields required by the
      // documented response-HMAC contract. Persist them as unknown rather than an
      // unverified terminal decline; explicit reconciliation can safely retry a read.
      return unknown(operation,input,providerErrorCode(response,'unverified_provider_failure'),
        response.retryable===true);
    }
    if(transport.httpStatus<200||transport.httpStatus>=300)
      return unknown(operation,input,'provider_http_error',transport.httpStatus>=500);
    if(response.status!=='success')return unknown(operation,input,'invalid_provider_status');
    if(response.conversationId!==input.conversationId)return unknown(operation,input,'conversation_mismatch');
    if(!verifyIyzicoResponseSignature(operation,response,this.config.secretKey))
      return unknown(operation,input,'invalid_response_signature');

    const paymentId=text(response.paymentId);
    if(!paymentId)return unknown(operation,input,'missing_provider_reference');
    if(options.expectedPaymentId&&paymentId!==options.expectedPaymentId)
      return unknown(operation,input,'payment_reference_mismatch');
    if(options.expectedBasketId&&response.basketId!==options.expectedBasketId)
      return unknown(operation,input,'basket_reference_mismatch');

    const transactionId=paymentTransactionId(response);
    if(options.requireTransactionId&&!transactionId)
      return unknown(operation,input,'missing_provider_reference');
    if(options.expectedTransactionId&&transactionId!==options.expectedTransactionId)
      return unknown(operation,input,'transaction_reference_mismatch');

    try{
      if(response.currency!==input.currency||canonicalTryAmount(String(response.price))!==(options.expectedPrice??input.amount))
        return unknown(operation,input,'provider_amount_mismatch');
      if(options.requirePaidPrice&&canonicalTryAmount(String(response.paidPrice))!==input.amount)
        return unknown(operation,input,'provider_amount_mismatch');
    }catch{return unknown(operation,input,'invalid_provider_amount');}

    if(options.retrieve){
      const state=text(response.paymentStatus);
      if(state==='FAILURE')return declined(operation,input,response,true,'provider_payment_failed');
      if(state!=='SUCCESS')return unknown(operation,input,'unresolved_payment_status');
    }
    if(options.requireFraudApproval){
      const fraud=Number(response.fraudStatus);
      if(fraud===-1)return declined(operation,input,response,true,'provider_fraud_declined');
      if(fraud!==1)return unknown(operation,input,'provider_fraud_review');
    }
    const phase=text(response.phase);
    // Official response HMAC omits phase/paymentStatus/fraudStatus. These fields are trusted only
    // together with the redirect-disabled, pinned Sandbox HTTPS transport above.
    if(options.expectedPhase&&phase!==options.expectedPhase)
      return unknown(operation,input,'provider_phase_mismatch');
    if(options.retrieve&&phase!=='AUTH'&&phase!=='PRE_AUTH'&&phase!=='POST_AUTH')
      return unknown(operation,input,'invalid_provider_phase');
    return {provider:'iyzico',operation,operationId:input.operationId,conversationId:input.conversationId,
      outcome:'succeeded',money:{amount:input.amount,currency:input.currency},paymentId,
      paymentTransactionId:transactionId,hostReference:text(response.hostReference),signatureVerified:true,
      providerPhase:phase==='AUTH'||phase==='PRE_AUTH'||phase==='POST_AUTH'?phase:undefined,retryable:false};
  }

  private normalizeCancel(input:IyzicoCancelInput,transport:IyzicoTransportResponse):FinanceProviderResult{
    const response=transport.body;
    if(transport.trust!=='pinned_https_sandbox')
      return unknown('cancel',input,'untrusted_provider_transport');
    if(response.status==='failure'){
      if(transport.httpStatus>=500)return unknown('cancel',input,'provider_http_error',true);
      if(response.conversationId!==input.conversationId)return unknown('cancel',input,'conversation_mismatch');
      return unknown('cancel',input,providerErrorCode(response,'unverified_provider_failure'),
        response.retryable===true);
    }
    if(transport.httpStatus<200||transport.httpStatus>=300)
      return unknown('cancel',input,'provider_http_error',transport.httpStatus>=500);
    if(response.status!=='success')return unknown('cancel',input,'invalid_provider_status');
    if(response.conversationId!==input.conversationId)return unknown('cancel',input,'conversation_mismatch');
    if(response.paymentId!==input.paymentId)return unknown('cancel',input,'payment_reference_mismatch');
    try{
      if(response.currency!==input.currency||canonicalTryAmount(String(response.price))!==input.amount)
        return unknown('cancel',input,'provider_amount_mismatch');
    }catch{return unknown('cancel',input,'invalid_provider_amount');}
    // iyzico does not document a response-signature formula for /payment/cancel.
    // Reconciliation must confirm the provider state before this can become succeeded.
    return unknown('cancel',input,'unsigned_cancel_response');
  }

  private async safely(
    operation:FinanceProviderOperation,input:IyzicoInput,call:()=>Promise<IyzicoTransportResponse>,
    normalize:(response:IyzicoTransportResponse)=>FinanceProviderResult,
  ):Promise<FinanceProviderResult>{
    try{
      assertIyzicoOperationInput(operation,input);
      return normalize(await call());
    }catch(error){
      if(error instanceof IyzicoError)return unknown(operation,input,error.code,error.retryable);
      return unknown(operation,input,'iyzico_unexpected_error');
    }
  }

  authorize(input:IyzicoAuthorizeInput){
    return this.safely('authorize',input,()=>this.client.authorize(input),response=>
      this.normalizeSigned('authorize',input,response,{expectedBasketId:input.basketId,
        requireTransactionId:true,requirePaidPrice:true,requireFraudApproval:true,expectedPhase:'PRE_AUTH'}));
  }
  directCharge(input:IyzicoDirectChargeInput){
    return this.safely('direct_charge',input,()=>this.client.directCharge(input),response=>
      this.normalizeSigned('direct_charge',input,response,{expectedBasketId:input.basketId,
        requireTransactionId:true,requirePaidPrice:true,requireFraudApproval:true,expectedPhase:'AUTH'}));
  }
  capture(input:IyzicoCaptureInput){
    return this.safely('capture',input,()=>this.client.capture(input),response=>
      this.normalizeSigned('capture',input,response,{expectedPrice:input.authorizationAmount,expectedPaymentId:input.paymentId,
        expectedBasketId:input.basketId,requirePaidPrice:true,expectedPhase:'POST_AUTH'}));
  }
  cancel(input:IyzicoCancelInput){
    return this.safely('cancel',input,()=>this.client.cancel(input),response=>this.normalizeCancel(input,response));
  }
  refund(input:IyzicoRefundInput){
    return this.safely('refund',input,()=>this.client.refund(input),response=>
      this.normalizeSigned('refund',input,response,{expectedPaymentId:input.paymentId,
        expectedTransactionId:input.paymentTransactionId,requireTransactionId:true}));
  }
  retrieve(input:IyzicoRetrieveInput){
    return this.safely('retrieve',input,()=>this.client.retrieve(input),response=>
      this.normalizeSigned('retrieve',input,response,{expectedPrice:input.authorizationAmount,expectedPaymentId:input.paymentId,
        expectedBasketId:input.basketId,requirePaidPrice:true,requireFraudApproval:true,retrieve:true}));
  }
}

// =====================================================================================================================
// T154 A2 — iyzico marketplace (Option A) adapter. Additive: IyzicoSandboxAdapter above is unchanged.
//
// Trust model (T153 evidence):
// - PUT /payment/item, item/approve and /onboarding/submerchant* answers carry NO response signature. A success answer is
//   at most "accepted_unverified" and is never final.
// - Only a signed POST /payment/detail (item_retrieve) can confirm an item state. Item-level fields are outside the
//   payment-level HMAC; like phase/paymentStatus they are trusted only together with the pinned, redirect-disabled
//   Sandbox HTTPS transport and the verified payment-level signature.
// - Deterministic refusals 5225 (update during PRE_AUTH) and 5223 (update/approve after approval) are "declined"; every
//   other failure is "unknown" and must be reconciled with item_retrieve, never replayed blindly.
// =====================================================================================================================

/** iyzico transactionStatus values observed in T153. */
export const IYZICO_ITEM_STATUS=Object.freeze({awaitingApproval:1,approved:2});
/** Payout approval is allowed no earlier than 24 h after verified service completion. */
export const MARKETPLACE_PAYOUT_HOLD_MS=24*60*60*1000;
/** A pre-approval verification older than this cannot authorize an approve call. */
export const MARKETPLACE_EVIDENCE_MAX_AGE_MS=10*60*1000;
const CLOCK_SKEW_MS=60*1000;
const DETERMINISTIC_DECLINES:ReadonlySet<string>=new Set(['5225','5223']);
const submerchantTypes=new Set(['PERSONAL','PRIVATE_COMPANY','LIMITED_OR_JOINT_STOCK_COMPANY']);
const keyPattern=/^[A-Za-z0-9+/=._:-]{1,200}$/;

type MarketplaceContext=Readonly<{operationId:string;businessOperationKey:string;conversationId:string}>;
type MarketplaceInput=IyzicoItemUpdateInput|IyzicoItemApproveInput|IyzicoSubmerchantCreateInput|
  IyzicoSubmerchantRetrieveInput|IyzicoItemRetrieveInput;

function marketplaceInvalid():never{
  throw new IyzicoError('invalid_marketplace_input','validation',false,'Pazaryeri işlem girdisi geçersiz.');
}
function validKey(value:unknown):value is string{return typeof value==='string'&&keyPattern.test(value);}
function isoMs(value:unknown):number{
  if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}:\d{2})$/.test(value))
    marketplaceInvalid();
  const ms=Date.parse(value);
  if(!Number.isFinite(ms))marketplaceInvalid();
  return ms;
}
function zeroOrPositiveAmount(value:unknown):boolean{
  if(typeof value!=='string')return false;
  try{return canonicalTryAmount(value,true)===value;}catch{return false;}
}

export function assertIyzicoMarketplaceInput(operation:MarketplaceProviderOperation,input:MarketplaceInput):void{
  const context=input as MarketplaceContext;
  if(!validId(context.operationId)||!validId(context.businessOperationKey)||!validId(context.conversationId))
    marketplaceInvalid();
  if(operation==='item_update'){
    const value=input as IyzicoItemUpdateInput;
    if(!validId(value.paymentTransactionId)||!validKey(value.subMerchantKey)||!zeroOrPositiveAmount(value.subMerchantPrice))
      marketplaceInvalid();
    return;
  }
  if(operation==='item_approve'){
    const value=input as IyzicoItemApproveInput;
    if(!validId(value.paymentTransactionId))marketplaceInvalid();
    isoMs(value.serviceCompletedAt);isoMs(value.now);
    return;
  }
  if(operation==='submerchant_create'){
    const value=input as IyzicoSubmerchantCreateInput;
    if(!validId(value.subMerchantExternalId)||!submerchantTypes.has(value.subMerchantType)||
        ![value.name,value.email,value.gsmNumber,value.address,value.iban].every(v=>nonEmpty(v,256)))marketplaceInvalid();
    if(value.subMerchantType==='PERSONAL'&&
        ![value.contactName,value.contactSurname,value.identityNumber].every(v=>nonEmpty(v,256)))marketplaceInvalid();
    if(value.subMerchantType!=='PERSONAL'&&
        ![value.taxOffice,value.legalCompanyTitle].every(v=>nonEmpty(v,256)))marketplaceInvalid();
    return;
  }
  if(operation==='submerchant_retrieve'){
    if(!validId((input as IyzicoSubmerchantRetrieveInput).subMerchantExternalId))marketplaceInvalid();
    return;
  }
  const value=input as IyzicoItemRetrieveInput;
  if(!validId(value.paymentId)||!validId(value.basketId)||!isCanonicalAmount(value.authorizationAmount)||
      !zeroOrPositiveAmount(value.capturedAmount)||
      tryAmountToMinorUnits(value.capturedAmount)>tryAmountToMinorUnits(value.authorizationAmount))marketplaceInvalid();
}

/**
 * Marketplace basket item check (A4 will build the basket; A2 only validates it). In marketplace mode every item must
 * carry a sub-merchant key and a sub-merchant price between 0 and the item price.
 */
export function assertMarketplaceBasketItem(item:IyzicoMarketplaceBasketItem):void{
  if(!item||!validId(item.id)||!isCanonicalAmount(item.price)||!validKey(item.subMerchantKey)||
      !zeroOrPositiveAmount(item.subMerchantPrice)||
      tryAmountToMinorUnits(item.subMerchantPrice)>tryAmountToMinorUnits(item.price))marketplaceInvalid();
}

/**
 * T154 S1: iyzico /payment/detail writes amounts with up to 8 decimals (e.g. "1322.50000000", "35.70630000").
 * Splits a provider decimal into whole kuruş and the sub-kuruş remainder; anything not a plain non-negative
 * decimal throws. Trailing zeros are exact, so they never change the value.
 */
function providerDecimal(value:unknown):{minor:bigint;subKurus:boolean}{
  const textValue=typeof value==='number'&&Number.isFinite(value)?String(value):typeof value==='string'?value:'';
  const match=/^(0|[1-9]\d{0,11})(?:\.(\d{1,12}))?$/.exec(textValue);
  if(!match)throw new IyzicoError('invalid_amount','validation',false,'Para tutarı geçersiz.');
  const fraction=match[2]??'';
  const kurus=fraction.slice(0,2).padEnd(2,'0');
  return {minor:tryAmountToMinorUnits(canonicalTryAmount(`${match[1]}.${kurus}`,true)),subKurus:/[1-9]/.test(fraction.slice(2))};
}
/** An amount that must be exact in kuruş (price, paid price, sub-merchant price and payout). Sub-kuruş throws. */
function minorFromProvider(value:unknown):bigint{
  const parsed=providerDecimal(value);
  if(parsed.subKurus)throw new IyzicoError('invalid_amount','validation',false,'Para tutarı geçersiz.');
  return parsed.minor;
}
function optionalMinor(value:unknown):bigint|undefined{
  return value===undefined||value===null||value===''?undefined:minorFromProvider(value);
}
/**
 * T154 G10 F01: iyzico computes subMerchantPayoutAmount in floating point (Sandbox: 1351.50000006, 1388.63000004).
 * Only this field may deviate from whole kuruş, and only by at most 0,0001 TL (10 000 units of 1e-8). The value is
 * rounded half-up to kuruş, the raw 1e-8 value and the deviation are kept for evidence. A larger remainder (for
 * example 0,004 TL or a real 0,01 TL difference) is never rounded away: it still throws and the step stays unknown.
 * Price, paid price and sub-merchant price stay exact (minorFromProvider).
 */
export const PROVIDER_PAYOUT_TOLERANCE_8=BigInt(10000);
const UNITS8_PER_KURUS=BigInt(1000000);
export function providerUnits8(value:unknown):bigint{
  const textValue=typeof value==='number'&&Number.isFinite(value)?String(value):typeof value==='string'?value:'';
  const match=/^(0|[1-9]\d{0,11})(?:\.(\d{1,12}))?$/.exec(textValue);
  if(!match)throw new IyzicoError('invalid_amount','validation',false,'Para tutarı geçersiz.');
  const fraction=match[2]??'';
  if(/[1-9]/.test(fraction.slice(8)))throw new IyzicoError('invalid_amount','validation',false,'Para tutarı geçersiz.');
  return BigInt(match[1])*BigInt(100000000)+BigInt(fraction.slice(0,8).padEnd(8,'0'));
}
export function payoutFromProvider(value:unknown):{minor:bigint;raw8:bigint;deviation8:bigint}{
  const raw8=providerUnits8(value);
  const minor=(raw8+UNITS8_PER_KURUS/BigInt(2))/UNITS8_PER_KURUS;
  const deviation8=raw8-minor*UNITS8_PER_KURUS;
  if(deviation8>PROVIDER_PAYOUT_TOLERANCE_8||-deviation8>PROVIDER_PAYOUT_TOLERANCE_8)
    throw new IyzicoError('invalid_amount','validation',false,'Para tutarı geçersiz.');
  return {minor,raw8,deviation8};
}
function optionalPayout(value:unknown){
  return value===undefined||value===null||value===''?undefined:payoutFromProvider(value);
}
/**
 * Informational figures (iyzico commission, fee, merchant payout, blockage). They are stored in whole kuruş, so a
 * sub-kuruş value is left unobserved (undefined) rather than rounded: the A6 ledger then opens
 * marketplace_fee_unobserved instead of booking a guessed fee. A malformed value still throws.
 */
function informationalMinor(value:unknown):bigint|undefined{
  if(value===undefined||value===null||value==='')return undefined;
  const parsed=providerDecimal(value);
  return parsed.subKurus?undefined:parsed.minor;
}
function itemAmount<T>(read:()=>T):T{
  try{return read();}catch{throw new IyzicoError('invalid_item_amount','validation',false,'Kalem tutarı okunamadı.');}
}

/** Parses itemTransactions of a /payment/detail body. Throws IyzicoError on any malformed row. */
export function parseIyzicoItemTransactions(response:IyzicoResponse):MarketplaceItemState[]{
  if(!Array.isArray(response.itemTransactions)||response.itemTransactions.length===0)
    throw new IyzicoError('invalid_item_transactions','validation',false,'Kalem bilgisi okunamadı.');
  return response.itemTransactions.map(row=>{
    if(!row||typeof row!=='object')
      throw new IyzicoError('invalid_item_transactions','validation',false,'Kalem bilgisi okunamadı.');
    const item=row as Record<string,unknown>;
    const ptx=text(item.paymentTransactionId)??(typeof item.paymentTransactionId==='number'?String(item.paymentTransactionId):undefined);
    if(!ptx||!validId(ptx))throw new IyzicoError('invalid_item_transactions','validation',false,'Kalem bilgisi okunamadı.');
    const status=item.transactionStatus===undefined?undefined:Number(item.transactionStatus);
    if(status!==undefined&&!Number.isSafeInteger(status))
      throw new IyzicoError('invalid_item_transactions','validation',false,'Kalem bilgisi okunamadı.');
    const key=text(item.subMerchantKey);
    const priceMinor=itemAmount(()=>minorFromProvider(item.price));
    const paidPriceMinor=itemAmount(()=>minorFromProvider(item.paidPrice));
    const subMerchantPriceMinor=itemAmount(()=>optionalMinor(item.subMerchantPrice));
    const payout=itemAmount(()=>optionalPayout(item.subMerchantPayoutAmount));
    const subMerchantPayoutMinor=payout?.minor;
    const merchantPayoutMinor=itemAmount(()=>informationalMinor(item.merchantPayoutAmount));
    const feeRate8=typeof item.iyziCommissionRateAmount==='string'?itemAmount(()=>decimal8(item.iyziCommissionRateAmount)?.toString()):undefined;
    const feeFixed8=typeof item.iyziCommissionFee==='string'?itemAmount(()=>decimal8(item.iyziCommissionFee)?.toString()):undefined;
    const iyziCommissionMinor=itemAmount(()=>informationalMinor(item.iyziCommissionRateAmount));
    const iyziFeeMinor=itemAmount(()=>informationalMinor(item.iyziCommissionFee));
    const blockageMerchantMinor=itemAmount(()=>informationalMinor(item.blockageRateAmountMerchant));
    const blockageSubMerchantMinor=itemAmount(()=>informationalMinor(item.blockageRateAmountSubMerchant));
    return Object.freeze({
      ...(text(item.itemId)?{itemId:text(item.itemId)}:{}),
      paymentTransactionId:ptx,
      ...(status!==undefined?{transactionStatus:status}:{}),
      priceMinor,
      paidPriceMinor,
      ...(key?{subMerchantKey:key}:{}),
      ...(subMerchantPriceMinor!==undefined?{subMerchantPriceMinor}:{}),
      ...(subMerchantPayoutMinor!==undefined?{subMerchantPayoutMinor}:{}),
      ...(payout&&payout.deviation8!==BigInt(0)?{subMerchantPayoutRaw8:payout.raw8.toString(),subMerchantPayoutDeviation8:payout.deviation8.toString()}:{}),
      ...(merchantPayoutMinor!==undefined?{merchantPayoutMinor}:{}),
      ...(feeRate8!==undefined?{feeRate8}:{}),...(feeFixed8!==undefined?{feeFixed8}:{}),
      ...(iyziCommissionMinor!==undefined?{iyziCommissionMinor}:{}),
      ...(iyziFeeMinor!==undefined?{iyziFeeMinor}:{}),
      ...(blockageMerchantMinor!==undefined?{blockageMerchantMinor}:{}),
      ...(blockageSubMerchantMinor!==undefined?{blockageSubMerchantMinor}:{}),
    });
  });
}

/**
 * Commission split in integer kuruş (binding T154 decisions):
 * - main service: technician 70 % (7000 bps), HizmetPey 30 %, rounding half_up_technician = (t*7000+5000)/10000;
 * - approved additional cost: technician 100 %, HizmetPey 0 %.
 * iyzico fees are borne by HizmetPey and never reduce the technician share. Matches A1 finance_marketplace_split.
 */
export function marketplaceTechnicianShareMinor(mainServiceMinor:bigint,additionalCostMinor:bigint=BigInt(0)):bigint{
  if(typeof mainServiceMinor!=='bigint'||typeof additionalCostMinor!=='bigint'||
      mainServiceMinor<BigInt(0)||additionalCostMinor<BigInt(0))marketplaceInvalid();
  return (mainServiceMinor*BigInt(7000)+BigInt(5000))/BigInt(10000)+additionalCostMinor;
}
export function minorUnitsToTryAmount(minor:bigint):TryAmount{
  if(typeof minor!=='bigint'||minor<BigInt(0))marketplaceInvalid();
  const fraction=(minor%BigInt(100)).toString().padStart(2,'0');
  return canonicalTryAmount(`${minor/BigInt(100)}.${fraction}`,true);
}

// Evidence objects are only minted by verifyMarketplaceItem; approve refuses anything else (no forged literals).
const issuedEvidence=new WeakSet<object>();

export type MarketplaceItemExpectation=Readonly<{
  paymentTransactionId:string;
  subMerchantKey:string;
  subMerchantPriceMinor:bigint;
  /** Expected technician payout. Required when paidPrice differs from price (partial capture); otherwise = subMerchantPrice. */
  expectedPayoutMinor?:bigint;
  /** pre_approval: item must still await approval (1). post_approval: item must be approved (2). */
  stage:'pre_approval'|'post_approval';
  now:string;
}>;
export type MarketplaceItemVerification=
  Readonly<{ok:true;item:MarketplaceItemState;evidence:IyzicoPreApprovalEvidence}>|
  Readonly<{ok:false;reason:string}>;

/** Compares a signed item_retrieve result with the intended target. Any doubt blocks approval. */
export function verifyMarketplaceItem(
  result:MarketplaceProviderResult,expected:MarketplaceItemExpectation,
):MarketplaceItemVerification{
  const fail=(reason:string)=>Object.freeze({ok:false as const,reason});
  if(result.operation!=='item_retrieve'||result.outcome!=='verified'||result.signatureVerified!==true)
    return fail('unverified_provider_state');
  if(result.providerPhase!=='POST_AUTH'&&result.providerPhase!=='AUTH')return fail('item_not_capturable_phase');
  const matches=(result.items??[]).filter(item=>item.paymentTransactionId===expected.paymentTransactionId);
  if(matches.length!==1)return fail('item_not_found');
  const item=matches[0];
  if(item.subMerchantKey!==expected.subMerchantKey)return fail('submerchant_mismatch');
  if(item.subMerchantPriceMinor!==expected.subMerchantPriceMinor)return fail('submerchant_price_mismatch');
  const payout=expected.expectedPayoutMinor??(item.paidPriceMinor===item.priceMinor?expected.subMerchantPriceMinor:undefined);
  if(payout===undefined)return fail('payout_unverifiable');
  if(item.subMerchantPayoutMinor!==payout)return fail('payout_amount_mismatch');
  const wanted=expected.stage==='pre_approval'?IYZICO_ITEM_STATUS.awaitingApproval:IYZICO_ITEM_STATUS.approved;
  if(item.transactionStatus!==wanted)return fail('item_status_mismatch');
  let verifiedAt:string;
  try{isoMs(expected.now);verifiedAt=expected.now;}catch{return fail('invalid_clock');}
  const evidence:IyzicoPreApprovalEvidence=Object.freeze({verified:true,paymentTransactionId:item.paymentTransactionId,
    subMerchantKey:expected.subMerchantKey,subMerchantPayoutMinor:payout,verifiedAt});
  if(expected.stage==='pre_approval')issuedEvidence.add(evidence);
  return Object.freeze({ok:true as const,item,evidence});
}

export class IyzicoMarketplaceAdapter implements MarketplaceProviderAdapter<
  IyzicoItemUpdateInput,IyzicoItemApproveInput,IyzicoSubmerchantCreateInput,IyzicoSubmerchantRetrieveInput,IyzicoItemRetrieveInput
>{
  constructor(
    private readonly config:IyzicoSandboxConfig,
    private readonly marketplace:IyzicoMarketplaceConfig,
    private readonly client:IyzicoMarketplaceClient,
  ){}

  private result(
    operation:MarketplaceProviderOperation,input:MarketplaceContext,outcome:MarketplaceProviderOutcome,
    extra:Partial<MarketplaceProviderResult>={},
  ):MarketplaceProviderResult{
    return Object.freeze({provider:'iyzico' as const,operation,operationId:input.operationId,conversationId:input.conversationId,
      outcome,signatureVerified:false,retryable:false,...extra});
  }
  private unknownResult(operation:MarketplaceProviderOperation,input:MarketplaceContext,errorCode:string,retryable=false){
    return this.result(operation,input,'unknown',{errorCode,retryable});
  }
  private refused(operation:MarketplaceProviderOperation,input:MarketplaceContext,errorCode:string){
    // Local refusal: nothing was sent to the provider.
    return this.result(operation,input,'declined',{errorCode});
  }

  /** Shared envelope checks for unsigned marketplace answers. Returns a final result or the trusted success body. */
  private envelope(
    operation:MarketplaceProviderOperation,input:MarketplaceContext,transport:IyzicoTransportResponse,
  ):MarketplaceProviderResult|IyzicoResponse{
    const response=transport.body;
    if(transport.trust!=='pinned_https_sandbox')return this.unknownResult(operation,input,'untrusted_provider_transport');
    if(response.status==='failure'){
      if(transport.httpStatus>=500)return this.unknownResult(operation,input,'provider_http_error',true);
      if(response.conversationId!==input.conversationId)return this.unknownResult(operation,input,'conversation_mismatch');
      const code=providerErrorCode(response,'unverified_provider_failure');
      if(DETERMINISTIC_DECLINES.has(code))return this.result(operation,input,'declined',{errorCode:code});
      return this.unknownResult(operation,input,code,response.retryable===true);
    }
    if(transport.httpStatus<200||transport.httpStatus>=300)
      return this.unknownResult(operation,input,'provider_http_error',transport.httpStatus>=500);
    if(response.status!=='success')return this.unknownResult(operation,input,'invalid_provider_status');
    if(response.conversationId!==input.conversationId)return this.unknownResult(operation,input,'conversation_mismatch');
    return response;
  }

  private async run(
    operation:MarketplaceProviderOperation,input:MarketplaceInput,
    precheck:()=>MarketplaceProviderResult|undefined,
    call:()=>Promise<IyzicoTransportResponse>,
    normalize:(transport:IyzicoTransportResponse)=>MarketplaceProviderResult,
  ):Promise<MarketplaceProviderResult>{
    const context=input as MarketplaceContext;
    if(this.marketplace.enabled!==true)return this.refused(operation,context,'marketplace_disabled');
    let dispatched=false;
    try{
      assertIyzicoMarketplaceInput(operation,input);
      const refusal=precheck();
      if(refusal)return refusal;
      dispatched=true;
      return normalize(await call());
    }catch(error){
      if(error instanceof IyzicoError){
        // Configuration errors (simulation lock, endpoint allowlist) are raised before any fetch. Validation errors are
        // final only if the call was never handed to the transport; every post-dispatch error stays unknown.
        if(error.kind==='configuration'||(!dispatched&&error.kind==='validation'))
          return this.refused(operation,context,error.code);
        return this.unknownResult(operation,context,error.code,error.retryable);
      }
      return this.unknownResult(operation,context,'iyzico_unexpected_error');
    }
  }

  itemUpdate(input:IyzicoItemUpdateInput){
    return this.run('item_update',input,()=>undefined,()=>this.client.itemUpdate(input),transport=>{
      const body=this.envelope('item_update',input,transport);
      if(!('status' in body))return body as MarketplaceProviderResult;
      const ptx=text(body.paymentTransactionId)??(typeof body.paymentTransactionId==='number'?String(body.paymentTransactionId):undefined);
      try{
        if(ptx!==input.paymentTransactionId||body.subMerchantKey!==input.subMerchantKey||
            minorFromProvider(body.subMerchantPrice)!==tryAmountToMinorUnits(input.subMerchantPrice))
          return this.unknownResult('item_update',input,'item_update_echo_mismatch');
      }catch{return this.unknownResult('item_update',input,'invalid_provider_amount');}
      return this.result('item_update',input,'accepted_unverified',{paymentTransactionId:ptx,errorCode:'unsigned_item_update'});
    });
  }

  itemApprove(input:IyzicoItemApproveInput){
    return this.run('item_approve',input,()=>{
      const now=isoMs(input.now);
      if(now-isoMs(input.serviceCompletedAt)<MARKETPLACE_PAYOUT_HOLD_MS)
        return this.refused('item_approve',input,'payout_hold_24h');
      const evidence=input.evidence;
      if(!evidence||typeof evidence!=='object'||!issuedEvidence.has(evidence)||evidence.verified!==true)
        return this.refused('item_approve',input,'missing_pre_approval_evidence');
      if(evidence.paymentTransactionId!==input.paymentTransactionId)
        return this.refused('item_approve',input,'evidence_transaction_mismatch');
      const age=now-isoMs(evidence.verifiedAt);
      if(age<-CLOCK_SKEW_MS||age>MARKETPLACE_EVIDENCE_MAX_AGE_MS)
        return this.refused('item_approve',input,'stale_pre_approval_evidence');
      return undefined;
    },()=>this.client.itemApprove(input),transport=>{
      const body=this.envelope('item_approve',input,transport);
      if(!('status' in body))return body as MarketplaceProviderResult;
      const ptx=text(body.paymentTransactionId)??(typeof body.paymentTransactionId==='number'?String(body.paymentTransactionId):undefined);
      if(ptx!==input.paymentTransactionId)return this.unknownResult('item_approve',input,'transaction_reference_mismatch');
      return this.result('item_approve',input,'accepted_unverified',{paymentTransactionId:ptx,errorCode:'unsigned_item_approve'});
    });
  }

  submerchantCreate(input:IyzicoSubmerchantCreateInput){
    return this.run('submerchant_create',input,()=>undefined,()=>this.client.submerchantCreate(input),transport=>{
      const body=this.envelope('submerchant_create',input,transport);
      if(!('status' in body))return body as MarketplaceProviderResult;
      const key=text(body.subMerchantKey);
      if(!validKey(key))return this.unknownResult('submerchant_create',input,'missing_provider_reference');
      return this.result('submerchant_create',input,'accepted_unverified',{errorCode:'unsigned_submerchant_response',
        submerchant:Object.freeze({subMerchantKey:key,subMerchantExternalId:input.subMerchantExternalId,
          subMerchantType:input.subMerchantType})});
    });
  }

  submerchantRetrieve(input:IyzicoSubmerchantRetrieveInput){
    return this.run('submerchant_retrieve',input,()=>undefined,()=>this.client.submerchantRetrieve(input),transport=>{
      const body=this.envelope('submerchant_retrieve',input,transport);
      if(!('status' in body))return body as MarketplaceProviderResult;
      if(body.subMerchantExternalId!==input.subMerchantExternalId)
        return this.unknownResult('submerchant_retrieve',input,'submerchant_reference_mismatch');
      const key=text(body.subMerchantKey);
      if(!validKey(key))return this.unknownResult('submerchant_retrieve',input,'missing_provider_reference');
      const last4=(value:unknown)=>{const digits=typeof value==='string'?value.replace(/\D/g,''):'';
        return digits.length>=4?digits.slice(-4):undefined;};
      const type=text(body.subMerchantType);
      return this.result('submerchant_retrieve',input,'accepted_unverified',{errorCode:'unsigned_submerchant_response',
        submerchant:Object.freeze({subMerchantKey:key,subMerchantExternalId:input.subMerchantExternalId,
          ...(type&&submerchantTypes.has(type)?{subMerchantType:type}:{}),
          ...(last4(body.iban)?{ibanLast4:last4(body.iban)}:{}),
          ...(last4(body.identityNumber)?{identityLast4:last4(body.identityNumber)}:{})})});
    });
  }

  itemRetrieve(input:IyzicoItemRetrieveInput){
    return this.run('item_retrieve',input,()=>undefined,()=>this.client.itemRetrieve(input),transport=>{
      const response=transport.body;
      const op='item_retrieve' as const;
      if(transport.trust!=='pinned_https_sandbox')return this.unknownResult(op,input,'untrusted_provider_transport');
      if(response.status==='failure')
        return this.unknownResult(op,input,transport.httpStatus>=500?'provider_http_error':
          providerErrorCode(response,'unverified_provider_failure'),transport.httpStatus>=500||response.retryable===true);
      if(transport.httpStatus<200||transport.httpStatus>=300)
        return this.unknownResult(op,input,'provider_http_error',transport.httpStatus>=500);
      if(response.status!=='success')return this.unknownResult(op,input,'invalid_provider_status');
      if(response.conversationId!==input.conversationId)return this.unknownResult(op,input,'conversation_mismatch');
      let signed=false;
      try{signed=verifyIyzicoResponseSignature('retrieve',response,this.config.secretKey);}catch{signed=false;}
      if(!signed)return this.unknownResult(op,input,'invalid_response_signature');
      if(text(response.paymentId)!==input.paymentId)return this.unknownResult(op,input,'payment_reference_mismatch');
      if(response.basketId!==input.basketId)return this.unknownResult(op,input,'basket_reference_mismatch');
      try{
        if(response.currency!=='TRY'||minorFromProvider(response.price)!==tryAmountToMinorUnits(input.authorizationAmount)||
            minorFromProvider(response.paidPrice)!==tryAmountToMinorUnits(input.capturedAmount))
          return this.unknownResult(op,input,'provider_amount_mismatch');
      }catch{return this.unknownResult(op,input,'invalid_provider_amount');}
      if(text(response.paymentStatus)!=='SUCCESS')return this.unknownResult(op,input,'unresolved_payment_status');
      if(Number(response.fraudStatus)!==1)return this.unknownResult(op,input,'provider_fraud_review');
      const phase=text(response.phase);
      if(phase!=='AUTH'&&phase!=='PRE_AUTH'&&phase!=='POST_AUTH')return this.unknownResult(op,input,'invalid_provider_phase');
      let items:MarketplaceItemState[];
      try{items=parseIyzicoItemTransactions(response);}catch(error){
        return this.unknownResult(op,input,error instanceof IyzicoError&&error.code==='invalid_item_amount'?
          'invalid_item_amount':'invalid_item_transactions');
      }
      return this.result(op,input,'verified',{signatureVerified:true,paymentId:input.paymentId,providerPhase:phase,
        items:Object.freeze(items)});
    });
  }
}
