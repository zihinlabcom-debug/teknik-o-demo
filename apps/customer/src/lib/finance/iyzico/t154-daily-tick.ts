import {createHash} from 'node:crypto';
import type {SupabaseClient} from '@supabase/supabase-js';
import {parseIyzicoSandboxConfig} from './iyzico-config-contract';
import {readDailyTransactions} from './iyzico-daily-report';
function yesterdayIstanbul(now:Date){
 const parts=new Intl.DateTimeFormat('en-US',{timeZone:'Europe/Istanbul',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(now);
 const value=(type:string)=>parts.find(p=>p.type===type)?.value;
 const today=`${value('year')}-${value('month')}-${value('day')}`;
 return new Date(Date.parse(today+'T00:00:00Z')-86_400_000).toISOString().slice(0,10);
}
/** A prior calendar day only; the provider snapshot is observational, not settlement finality. */
export async function runDailyReportTick(db:SupabaseClient,env=process.env,now=new Date()){
 if(env.NEXT_PUBLIC_SUPABASE_URL!=='https://ysbaycbflopdmzwfhhnc.supabase.co'||
  env.STAGE12_IYZICO_SANDBOX_ENABLED!=='true'||env.T100_SIMULATION_ONLY==='true')return 'disabled';
 const day=yesterdayIstanbul(now);
 const prior=await db.from('finance_reconciliation_runs').select('provider_report_supplied').eq('run_day',day).maybeSingle();
 if(prior.error)throw Error('daily_run_lookup_failed');
 if(prior.data?.provider_report_supplied===true)return 'already_recorded';
 const complete=await readDailyTransactions(parseIyzicoSandboxConfig(env),day);
 const digest=createHash('sha256').update(JSON.stringify(complete.rows)).digest('hex');
 const saved=await db.rpc('t154_daily_external_reconciliation',{
  p_day:day,p_pages:complete.pages,p_digest:digest,p_rows:complete.rows});
 if(saved.error)throw Error('daily_run_persist_failed');
 return {day,pages:complete.pages,rows:complete.rows.length,findings:saved.data?.findings??null,
  evidenceLevel:'provider_report_unsigned',settlementFinal:false};
}
