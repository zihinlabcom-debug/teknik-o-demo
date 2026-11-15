import {ownNotificationReadStates} from '../../../../../../../../src/lib/mobile-notification-reads';
import {mobileRead} from '../../../../../../../../src/lib/mobile-gateway';
import {mobileAccount,MobileError} from '../../../../../../../../src/lib/mobile-principal';
import {adminSupabase} from '@/lib/account-supabase';
export const dynamic='force-dynamic';
export async function GET(request:Request){return mobileRead(request,'technician',async()=>{
 const actor=mobileAccount();if(actor?.role!=='technician')throw new MobileError(403,'account_unavailable');
 const {data,error}=await adminSupabase().from('t111_case_notifications').select('id,service_request_id,kind,message,created_at').eq('recipient_id',actor.id).order('created_at',{ascending:false}).limit(51);
 if(error)throw new MobileError(503,'notifications_unavailable');
 const reads=await ownNotificationReadStates((data??[]).slice(0,50).map(row=>row.id));
 return {readStateAvailable:reads.available,ownerId:actor.id,scope:'case_notifications',truncated:(data??[]).length>50,items:(data??[]).slice(0,50).map(row=>({read:reads.available?reads.readIds.includes(row.id):null,id:row.id,requestId:row.service_request_id,kind:row.kind,message:row.message,createdAt:row.created_at}))};
})}
