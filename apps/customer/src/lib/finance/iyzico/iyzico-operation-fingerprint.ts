import {createHash} from 'node:crypto';
import type {FinanceMoney,FinanceProviderOperation,MarketplaceProviderOperation} from '../provider-contract';
import type {
  IyzicoAuthorizeInput,IyzicoCancelInput,IyzicoCaptureInput,IyzicoDirectChargeInput,IyzicoRefundInput,IyzicoRetrieveInput,
  IyzicoItemApproveInput,IyzicoItemRetrieveInput,IyzicoItemUpdateInput,IyzicoSubmerchantCreateInput,IyzicoSubmerchantRetrieveInput,
} from './iyzico-types';

export type IyzicoManagedInput=
  IyzicoAuthorizeInput|IyzicoDirectChargeInput|IyzicoCaptureInput|IyzicoCancelInput|IyzicoRefundInput|IyzicoRetrieveInput;

export type IyzicoOperationDescriptor=Readonly<{
  provider:'iyzico';
  environment:'sandbox';
  operation:FinanceProviderOperation;
  operationId:string;
  businessOperationKey:string;
  conversationId:string;
  fingerprint:string;
  money:FinanceMoney;
  basketId?:string;
  paymentId?:string;
  paymentTransactionId?:string;
  paymentConversationId?:string;
}>;

type SafeFingerprintPayload=Readonly<{
  version:'iyzico-operation-v1';
  operation:FinanceProviderOperation;
  businessOperationKey:string;
  conversationId:string;
  amount:string;
  currency:'TRY';
  basketId:string;
  itemIds:readonly string[];
  itemPrices:readonly string[];
  paymentId:string;
  paymentTransactionId:string;
  paymentConversationId:string;
  reason:string;authorizationAmount?:string;
  // T154 A5: present only for marketplace basket items, so standard fingerprints stay byte-identical.
  itemSubMerchantKeyHashes?:readonly string[];
  itemSubMerchantPrices?:readonly string[];
}>;

function sha256Hex(value:string):string{return createHash('sha256').update(value,'utf8').digest('hex');}
type MaybeMarketplaceItem=Readonly<{subMerchantKey?:unknown;subMerchantPrice?:unknown}>;
function marketplaceItemFields(input:IyzicoAuthorizeInput|undefined){
  const items=(input?.basketItems??[]) as readonly MaybeMarketplaceItem[];
  if(!items.some(item=>item.subMerchantKey!==undefined||item.subMerchantPrice!==undefined))return {};
  return {
    itemSubMerchantKeyHashes:items.map(item=>typeof item.subMerchantKey==='string'?sha256Hex(item.subMerchantKey):''),
    itemSubMerchantPrices:items.map(item=>typeof item.subMerchantPrice==='string'?item.subMerchantPrice:''),
  };
}

function safePayload(operation:FinanceProviderOperation,input:IyzicoManagedInput):SafeFingerprintPayload{
  const authorize=operation==='authorize'||operation==='direct_charge'?input as IyzicoAuthorizeInput:undefined;
  const capture=operation==='capture'?input as IyzicoCaptureInput:undefined;
  const cancel=operation==='cancel'?input as IyzicoCancelInput:undefined;
  const refund=operation==='refund'?input as IyzicoRefundInput:undefined;
  const retrieve=operation==='retrieve'?input as IyzicoRetrieveInput:undefined;
  return {
    ...('authorizationAmount' in input&&input.authorizationAmount?{authorizationAmount:input.authorizationAmount}:{}),
    version:'iyzico-operation-v1',operation,businessOperationKey:input.businessOperationKey,
    conversationId:input.conversationId,
    amount:input.amount,currency:input.currency,
    basketId:authorize?.basketId??capture?.basketId??retrieve?.basketId??'',
    itemIds:authorize?.basketItems.map(item=>item.id)??[],
    itemPrices:authorize?.basketItems.map(item=>item.price)??[],
    paymentId:capture?.paymentId??cancel?.paymentId??refund?.paymentId??retrieve?.paymentId??'',
    paymentTransactionId:refund?.paymentTransactionId??'',
    paymentConversationId:retrieve?.paymentConversationId??'',
    reason:cancel?.reason??refund?.reason??'',
    ...marketplaceItemFields(authorize),
  };
}

