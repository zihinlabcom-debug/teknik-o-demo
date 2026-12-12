// T154 A6 — marketplace payout worker endpoint (pg_cron -> pg_net -> here). Separate from the T100 tick: its own
// secret (T154_PAYOUT_CRON_SECRET, never CRON_SECRET), its own run log, counts-only response, no logging.
// Does nothing unless IYZICO_MARKETPLACE_ENABLED=true AND the database merchant_model is 'marketplace'.
import {timingSafeEqual} from 'node:crypto';
import {runT154MarketplacePayoutTick} from '@/lib/finance/marketplace/payout-queue';

export const runtime='nodejs';
export const maxDuration=60;
export const dynamic='force-dynamic';

const NO_STORE={'Cache-Control':'no-store'};

export async function POST(request:Request){
  const secret=process.env.T154_PAYOUT_CRON_SECRET;
  if(!secret||secret.length<32)return Response.json({error:'Hak ediş çalışanı yapılandırılmadı.'},{status:503,headers:NO_STORE});
  const received=Buffer.from(request.headers.get('authorization')??''),expected=Buffer.from('Bearer '+secret);
  if(received.length!==expected.length||!timingSafeEqual(received,expected))
    return Response.json({error:'Yetkisiz.'},{status:403,headers:NO_STORE});
  try{
    const result=await runT154MarketplacePayoutTick();
    return Response.json(result,{status:result.state==='failed'?503:200,headers:NO_STORE});
  }catch{return Response.json({error:'Hak ediş kuyruğu işlenemedi.'},{status:503,headers:NO_STORE});}
}
