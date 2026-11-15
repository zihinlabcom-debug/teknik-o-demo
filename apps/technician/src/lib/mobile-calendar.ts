import 'server-only';
import {adminSupabase} from './account-supabase';
import {MobileError,mobileAccount} from '../../../../src/lib/mobile-principal';
export async function readOwnCalendar(){
 const actor=mobileAccount();if(actor?.role!=='technician')throw new MobileError(403,'account_unavailable');
 const db=adminSupabase();
 const {data:jobs,error:jobError}=await db.from('service_jobs').select('id').eq('technician_id',actor.id).in('status',['assigned','in_progress']).order('assigned_at',{ascending:false}).limit(51);
 if(jobError)throw new MobileError(503,'calendar_unavailable');
 const ids=(jobs??[]).slice(0,50).map(row=>row.id);
 if(!ids.length)return {scope:'recent_active_jobs',truncated:false,appointments:[]};
 const {data,error}=await db.from('service_appointments').select('id,job_id,status,starts_at,ends_at').in('job_id',ids).in('status',['scheduled','confirmed']).order('starts_at',{ascending:true}).limit(101);
 if(error)throw new MobileError(503,'calendar_unavailable');
 return {scope:'recent_active_jobs',truncated:(jobs??[]).length>50||(data??[]).length>100,appointments:(data??[]).slice(0,100).map(row=>({id:row.id,jobId:row.job_id,status:row.status,startsAt:row.starts_at,endsAt:row.ends_at}))};
}
