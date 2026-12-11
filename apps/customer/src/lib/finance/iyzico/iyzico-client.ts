import type {IyzicoTransportResponse} from './iyzico-transport';
import {IYZICO_ENDPOINTS,IYZICO_MARKETPLACE_ENDPOINTS} from './iyzico-transport';
import type {
  IyzicoAuthorizeInput,IyzicoCancelInput,IyzicoCaptureInput,IyzicoDirectChargeInput,IyzicoRefundInput,IyzicoRetrieveInput,
  IyzicoItemApproveInput,IyzicoItemRetrieveInput,IyzicoItemUpdateInput,IyzicoSubmerchantCreateInput,IyzicoSubmerchantRetrieveInput,
} from './iyzico-types';

export interface IyzicoTransportLike {
  post(path:string,payload:Record<string,unknown>):Promise<IyzicoTransportResponse>;
}

export class IyzicoClient {
  constructor(private readonly transport:IyzicoTransportLike){}

  authorize(input:IyzicoAuthorizeInput){
    return this.transport.post(IYZICO_ENDPOINTS.authorize,{
      locale:'tr',conversationId:input.conversationId,price:input.amount,paidPrice:input.amount,
      currency:input.currency,installment:1,basketId:input.basketId,paymentChannel:'WEB',
      paymentGroup:'PRODUCT',paymentCard:input.paymentCard,buyer:input.buyer,
      shippingAddress:input.shippingAddress,billingAddress:input.billingAddress,
      basketItems:input.basketItems,
    });
  }

  directCharge(input:IyzicoDirectChargeInput){
    return this.transport.post(IYZICO_ENDPOINTS.directCharge,{
      locale:'tr',conversationId:input.conversationId,price:input.amount,paidPrice:input.amount,
      currency:input.currency,installment:1,basketId:input.basketId,paymentChannel:'WEB',
      paymentGroup:'PRODUCT',paymentCard:input.paymentCard,buyer:input.buyer,
      shippingAddress:input.shippingAddress,billingAddress:input.billingAddress,
      basketItems:input.basketItems,
    });
  }

  capture(input:IyzicoCaptureInput){
    return this.transport.post(IYZICO_ENDPOINTS.capture,{locale:'tr',conversationId:input.conversationId,
      paymentId:input.paymentId,paidPrice:input.amount,currency:input.currency,ip:input.ip});
  }

  cancel(input:IyzicoCancelInput){
    const body:Record<string,unknown>={locale:'tr',conversationId:input.conversationId,
      paymentId:input.paymentId,ip:input.ip};
    if(input.reason)body.reason=input.reason;
    if(input.description)body.description=input.description;
    return this.transport.post(IYZICO_ENDPOINTS.cancel,body);
  }

  refund(input:IyzicoRefundInput){
    const body:Record<string,unknown>={locale:'tr',conversationId:input.conversationId,
      paymentTransactionId:input.paymentTransactionId,price:input.amount,currency:input.currency,ip:input.ip};
    if(input.reason)body.reason=input.reason;
    if(input.description)body.description=input.description;
    return this.transport.post(IYZICO_ENDPOINTS.refund,body);
  }

  retrieve(input:IyzicoRetrieveInput){
    const body:Record<string,unknown>={locale:'tr',conversationId:input.conversationId};
    if(input.paymentId)body.paymentId=input.paymentId;
    if(input.paymentConversationId)body.paymentConversationId=input.paymentConversationId;
    return this.transport.post(IYZICO_ENDPOINTS.retrieve,body);
  }
}

// ---- T154 A2: iyzico marketplace client. Separate from IyzicoClient so the standard flow and its transport contract
// stay byte-for-byte unchanged. Payloads mirror the T153 Sandbox calls (locale tr, conversationId, minimal fields).
export interface IyzicoMarketplaceTransportLike extends IyzicoTransportLike {
  put(path:string,payload:Record<string,unknown>):Promise<IyzicoTransportResponse>;
}

export class IyzicoMarketplaceClient {
  constructor(private readonly transport:IyzicoMarketplaceTransportLike){}

  itemUpdate(input:IyzicoItemUpdateInput){
    return this.transport.put(IYZICO_MARKETPLACE_ENDPOINTS.itemUpdate,{locale:'tr',conversationId:input.conversationId,
      paymentTransactionId:input.paymentTransactionId,subMerchantKey:input.subMerchantKey,
      subMerchantPrice:input.subMerchantPrice});
  }

  itemApprove(input:IyzicoItemApproveInput){
    return this.transport.post(IYZICO_MARKETPLACE_ENDPOINTS.itemApprove,{locale:'tr',conversationId:input.conversationId,
      paymentTransactionId:input.paymentTransactionId});
  }

  submerchantCreate(input:IyzicoSubmerchantCreateInput){
    const body:Record<string,unknown>={locale:'tr',conversationId:input.conversationId,
      subMerchantExternalId:input.subMerchantExternalId,subMerchantType:input.subMerchantType,
      name:input.name,email:input.email,gsmNumber:input.gsmNumber,address:input.address,iban:input.iban,currency:'TRY'};
    for(const key of ['contactName','contactSurname','identityNumber','taxOffice','taxNumber','legalCompanyTitle'] as const)
      if(input[key])body[key]=input[key];
    return this.transport.post(IYZICO_MARKETPLACE_ENDPOINTS.submerchantCreate,body);
  }

  submerchantRetrieve(input:IyzicoSubmerchantRetrieveInput){
    return this.transport.post(IYZICO_MARKETPLACE_ENDPOINTS.submerchantRetrieve,{locale:'tr',
      conversationId:input.conversationId,subMerchantExternalId:input.subMerchantExternalId});
  }

  itemRetrieve(input:IyzicoItemRetrieveInput){
    return this.transport.post(IYZICO_ENDPOINTS.retrieve,{locale:'tr',conversationId:input.conversationId,
      paymentId:input.paymentId});
  }
}
