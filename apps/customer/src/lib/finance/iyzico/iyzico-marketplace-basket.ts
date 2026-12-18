// T154 A4 — iyzico marketplace (Option A) PRE_AUTH and additional-charge basket.
// Pure orchestration: every database read is behind an injected port, so it is testable without I/O. It never logs
// and never returns a sub-merchant key to a browser; the item it builds goes only into the server-side provider call.
//
// Mode: marketplace only when BOTH switches are on — the environment flag (IYZICO_MARKETPLACE_ENABLED, A2) and the
// database flag (finance_runtime_config.merchant_model='marketplace', A1). Database flag 'standard' → the standard item
// is returned unchanged (same object, byte-identical request). Environment flag off while the database says
// 'marketplace' → the payment is refused (A6). Turning the database flag back to 'standard' is the rollback.
//
// Basket rules (binding T154 decisions, 2026-12-12):
// - PRE_AUTH (initial intent): the platform sub-merchant, subMerchantPrice 0.00. The technician is not known yet and a
//   sub-merchant update is impossible during PRE_AUTH (iyzico 5225), so A5 moves the item after POST_AUTH.
// - Additional charge (T143 direct AUTH): the verified sub-merchant of the technician who requested the cost,
//   subMerchantPrice = 100 % of the item price (additional cost: technician 100 %).
// Fail closed: a missing/unverified platform or technician sub-merchant refuses the payment before any provider call.
import {assertMarketplaceBasketItem,marketplaceTechnicianShareMinor,minorUnitsToTryAmount} from './iyzico-adapter';
import {tryAmountToMinorUnits,type TryAmount} from './iyzico-money';
import type {IyzicoBasketItem,IyzicoMarketplaceBasketItem} from './iyzico-types';

export class MarketplaceBasketError extends Error{
  constructor(readonly code:string,readonly status:number,message:string){super(message);this.name='MarketplaceBasketError';}
}

export type MerchantModel='standard'|'marketplace';
export type BasketPurpose='initial'|'additional';
export type BasketEnvironment='sandbox';

/** Only the fields the basket needs; matches the A3 SubmerchantRecord shape. */
export type BasketSubmerchant=Readonly<{
  id:string;environment:string;role:string;userId:string|null;submerchantKey:string|null;status:string;lastVerifiedAt:string|null;
}>;
export type BasketEligibility=Readonly<{eligible:boolean;reason:string|null;submerchantId:string|null}>;
/** Server-side facts of the additional cost being charged (service_additional_cost_requests + its service_jobs row). */
export type AdditionalChargeTarget=Readonly<{
  costId:string;serviceRequestId:string;costTechnicianId:string;costJobId:string;
  jobId:string;jobServiceRequestId:string;jobTechnicianId:string;jobStatus:string;
  /** G12 F07: G8 96/4 extra cost — technician target and customer sale in kuruş (both or neither). */
  g8TargetMinor?:bigint;g8SaleMinor?:bigint;
}>;

export interface Stage12MarketplaceBasketPorts{
  merchantModel():Promise<unknown>;
  platformSubmerchant(environment:BasketEnvironment):Promise<BasketSubmerchant|null>;
  additionalChargeTarget():Promise<AdditionalChargeTarget|null>;
  technicianEligibility(environment:BasketEnvironment,technicianId:string):Promise<BasketEligibility>;
  technicianSubmerchant(environment:BasketEnvironment,technicianId:string):Promise<BasketSubmerchant|null>;
}

export type Stage12BasketResolution=Readonly<
  {mode:'standard';item:IyzicoBasketItem}|
  {mode:'marketplace';item:IyzicoMarketplaceBasketItem;submerchantRole:'platform'|'technician';submerchantId:string}
>;

const ACTIVE_JOB=new Set(['assigned','in_progress']);
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function unavailable(code:string):never{
  throw new MarketplaceBasketError(code,503,'Pazaryeri ödemesi şu anda başlatılamıyor.');
}
function refused(code:string):never{
  throw new MarketplaceBasketError(code,409,'Bu ödeme için usta ödeme hesabı hazır değil.');
}

export function parseMerchantModel(value:unknown):MerchantModel{
  if(value==='standard'||value==='marketplace')return value;
  return unavailable('marketplace_mode_unreadable');
}

function usable(record:BasketSubmerchant|null,role:'platform'|'technician',environment:BasketEnvironment,userId:string|null):string{
  if(!record||record.role!==role||record.environment!==environment||record.status!=='active'||
      typeof record.submerchantKey!=='string'||record.submerchantKey.length===0||!record.lastVerifiedAt||
      (role==='technician'?record.userId!==userId:record.userId!==null))
    return role==='platform'?unavailable('marketplace_platform_unavailable'):refused('marketplace_technician_unverified');
  return record.submerchantKey;
}

