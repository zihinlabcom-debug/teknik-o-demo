import 'server-only';
import {adminSupabase} from './account-supabase';
import {mobileAccount,MobileError} from '../../../../src/lib/mobile-principal';
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
function cursor(raw:string|null){
 if(raw===null)return null;
 if(raw.length>250||!/^[-_A-Za-z0-9]+$/.test(raw))throw new MobileError(400,'invalid_history_cursor');
 try{const value:unknown=JSON.parse(Buffer.from(raw,'base64url').toString('utf8'));
  if(!value||typeof value!=='object'||!('id'in value)||typeof value.id!=='string'||!uuid.test(value.id)||!('createdAt'in value)||typeof value.createdAt!=='string'||!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,6})?(?:Z|\+00:00)$/.test(value.createdAt)||!Number.isFinite(Date.parse(value.createdAt)))throw Error();
  if(new Date(value.createdAt).toISOString().slice(0,19)!==value.createdAt.slice(0,19))throw Error();
  return {id:value.id,createdAt:value.createdAt};
 }catch{throw new MobileError(400,'invalid_history_cursor')}
}
export async function readOwnJobHistory(rawCursor:string|null){
 const actor=mobileAccount();if(actor?.role!=='technician')throw new MobileError(403,'account_unavailable');
 const after=cursor(rawCursor),db=adminSupabase();
 let query=db.from('service_jobs').select('id,status,created_at').eq('technician_id',actor.id).in('status',['completed','cancelled']).order('created_at',{ascending:false}).order('id',{ascending:false});
 if(after)query=query.or(`created_at.lt.${after.createdAt},and(created_at.eq.${after.createdAt},id.lt.${after.id})`);
 const {data,error}=await query.limit(26);if(error)throw new MobileError(503,'job_history_unavailable');
 const items=(data??[]).slice(0,25).map(row=>{
  if(!uuid.test(row.id)||!['completed','cancelled'].includes(row.status)||!Number.isFinite(Date.parse(row.created_at)))throw new MobileError(503,'invalid_job_history');
  return {id:row.id,status:row.status as 'completed'|'cancelled',createdAt:row.created_at};
 });
 const last=items.at(-1);return {ownerId:actor.id,items,nextCursor:(data?.length??0)>25&&last?Buffer.from(JSON.stringify({id:last.id,createdAt:last.createdAt})).toString('base64url'):null};
}