export function fingerprintIyzicoOperation(
  operation:FinanceProviderOperation,input:IyzicoManagedInput,
):string{
  return createHash('sha256').update(JSON.stringify(safePayload(operation,input)),'utf8').digest('hex');
}

export function describeIyzicoOperation(
  operation:FinanceProviderOperation,input:IyzicoManagedInput,
):IyzicoOperationDescriptor{
  const descriptor:IyzicoOperationDescriptor={
    provider:'iyzico',environment:'sandbox',operation,operationId:input.operationId,
    businessOperationKey:input.businessOperationKey,
    conversationId:input.conversationId,fingerprint:fingerprintIyzicoOperation(operation,input),
    money:Object.freeze({amount:input.amount,currency:input.currency}),
    ...('basketId' in input&&input.basketId?{basketId:input.basketId}:{}),
    ...('paymentId' in input&&input.paymentId?{paymentId:input.paymentId}:{}),
    ...('paymentTransactionId' in input&&input.paymentTransactionId?
      {paymentTransactionId:input.paymentTransactionId}:{}),
    ...('paymentConversationId' in input&&input.paymentConversationId?
      {paymentConversationId:input.paymentConversationId}:{}),
  };
  return Object.freeze(descriptor);
}

// ---- T154 A2: marketplace operation fingerprint. Separate version tag, so it can never collide with
// 'iyzico-operation-v1' rows. Personal data (name, IBAN, identity, contact) is never part of the fingerprint.
// Persisting these operations in finance_iyzico_operations needs the D5/D6 migration (A5); A2 only provides the value.
export type IyzicoMarketplaceManagedInput=
  IyzicoItemUpdateInput|IyzicoItemApproveInput|IyzicoSubmerchantCreateInput|IyzicoSubmerchantRetrieveInput|IyzicoItemRetrieveInput;

export function fingerprintIyzicoMarketplaceOperation(
  operation:MarketplaceProviderOperation,input:IyzicoMarketplaceManagedInput,
):string{
  const update=operation==='item_update'?input as IyzicoItemUpdateInput:undefined;
  const approve=operation==='item_approve'?input as IyzicoItemApproveInput:undefined;
  const create=operation==='submerchant_create'?input as IyzicoSubmerchantCreateInput:undefined;
  const detail=operation==='submerchant_retrieve'?input as IyzicoSubmerchantRetrieveInput:undefined;
  const retrieve=operation==='item_retrieve'?input as IyzicoItemRetrieveInput:undefined;
  const payload={
    version:'iyzico-marketplace-v1',operation,businessOperationKey:input.businessOperationKey,
    conversationId:input.conversationId,
    paymentTransactionId:update?.paymentTransactionId??approve?.paymentTransactionId??'',
    // Only a hash of the key enters the fingerprint; a different target still yields a different fingerprint.
    subMerchantKeyHash:update?sha256Hex(update.subMerchantKey):
      approve?.evidence?.subMerchantKey?sha256Hex(approve.evidence.subMerchantKey):'',
    subMerchantPrice:update?.subMerchantPrice??'',
    // T154 A5: the approved payout amount (from the signed pre-approval evidence) is part of the approve fingerprint.
    payoutMinor:approve?.evidence?.subMerchantPayoutMinor!==undefined?String(approve.evidence.subMerchantPayoutMinor):'',
    subMerchantExternalId:create?.subMerchantExternalId??detail?.subMerchantExternalId??'',
    subMerchantType:create?.subMerchantType??'',
    paymentId:retrieve?.paymentId??'',basketId:retrieve?.basketId??'',
    authorizationAmount:retrieve?.authorizationAmount??'',capturedAmount:retrieve?.capturedAmount??'',
  };
  return createHash('sha256').update(JSON.stringify(payload),'utf8').digest('hex');
}