/** Item for the marketplace basket; validated with the A2 rule (key present, 0 <= subMerchantPrice <= price). */
export function marketplaceBasketItem(
  base:IyzicoBasketItem,subMerchantKey:string,subMerchantPrice:TryAmount,
):IyzicoMarketplaceBasketItem{
  const item:IyzicoMarketplaceBasketItem=Object.freeze({...base,subMerchantKey,subMerchantPrice});
  try{assertMarketplaceBasketItem(item);}catch{refused('marketplace_basket_invalid');}
  return item;
}

export async function resolveStage12BasketItem(args:Readonly<{
  marketplaceEnabled:boolean;purpose:BasketPurpose;environment:string;base:IyzicoBasketItem;
  serviceRequestId:string;ports:Stage12MarketplaceBasketPorts;
}>):Promise<Stage12BasketResolution>{
  const {base,ports}=args;
  // Environment flag off: only the database mode is read. 'standard' keeps the standard request unchanged (same object).
  // T154 A6 rollback guard: 'marketplace' refuses the payment before any provider call, because a standard-basket
  // payment recorded under the marketplace model can never be registered for payout and would hold the model-change
  // lock (payout_not_registered) for good.
  if(args.marketplaceEnabled!==true){
    if(parseMerchantModel(await ports.merchantModel())==='marketplace')unavailable('marketplace_flag_mismatch');
    return Object.freeze({mode:'standard',item:base});
  }
  const model=parseMerchantModel(await ports.merchantModel());
  if(model==='standard')return Object.freeze({mode:'standard',item:base});
  if(args.environment!=='sandbox')unavailable('marketplace_environment_not_approved');
  const environment:BasketEnvironment='sandbox';
  if(args.purpose==='initial'){
    const platform=await ports.platformSubmerchant(environment);
    const key=usable(platform,'platform',environment,null);
    // Binding decision: the platform placeholder share at PRE_AUTH is 0.
    return Object.freeze({mode:'marketplace',item:marketplaceBasketItem(base,key,minorUnitsToTryAmount(BigInt(0))),
      submerchantRole:'platform',submerchantId:(platform as BasketSubmerchant).id});
  }
  if(args.purpose!=='additional')unavailable('marketplace_purpose_invalid');
  const target=await ports.additionalChargeTarget();
  // The technician comes only from server rows: the cost's requester must still be the active job's technician.
  if(!target||!UUID.test(target.costTechnicianId)||target.serviceRequestId!==args.serviceRequestId||
      target.jobServiceRequestId!==args.serviceRequestId||target.costJobId!==target.jobId||
      target.jobTechnicianId!==target.costTechnicianId||!ACTIVE_JOB.has(target.jobStatus))
    refused('marketplace_technician_mismatch');
  const technicianId=target.costTechnicianId;
  // G12 F07: a G8 96/4 extra cost must match the amount being charged before any sub-merchant read.
  const price=tryAmountToMinorUnits(base.price);
  const g8=target.g8TargetMinor!==undefined||target.g8SaleMinor!==undefined;
  if(g8&&(target.g8SaleMinor!==price||target.g8TargetMinor===undefined||target.g8TargetMinor<=BigInt(0)||target.g8TargetMinor>=price))
    refused('marketplace_extra_split_mismatch');
  const eligibility=await ports.technicianEligibility(environment,technicianId);
  if(eligibility.eligible!==true||!eligibility.submerchantId)
    refused(`marketplace_technician_${eligibility.reason&&/^[a-z_]{1,40}$/.test(eligibility.reason)?eligibility.reason:'ineligible'}`);
  const technician=await ports.technicianSubmerchant(environment,technicianId);
  const key=usable(technician,'technician',environment,technicianId);
  if((technician as BasketSubmerchant).id!==eligibility.submerchantId)refused('marketplace_technician_mismatch');
  // Binding decision: an approved additional cost goes 100 % to the technician — except a G8 96/4 extra cost, whose
  // technician share is its target (sale = target/0.96). Sending the target at charge time leaves HizmetPey's 4 % at
  // iyzico, so iyzico's fee is taken from it and no post-charge item_update is needed (G12 F07, Sandbox O9).
  const share=g8?target.g8TargetMinor as bigint:marketplaceTechnicianShareMinor(BigInt(0),price);
  return Object.freeze({mode:'marketplace',item:marketplaceBasketItem(base,key,minorUnitsToTryAmount(share)),
    submerchantRole:'technician',submerchantId:(technician as BasketSubmerchant).id});
}
