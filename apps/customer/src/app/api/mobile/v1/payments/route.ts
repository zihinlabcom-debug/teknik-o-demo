import {mobileRead} from '../../../../../../../../src/lib/mobile-gateway';
import {mobileAccount,MobileError} from '../../../../../../../../src/lib/mobile-principal';
import {mobileMoneyMinor} from '../../../../../../../../src/lib/mobile-money';
import {adminSupabase} from '@/lib/account-supabase';
export const dynamic='force-dynamic';
function historyCursor(raw:string|null){
 if(raw===null)return null;if(raw.length>250||!/^[-_A-Za-z0-9]+$/.test(raw))throw new MobileError(400,'invalid_history_cursor');
 try{const v:unknown=JSON.parse(Buffer.from(raw,'base64url').toString('utf8'));if(!v||typeof v!=='object'||!('id'in v)||typeof v.id!=='string'||!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(v.id)||!('createdAt'in v)||typeof v.createdAt!=='string'||!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,6})?(?:Z|\+00:00)$/.test(v.createdAt)||!Number.isFinite(Date.parse(v.createdAt))||new Date(v.createdAt).toISOString().slice(0,19)!==v.createdAt.slice(0,19))throw Error();return {id:v.id,createdAt:v.createdAt}}catch{throw new MobileError(400,'invalid_history_cursor')}
}
export async function GET(request:Request){return mobileRead(request,'customer',async()=>{
 const actor=mobileAccount();if(actor?.role!=='customer')throw new MobileError(403,'account_unavailable');
 const params=new URL(request.url).searchParams,paged=params.get('history')==='1';if(params.has('history')&&!paged||params.has('cursor')&&!paged)throw new MobileError(400,'invalid_history_cursor');const after=paged?historyCursor(params.get('cursor')):null,size=paged?25:50;
 let query=adminSupabase().from('finance_payment_intents').select('id,service_request_id,purpose,provider,environment,status,currency,amount,authorized_amount,captured_amount,refunded_amount,created_at').eq('customer_id',actor.id).eq('environment','sandbox').order('created_at',{ascending:false}).order('id',{ascending:false});
 if(after)query=query.or(`created_at.lt.${after.createdAt},and(created_at.eq.${after.createdAt},id.lt.${after.id})`);
 const {data,error}=await query.limit(size+1);
 if(error)throw new MobileError(503,'payments_unavailable');
 const rows=(data??[]).slice(0,size),last=rows.at(-1),more=(data?.length??0)>size;
 return {ownerId:actor.id,truncated:more,...(paged?{nextCursor:more&&last?Buffer.from(JSON.stringify({id:last.id,createdAt:last.created_at})).toString('base64url'):null}:{}),items:rows.map(row=>({id:row.id,requestId:row.service_request_id,purpose:row.purpose,provider:row.provider,environment:row.environment,status:row.status,currency:row.currency,amountMinor:mobileMoneyMinor(row.amount),authorizedMinor:mobileMoneyMinor(row.authorized_amount),capturedMinor:mobileMoneyMinor(row.captured_amount),refundedMinor:mobileMoneyMinor(row.refunded_amount),createdAt:row.created_at}))};
})}
