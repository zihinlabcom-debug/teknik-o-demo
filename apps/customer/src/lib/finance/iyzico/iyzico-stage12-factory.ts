import 'server-only';
import {IyzicoSandboxAdapter} from './iyzico-adapter';
import {IyzicoClient} from './iyzico-client';
import {loadIyzicoSandboxConfig} from './iyzico-config';
import {IyzicoStage12Repository} from './iyzico-stage12-repository';
import {IyzicoStage12Server} from './iyzico-stage12-server';
import {IyzicoHttpTransport} from './iyzico-transport';
import {readDirectChargeDeclineReport} from './iyzico-decline-report';
import {FinanceInputError} from '../sandbox-contract';
import {parseIyzicoMarketplaceConfig} from './iyzico-config-contract';
import {MarketplaceBasketError,resolveStage12BasketItem} from './iyzico-marketplace-basket';
import {SubmerchantError} from '../marketplace/submerchant-contract';
import type {IyzicoStage12Scope} from './iyzico-stage12-contract';
import type {IyzicoBasketItem} from './iyzico-types';

export function createIyzicoStage12Server(){
  const config=loadIyzicoSandboxConfig();
  const client=new IyzicoClient(new IyzicoHttpTransport(config));
  return new IyzicoStage12Server(
    new IyzicoSandboxAdapter(config,client),new IyzicoStage12Repository(),process.env,
    scope=>readDirectChargeDeclineReport(scope,config),
  );
}

/**
 * T154 A4: basket item for the PRE_AUTH / T143 additional-charge request. With IYZICO_MARKETPLACE_ENABLED off (the
 * default) and merchant_model='standard' the given standard item is returned as is, so the standard request is
 * unchanged; with the flag off and merchant_model='marketplace' the payment is refused (A6 rollback guard).
 * Marketplace values (sub-merchant key and price) come only from server-side rows, never from the browser.
 */
export async function resolveIyzicoStage12BasketItem(
  intentId:string,scope:IyzicoStage12Scope,base:IyzicoBasketItem,
):Promise<IyzicoBasketItem>{
  let marketplaceEnabled:boolean;
  try{marketplaceEnabled=parseIyzicoMarketplaceConfig(process.env).enabled;}
  catch{throw new FinanceInputError('marketplace_flag_invalid',503,'Ödeme altyapısı yapılandırması geçersiz.');}
  // Flag off still reads merchant_model: a payment is refused while the database is in marketplace mode (A6).
  try{
    const resolved=await resolveStage12BasketItem({marketplaceEnabled,purpose:scope.purpose??'initial',
      environment:'sandbox',base,serviceRequestId:scope.serviceRequestId,
      ports:new IyzicoStage12Repository().marketplaceBasketPorts(intentId)});
    return resolved.item;
  }catch(error){
    if(error instanceof MarketplaceBasketError||error instanceof SubmerchantError)
      throw new FinanceInputError(error.code,error.status,error.message);
    throw new FinanceInputError('marketplace_basket_unavailable',503,'Pazaryeri ödemesi şu anda başlatılamıyor.');
  }
}
