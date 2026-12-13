// T154 A5/A6 — marketplace payout tick (durable queue in finance_payout_assignments, leased by the database).
// Off unless BOTH switches are on: IYZICO_MARKETPLACE_ENABLED (environment) and merchant_model='marketplace'
// (database; every payout RPC refuses or returns nothing otherwise). A6: called only by the dedicated
// /api/internal/t154/payout-tick route; the standard T100 tick (runT100Tick) stays independent.
// B5: a wall-clock budget (default 40 s, cap 50 s) is checked before every provider call; no new lease starts in the
// last 15 s; at most `register` registration reads and `process` leases per run (default 10, cap 50). B10: every run
// that reaches the database is recorded in finance_payout_tick_runs with counts only.
import 'server-only';
import {adminSupabase} from '@/lib/account-supabase';
import {IyzicoMarketplaceAdapter,verifyMarketplaceItem} from '../iyzico/iyzico-adapter';
import {IyzicoMarketplaceClient} from '../iyzico/iyzico-client';
import {loadIyzicoSandboxConfig} from '../iyzico/iyzico-config';
import {parseIyzicoMarketplaceConfig} from '../iyzico/iyzico-config-contract';
import {IyzicoHttpTransport} from '../iyzico/iyzico-transport';
import {SupabasePayoutStore,type PayoutRpcClient} from './payout-repository';
import {PayoutService,type PayoutBudget} from './payout-service';
import {
  NO_PAYOUT_RECOVERY,parsePayoutRecovery,summarizePayoutTick,payoutTickBudget,type PayoutTickCounts,
} from './payout-tick-contract';

export type PayoutTickResult=Readonly<
  {state:'disabled'|'configuration_invalid'|'marketplace_disabled'|'tick_overlap'}|
  {state:'ran'|'failed';counts:PayoutTickCounts}
>;

type TickRpc={rpc(fn:string,args?:Record<string,unknown>):PromiseLike<{data:unknown;error:{message?:string}|null}>};

export async function runT154MarketplacePayoutTick(
  env:Record<string,string|undefined>=process.env,
  limits:Readonly<{register?:number;process?:number;budgetMs?:number}>={},
  now:()=>number=Date.now,
):Promise<PayoutTickResult>{
  let enabled:boolean;
  try{enabled=parseIyzicoMarketplaceConfig(env).enabled;}catch{return Object.freeze({state:'configuration_invalid' as const});}
  if(!enabled)return Object.freeze({state:'disabled' as const});
  const db=adminSupabase() as unknown as TickRpc&PayoutRpcClient;
  const begin=await db.rpc('t154_payout_tick_begin');
  const runId=(begin.data as {runId?:unknown;reason?:unknown}|null)?.runId;
  if(begin.error||typeof runId!=='number'){
    const reason=(begin.data as {reason?:unknown}|null)?.reason;
    return Object.freeze({state:reason==='tick_overlap'?'tick_overlap' as const:'marketplace_disabled' as const});
  }
  const budget=payoutTickBudget(now,limits.budgetMs);
  const counts=summarizePayoutTick([],[]);
  let failed=false;
  try{
    const config=loadIyzicoSandboxConfig();
    // T154 S1: the transport gets the same marketplace flag as the adapter; without it the transport stays
    // marketplace-disabled and refuses PUT /payment/item and POST /payment/iyzipos/item/approve (sandbox_endpoint_denied).
    const marketplace=parseIyzicoMarketplaceConfig(env);
    const adapter=new IyzicoMarketplaceAdapter(config,marketplace,
      new IyzicoMarketplaceClient(new IyzicoHttpTransport(config,fetch,undefined,marketplace)));
    const service=new PayoutService(new SupabasePayoutStore(db),adapter,verifyMarketplaceItem);
    const callBudget:PayoutBudget=budget.provider;
    // T154 S1: database-only recovery first (no provider call): proven-not-applied update exhaustion is released and
    // released items get their next revision planned, so the lease loop below picks them up in this same tick.
    const recovered=await db.rpc('t154_payout_recover',{p_limit:Math.min(Math.max(limits.process??10,1),50)});
    const recovery=recovered.error?NO_PAYOUT_RECOVERY:parsePayoutRecovery(recovered.data);
    const registered=await service.registerCandidates(Math.min(Math.max(limits.register??10,1),50),callBudget);
    const processed=[];
    for(let i=0;i<Math.min(Math.max(limits.process??10,1),50);i++){
      const result=await service.processNext(180,budget.lease);
      if(!result)break;
      processed.push(result);
      if(result.stoppedByBudget)break;
    }
    Object.assign(counts,summarizePayoutTick(registered,processed,recovery));
  }catch{failed=true;}
  try{await db.rpc('t154_payout_tick_finish',{p_run_id:runId,p_state:failed?'failed':'succeeded',
    p_code:failed?'tick_failed':(counts.budgetStops>0?'tick_budget_reached':null),p_counts:counts});}
  catch{/* the run is closed as abandoned after 10 minutes */}
  return Object.freeze({state:failed?'failed' as const:'ran' as const,counts:Object.freeze({...counts})});
}
