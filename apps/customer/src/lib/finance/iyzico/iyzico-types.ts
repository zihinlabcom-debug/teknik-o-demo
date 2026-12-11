import type {TryAmount} from './iyzico-money';

export type IyzicoOperation='authorize'|'direct_charge'|'capture'|'cancel'|'refund'|'retrieve';
export type IyzicoLocale='tr'|'en';

export type IyzicoOperationContext=Readonly<{
  operationId:string;
  /** Opaque, server-issued key for one logical financial action. Never accept it from a browser. */
  businessOperationKey:string;
  conversationId:string;
  amount:TryAmount;
  currency:'TRY';
}>;

export type IyzicoPaymentCard=Readonly<{
  cardHolderName:string;
  cardNumber:string;
  expireMonth:string;
  expireYear:string;
  cvc:string;
  registerCard:'0';
}>;

export type IyzicoBuyer=Readonly<{
  id:string;name:string;surname:string;gsmNumber:string;email:string;identityNumber:string;
  lastLoginDate:string;registrationDate:string;registrationAddress:string;ip:string;
  city:string;country:string;zipCode?:string;
}>;

export type IyzicoAddress=Readonly<{
  contactName:string;city:string;country:string;address:string;zipCode?:string;
}>;

export type IyzicoBasketItem=Readonly<{
  id:string;price:TryAmount;name:string;category1:string;category2?:string;
  itemType:'PHYSICAL'|'VIRTUAL';
}>;

export type IyzicoAuthorizeInput=IyzicoOperationContext&Readonly<{
  basketId:string;
  paymentCard:IyzicoPaymentCard;
  buyer:IyzicoBuyer;
  shippingAddress:IyzicoAddress;
  billingAddress:IyzicoAddress;
  basketItems:readonly IyzicoBasketItem[];
}>;
export type IyzicoDirectChargeInput=IyzicoAuthorizeInput;

export type IyzicoCaptureInput=IyzicoOperationContext&Readonly<{
  paymentId:string;basketId:string;ip:string;authorizationAmount?:TryAmount;
}>;
export type IyzicoCancelInput=IyzicoOperationContext&Readonly<{
  paymentId:string;ip:string;reason?:'OTHER'|'FRAUD'|'BUYER_REQUEST'|'DOUBLE_PAYMENT';description?:string;
}>;
export type IyzicoRefundInput=IyzicoOperationContext&Readonly<{
  paymentId:string;paymentTransactionId:string;ip:string;
  reason?:'OTHER'|'FRAUD'|'BUYER_REQUEST'|'DOUBLE_PAYMENT';description?:string;
}>;
export type IyzicoRetrieveInput=IyzicoOperationContext&Readonly<{
  paymentId?:string;paymentConversationId?:string;basketId:string;authorizationAmount?:TryAmount;
}>;

export type IyzicoResponse=Record<string,unknown>;

// ---- T154 A2: iyzico marketplace (Option A). Used only when the marketplace flag is on.
export type IyzicoMarketplaceBasketItem=IyzicoBasketItem&Readonly<{
  /** Server-issued sub-merchant key (platform sub-merchant at PRE_AUTH, before the technician is known). */
  subMerchantKey:string;
  /** Sub-merchant share of item price. 0.00 is allowed (platform placeholder at PRE_AUTH, T153 B). */
  subMerchantPrice:TryAmount;
}>;

type IyzicoMarketplaceContext=Readonly<{
  operationId:string;
  businessOperationKey:string;
  conversationId:string;
}>;

/** PUT /payment/item — only after POST_AUTH/AUTH (5225 during PRE_AUTH), never after approve (5223). */
export type IyzicoItemUpdateInput=IyzicoMarketplaceContext&Readonly<{
  paymentTransactionId:string;
  subMerchantKey:string;
  subMerchantPrice:TryAmount;
}>;

/** Evidence that a signed item_retrieve matched the intended target right before approve. */
export type IyzicoPreApprovalEvidence=Readonly<{
  verified:true;
  paymentTransactionId:string;
  subMerchantKey:string;
  subMerchantPayoutMinor:bigint;
  verifiedAt:string;
}>;

/** POST /payment/iyzipos/item/approve — final, irreversible. */
export type IyzicoItemApproveInput=IyzicoMarketplaceContext&Readonly<{
  paymentTransactionId:string;
  /** Verified service completion time (ISO-8601). Approval is refused earlier than 24 h after it. */
  serviceCompletedAt:string;
  /** Clock used for the 24 h check (ISO-8601); injected so the rule is testable and server-controlled. */
  now:string;
  evidence:IyzicoPreApprovalEvidence;
}>;

export type IyzicoSubmerchantType='PERSONAL'|'PRIVATE_COMPANY'|'LIMITED_OR_JOINT_STOCK_COMPANY';

/** POST /onboarding/submerchant. Personal data is passed through to iyzico only and never returned or logged. */
export type IyzicoSubmerchantCreateInput=IyzicoMarketplaceContext&Readonly<{
  subMerchantExternalId:string;
  subMerchantType:IyzicoSubmerchantType;
  name:string;
  email:string;
  gsmNumber:string;
  address:string;
  iban:string;
  contactName?:string;
  contactSurname?:string;
  identityNumber?:string;
  taxOffice?:string;
  taxNumber?:string;
  legalCompanyTitle?:string;
}>;

/** POST /onboarding/submerchant/detail */
export type IyzicoSubmerchantRetrieveInput=IyzicoMarketplaceContext&Readonly<{subMerchantExternalId:string}>;

/** Signed POST /payment/detail, item level. */
export type IyzicoItemRetrieveInput=IyzicoMarketplaceContext&Readonly<{
  paymentId:string;
  basketId:string;
  /** Authorized (item) amount; detail.price must equal it. */
  authorizationAmount:TryAmount;
  /** Captured amount; detail.paidPrice must equal it. */
  capturedAmount:TryAmount;
}>;
