import 'server-only';
import {adminSupabase} from './account-supabase';
import {mobileAccount,MobileError} from '../../../../src/lib/mobile-principal';
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
function own(){const account=mobileAccount();if(account?.role!=='customer')throw new MobileError(403,'account_unavailable');if(process.env.T137_MOBILE_RATINGS_ENABLED!=='true')throw new MobileError(503,'private_rating_not_installed');return account}
export async function readOwnRating(id:string){
 const actor=own();if(!uuid.test(id))throw new MobileError(400,'invalid_request');const db=adminSupabase();
 const parent=await db.from('service_requests').select('id,status').eq('id',id).eq('customer_id',actor.id).maybeSingle();if(parent.error)throw new MobileError(503,'rating_unavailable');if(!parent.data)throw new MobileError(404,'request_unavailable');
 const {data,error}=await db.from('mobile_private_service_ratings').select('id,stars,comment,created_at').eq('service_request_id',id).eq('customer_id',actor.id).maybeSingle();if(error)throw new MobileError(503,'rating_unavailable');
 return {ownerId:actor.id,requestId:id,eligible:parent.data.status==='completed',visibility:'private' as const,entry:data?{id:data.id,stars:data.stars,comment:data.comment,createdAt:data.created_at}:null};
}
export async function submitOwnRating(id:string,raw:unknown,signal:AbortSignal){
 const actor=own();if(!raw||typeof raw!=='object'||Array.isArray(raw))throw new MobileError(400,'invalid_rating');const body=raw as Record<string,unknown>;
 if(Object.keys(body).some(key=>!['stars','comment'].includes(key))||!Number.isInteger(body.stars)||Number(body.stars)<1||Number(body.stars)>5||typeof body.comment!=='string'||body.comment.trim().length>2000)throw new MobileError(400,'invalid_rating');
 const before=await readOwnRating(id);if(!before.eligible)throw new MobileError(409,'completed_service_required');if(before.entry&&(before.entry.stars!==body.stars||before.entry.comment!==body.comment.trim()))throw new MobileError(409,'rating_already_recorded');
 if(signal.aborted)throw new MobileError(503,'request_cancelled');
 const {data,error}=await adminSupabase().rpc('mobile_submit_private_service_rating',{p_actor_id:actor.id,p_request_id:id,p_stars:body.stars,p_comment:body.comment.trim()});
 if(error?.message==='Mobile actor denied')throw new MobileError(403,'account_unavailable');
 if(error?.code)throw new MobileError(error.code==='P0001'?409:503,error.code==='P0001'?'rating_rejected':'rating_unavailable');
 const saved=await readOwnRating(id);if(!saved.entry)throw new MobileError(503,'rating_write_unconfirmed');if(saved.entry.stars!==body.stars||saved.entry.comment!==body.comment.trim())throw new MobileError(409,'rating_already_recorded');if(!error&&saved.entry.id!==data)throw new MobileError(503,'rating_write_unconfirmed');return saved;
}
