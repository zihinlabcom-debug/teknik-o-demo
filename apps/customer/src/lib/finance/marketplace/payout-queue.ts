// T154 A5 — marketplace payout tick (durable queue in finance_payout_assignments, leased by the database).
// Off unless BOTH switches are on: IYZICO_MARKETPLACE_ENABLED (environment) and merchant_model='marketplace'
// (database; every A5 RPC refuses or returns nothing otherwise). Not wired to any cron route in A5: the standard
// T100 tick (runT100Tick) is unchanged. Wiring needs its own approval (A6).
import 'server-only';
import {adminSupabase} from '@/lib/account-supabase';
import {IyzicoMarketplaceAdapter,verifyMarketplaceItem} from '../iyzico/iyzico-adapter';
import {IyzicoMarketplaceClient} from '../iyzico/iyzico-client';
import {loadIyzicoSandboxConfig} from '../iyzico/iyzico-config';
import {parseIyzicoMarketplaceConfig} from '../iyzico/iyzico-config-contract';
import {IyzicoHttpTransport} from '../iyzico/iyzico-transport';
import {SupabasePayoutStore,type PayoutRpcClient} from './payout-repository';
import {PayoutService,type PayoutRegisterResult,type PayoutRunResult} from './payout-service';

export type PayoutTickResult=Readonly<
  {state:'disabled'|'configuration_invalid'}|
  {state:'ran';registered:readonly PayoutRegisterResult[];processed:readonly PayoutRunResult[]}
>;

export async function runT154MarketplacePayoutTick(
  env:Record<string,string|undefined>=process.env,limits:Readonly<{register?:number;process?:number}>={},
):Promise<PayoutTickResult>{
  let enabled:boolean;
  try{enabled=parseIyzicoMarketplaceConfig(env).enabled;}catch{return Object.freeze({state:'configuration_invalid' as const});}
  if(!enabled)return Object.freeze({state:'disabled' as const});
  const config=loadIyzicoSandboxConfig();
  const adapter=new IyzicoMarketplaceAdapter(config,parseIyzicoMarketplaceConfig(env),
    new IyzicoMarketplaceClient(new IyzicoHttpTransport(config)));
  const service=new PayoutService(new SupabasePayoutStore(adminSupabase() as unknown as PayoutRpcClient),adapter,
    verifyMarketplaceItem);
  const registered=await service.registerCandidates(Math.min(Math.max(limits.register??10,1),50));
  const processed:PayoutRunResult[]=[];
  for(let i=0;i<Math.min(Math.max(limits.process??10,1),50);i++){
    const result=await service.processNext();
    if(!result)break;
    processed.push(result);
  }
  return Object.freeze({state:'ran' as const,registered,processed});
}
