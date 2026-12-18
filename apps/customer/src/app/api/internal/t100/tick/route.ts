import {runReviewedTick} from '@/lib/finance/iyzico/t154-reviewed-tick';
import {runDailyReportTick} from '@/lib/finance/iyzico/t154-daily-tick';
import {timingSafeEqual} from 'node:crypto';import {adminSupabase} from '@/lib/account-supabase';
import {runT100Tick} from '../../../../../../../../src/lib/t100-service-server';
export async function POST(request:Request){
 const secret=process.env.CRON_SECRET;
 if(!secret)return Response.json({error:'Worker yapılandırılmadı.'},{status:503});
 const received=Buffer.from(request.headers.get('authorization')??''),expected=Buffer.from('Bearer '+secret);
 if(received.length!==expected.length||!timingSafeEqual(received,expected))return Response.json({error:'Yetkisiz.'},{status:403});
 try{
  const db=adminSupabase();
  const start=Date.now();
  const batch=process.env.NEXT_PUBLIC_SUPABASE_URL==='https://ysbaycbflopdmzwfhhnc.supabase.co'&&
   process.env.STAGE12_IYZICO_SANDBOX_ENABLED==='true'&&process.env.T100_SIMULATION_ONLY!=='true';
  const result=await runT100Tick(db,start+9000,batch);
  const core=Date.now();
  const watch=process.env.NEXT_PUBLIC_SUPABASE_URL==='https://ysbaycbflopdmzwfhhnc.supabase.co'
   ?await db.rpc('t154_test_watch').then(r=>r.error?'unavailable':r.data,()=> 'unavailable'):'disabled';
  const observed=Date.now();
  const refundReview=observed-start>=9000?'deferred':await runReviewedTick(db).catch(()=>'review');
  const daily=Date.now()-start>=9000?'deferred':await runDailyReportTick(db).catch(()=>'unavailable');
  return Response.json({...result,...(batch?{batch:true}:{}),refundReview,daily,watch,elapsedMs:{core:core-start,watch:observed-core,refund:Date.now()-observed}},{headers:{'Cache-Control':'no-store'}});}
 catch{return Response.json({error:'Sonuçlandırma kuyruğu işlenemedi.'},{status:503});}
}
