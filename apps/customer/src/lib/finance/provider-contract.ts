import type {TryAmount} from './iyzico/iyzico-money';

export type FinanceProvider='fake'|'iyzico';
export type FinanceProviderOperation='authorize'|'direct_charge'|'capture'|'cancel'|'refund'|'retrieve';
export type FinanceProviderOutcome='succeeded'|'declined'|'unknown';
export type FinanceProviderPhase='AUTH'|'PRE_AUTH'|'POST_AUTH';

export type FinanceMoney=Readonly<{currency:'TRY';amount:TryAmount}>;

export type FinanceProviderResult=Readonly<{
  provider:FinanceProvider;
  operation:FinanceProviderOperation;
  operationId:string;
  conversationId:string;
  outcome:FinanceProviderOutcome;
  money:FinanceMoney;
  paymentId?:string;
  paymentTransactionId?:string;
  hostReference?:string;
  providerPhase?:FinanceProviderPhase;
  signatureVerified:boolean;
  retryable:boolean;
  errorCode?:string;
}>;

export interface FinanceProviderAdapter<
  AuthorizeInput=unknown,DirectChargeInput=unknown,CaptureInput=unknown,CancelInput=unknown,RefundInput=unknown,RetrieveInput=unknown,
>{
  authorize(input:AuthorizeInput):Promise<FinanceProviderResult>;
  directCharge(input:DirectChargeInput):Promise<FinanceProviderResult>;
  capture(input:CaptureInput):Promise<FinanceProviderResult>;
  cancel(input:CancelInput):Promise<FinanceProviderResult>;
  refund(input:RefundInput):Promise<FinanceProviderResult>;
  retrieve(input:RetrieveInput):Promise<FinanceProviderResult>;
}

// ---- T154 A2: iyzico marketplace (Option A) provider contract. Off by default; the standard adapter above is unchanged.
export type MarketplaceProviderOperation='item_update'|'item_approve'|'submerchant_create'|'submerchant_retrieve'|'item_retrieve';
/**
 * accepted_unverified: the provider answered success, but the answer carries no response signature. It is never final:
 * the caller must confirm it with a signed /payment/detail (item_retrieve + verifyMarketplaceItem) before acting on it.
 */
export type MarketplaceProviderOutcome='accepted_unverified'|'verified'|'declined'|'unknown';

export type MarketplaceItemState=Readonly<{
  itemId?:string;
  paymentTransactionId:string;
  /** iyzico transactionStatus: 1 = awaiting approval, 2 = approved (T153). */
  transactionStatus?:number;
  priceMinor:bigint;
  paidPriceMinor:bigint;
  subMerchantKey?:string;
  subMerchantPriceMinor?:bigint;
  subMerchantPayoutMinor?:bigint;
  /** T154 G10 F01: raw subMerchantPayoutAmount in 1e-8 TL units and its signed deviation from subMerchantPayoutMinor. */
  subMerchantPayoutRaw8?:string;subMerchantPayoutDeviation8?:string;
  /** iyzico: amount to the merchant after fees/commissions AND blockages (informational; never used as the fee). */
  merchantPayoutMinor?:bigint;
  /** iyzico processing commission distributed to the item (iyziCommissionRateAmount). */
  feeRate8?:string;feeFixed8?:string;
  iyziCommissionMinor?:bigint;
  /** iyzico processing (fixed) fee distributed to the item (iyziCommissionFee). */
  iyziFeeMinor?:bigint;
  /** Risk blockage held back by iyzico (not a fee; released later). */
  blockageMerchantMinor?:bigint;
  blockageSubMerchantMinor?:bigint;
}>;

export type MarketplaceProviderResult=Readonly<{
  provider:'iyzico';
  operation:MarketplaceProviderOperation;
  operationId:string;
  conversationId:string;
  outcome:MarketplaceProviderOutcome;
  signatureVerified:boolean;
  retryable:boolean;
  errorCode?:string;
  paymentId?:string;
  paymentTransactionId?:string;
  providerPhase?:FinanceProviderPhase;
  /** Parsed item rows of a signed /payment/detail (item_retrieve only). */
  items?:readonly MarketplaceItemState[];
  /** Sub-merchant view without raw personal data (submerchant_* only). */
  submerchant?:Readonly<{
    subMerchantKey?:string;subMerchantExternalId?:string;subMerchantType?:string;ibanLast4?:string;identityLast4?:string;
  }>;
}>;

export interface MarketplaceProviderAdapter<
  ItemUpdateInput=unknown,ItemApproveInput=unknown,SubmerchantCreateInput=unknown,SubmerchantRetrieveInput=unknown,ItemRetrieveInput=unknown,
>{
  itemUpdate(input:ItemUpdateInput):Promise<MarketplaceProviderResult>;
  itemApprove(input:ItemApproveInput):Promise<MarketplaceProviderResult>;
  submerchantCreate(input:SubmerchantCreateInput):Promise<MarketplaceProviderResult>;
  submerchantRetrieve(input:SubmerchantRetrieveInput):Promise<MarketplaceProviderResult>;
  itemRetrieve(input:ItemRetrieveInput):Promise<MarketplaceProviderResult>;
}
