// T154 A6 — payout tick budget and count-only summary (pure; unit-tested). No identifiers, keys or amounts leave the
// tick: the route response and finance_payout_tick_runs.counts carry counts only.
import type {PayoutRegisterResult,PayoutRunResult} from './payout-service';

export const PAYOUT_TICK_DEFAULT_BUDGET_MS=40_000;
export const PAYOUT_TICK_MAX_BUDGET_MS=50_000;
/** No new lease (which can make up to 8 provider calls) once less than this remains. */
export const PAYOUT_TICK_LEASE_RESERVE_MS=15_000;
/** No new provider call once less than this remains (one iyzico call is bounded by IYZICO_TIMEOUT_MS, max 30 s; the
 * route's maxDuration=60 leaves the remaining margin). */
export const PAYOUT_TICK_CALL_RESERVE_MS=10_000;

export type PayoutTickCounts={
  registered:number;registrationUnverified:number;registrationFailed:number;
  leases:number;approved:number;verified:number;blocked:number;failed:number;released:number;budgetStops:number;steps:number;
  recoveryReleased:number;recoveryPlanned:number;recoveryFailed:number;recoveryHeld:number;
};

/** T154 S1: counts of the database recovery step (t154_payout_recover); never identifiers. */
export type PayoutRecoveryCounts=Readonly<{released:number;planned:number;failed:number;held:number}>;
export const NO_PAYOUT_RECOVERY:PayoutRecoveryCounts=Object.freeze({released:0,planned:0,failed:0,held:0});

export function parsePayoutRecovery(value:unknown):PayoutRecoveryCounts{
  const v=value as Record<string,unknown>|null;
  const n=(x:unknown)=>typeof x==='number'&&Number.isSafeInteger(x)&&x>=0&&x<=1000?x:null;
  if(!v||typeof v!=='object')throw new Error('payout recovery result invalid');
  const r={released:n(v.released),planned:n(v.planned),failed:n(v.failed),held:n(v.held)};
  if(r.released===null||r.planned===null||r.failed===null||r.held===null)throw new Error('payout recovery result invalid');
  return Object.freeze({released:r.released,planned:r.planned,failed:r.failed,held:r.held});
}

export function payoutTickBudget(now:()=>number,budgetMs?:number){
  const total=Number.isSafeInteger(budgetMs)&&(budgetMs as number)>0?Math.min(budgetMs as number,PAYOUT_TICK_MAX_BUDGET_MS)
    :PAYOUT_TICK_DEFAULT_BUDGET_MS;
  const deadline=now()+total;
  return Object.freeze({
    deadline,
    provider:()=>deadline-now()>=PAYOUT_TICK_CALL_RESERVE_MS,
    lease:()=>deadline-now()>=PAYOUT_TICK_LEASE_RESERVE_MS,
  });
}

export function summarizePayoutTick(registered:readonly PayoutRegisterResult[],processed:readonly PayoutRunResult[],
  recovery:PayoutRecoveryCounts=NO_PAYOUT_RECOVERY):PayoutTickCounts{
  const c:PayoutTickCounts={registered:0,registrationUnverified:0,registrationFailed:0,leases:0,approved:0,
    verified:0,blocked:0,failed:0,released:0,budgetStops:0,steps:0,
    recoveryReleased:recovery.released,recoveryPlanned:recovery.planned,recoveryFailed:recovery.failed,recoveryHeld:recovery.held};
  for(const r of registered){
    if(r.state==='registered')c.registered++;
    else if(r.state==='unverified')c.registrationUnverified++;
    else c.registrationFailed++;
  }
  for(const p of processed){
    c.leases++;c.steps+=p.steps;
    if(p.state==='approved')c.approved++;
    else if(p.state==='verified')c.verified++;
    else if(p.state==='blocked')c.blocked++;
    else if(p.state==='failed')c.failed++;
    else c.released++;
    if(p.stoppedByBudget)c.budgetStops++;
  }
  return c;
}
