import 'server-only';
import {createClient} from '@supabase/supabase-js';
import {mobileAccount,MobileError} from './mobile-principal';
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
function cursor(raw:string|null){
 if(raw===null)return null;
 if(raw.length>250||!/^[-_A-Za-z0-9]+$/.test(raw))throw new MobileError(400,'invalid_history_cursor');
 try{const value:unknown=JSON.parse(Buffer.from(raw,'base64url').toString('utf8'));
  if(!value||typeof value!=='object'||!('id'in value)||typeof value.id!=='string'||!uuid.test(value.id)||!('startsAt'in value)||typeof value.startsAt!=='string'||!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,6})?(?:Z|\+00:00)$/.test(value.startsAt)||!Number.isFinite(Date.parse(value.startsAt)))throw Error();
  if(new Date(value.startsAt).toISOString().slice(0,19)!==value.startsAt.slice(0,19))throw Error();
  return {id:value.id,startsAt:value.startsAt};
 }catch{throw new MobileError(400,'invalid_history_cursor')}
}

export async function readOwnAppointmentHistory(rawCursor:string|null){
 const actor=mobileAccount();if(!actor)throw new MobileError(401,'invalid_session');const after=cursor(rawCursor);
 if(process.env.NEXT_PUBLIC_SUPABASE_URL!=='https://ysbaycbflopdmzwfhhnc.supabase.co'||!process.env.SUPABASE_SERVICE_ROLE_KEY)throw new MobileError(503,'mobile_disabled');
 const db=createClient(process.env.NEXT_PUBLIC_SUPABASE_URL,process.env.SUPABASE_SERVICE_ROLE_KEY,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}});
 let query=db.from('service_appointments').select('id,job_id,status,starts_at,ends_at,service_jobs!inner(service_request_id,technician_id,service_requests!inner(customer_id))').eq(actor.role==='customer'?'service_jobs.service_requests.customer_id':'service_jobs.technician_id',actor.id).order('starts_at',{ascending:false}).order('id',{ascending:false});
 if(after)query=query.or(`starts_at.lt.${after.startsAt},and(starts_at.eq.${after.startsAt},id.lt.${after.id})`);
 const {data,error}=await query.limit(26);if(error)throw new MobileError(503,'appointment_history_unavailable');
 const items=(data??[]).slice(0,25).map(row=>{
  const job:unknown=row.service_jobs;
  if(!uuid.test(row.id)||!uuid.test(row.job_id)||!['scheduled','confirmed','completed','cancelled','rescheduled'].includes(row.status)||!Number.isFinite(Date.parse(row.starts_at))||row.ends_at!==null&&!Number.isFinite(Date.parse(row.ends_at))||!job||typeof job!=='object'||Array.isArray(job)||!('service_request_id'in job)||typeof job.service_request_id!=='string'||!uuid.test(job.service_request_id))throw new MobileError(503,'invalid_appointment_history');
  return {id:row.id,jobId:row.job_id,requestId:job.service_request_id,status:row.status,startsAt:row.starts_at,endsAt:row.ends_at};
 });const last=items.at(-1);
 return {ownerId:actor.id,items,nextCursor:(data?.length??0)>25&&last?Buffer.from(JSON.stringify({id:last.id,startsAt:last.startsAt})).toString('base64url'):null};
}
