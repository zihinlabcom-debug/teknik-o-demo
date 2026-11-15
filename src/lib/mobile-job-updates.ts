import 'server-only';
import {createClient} from '@supabase/supabase-js';
import {mobileAccount,MobileError} from './mobile-principal';
const uuid=(value:unknown):value is string=>typeof value==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(value);
function own(role:'customer'|'technician',id:string){
 const actor=mobileAccount();if(actor?.role!==role)throw new MobileError(403,'account_unavailable');if(!uuid(id))throw new MobileError(400,'invalid_job_update_parent');
 if(process.env.NEXT_PUBLIC_SUPABASE_URL!=='https://ysbaycbflopdmzwfhhnc.supabase.co'||!process.env.SUPABASE_SERVICE_ROLE_KEY)throw new MobileError(503,'mobile_disabled');
 return {actor,db:createClient(process.env.NEXT_PUBLIC_SUPABASE_URL,process.env.SUPABASE_SERVICE_ROLE_KEY,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}})};
}
const enabled=()=>process.env.T137_MOBILE_JOB_UPDATES_ENABLED==='true';
export function jobUpdateInput(raw:unknown){
 if(!raw||typeof raw!=='object'||Array.isArray(raw))throw new MobileError(400,'invalid_job_update');const body=raw as Record<string,unknown>;
 if(Object.keys(body).some(key=>!['key','kind','message','delayMinutes'].includes(key))||!uuid(body.key)||(body.kind!=='private_note'&&body.kind!=='arrival_delay')||typeof body.message!=='string'||body.message.trim().length<10||body.message.trim().length>2000||
  (body.kind==='private_note'&&body.delayMinutes!==null)||(body.kind==='arrival_delay'&&(!Number.isSafeInteger(body.delayMinutes)||Number(body.delayMinutes)<1||Number(body.delayMinutes)>240)))throw new MobileError(400,'invalid_job_update');
 return {key:body.key,kind:body.kind,message:body.message.trim(),delayMinutes:body.delayMinutes as number|null};
}
export async function readOwnJobUpdates(id:string){
 const {actor,db}=own('technician',id),job=await db.from('service_jobs').select('id,status').eq('id',id).eq('technician_id',actor.id).maybeSingle();
 if(job.error)throw new MobileError(503,'job_state_unavailable');if(!job.data)throw new MobileError(404,'job_unavailable');
 if(!enabled())return {ownerId:actor.id,jobId:id,available:false,writeEnabled:false,truncated:false,items:[]};
 const {data,error}=await db.from('mobile_job_updates').select('id,idempotency_key,kind,message,estimated_delay_minutes,created_at').eq('job_id',id).eq('technician_id',actor.id).order('created_at',{ascending:false}).order('id',{ascending:false}).limit(51);
 if(error)throw new MobileError(503,'job_updates_unavailable');return {ownerId:actor.id,jobId:id,available:true,writeEnabled:['assigned','in_progress'].includes(job.data.status),truncated:(data?.length??0)>50,items:(data??[]).slice(0,50).map(row=>({id:row.id,key:row.idempotency_key,kind:row.kind,message:row.message,delayMinutes:row.estimated_delay_minutes,createdAt:row.created_at}))};
}
export async function submitOwnJobUpdate(id:string,raw:unknown,signal:AbortSignal){
 const {actor,db}=own('technician',id);if(!enabled())throw new MobileError(503,'job_updates_not_installed');const body=jobUpdateInput(raw);
 if(signal.aborted)throw new MobileError(503,'request_cancelled');
 const {data,error}=await db.rpc('mobile_submit_job_update',{p_actor_id:actor.id,p_job_id:id,p_key:body.key,p_kind:body.kind,p_message:body.message,p_delay_minutes:body.delayMinutes});
 if(error?.message==='Mobile actor denied')throw new MobileError(403,'account_unavailable');
 if(error?.message==='Own assigned job required')throw new MobileError(404,'job_unavailable');
 if(error?.message==='Job update rate limit')throw new MobileError(429,'job_update_rate_limited');
 if(error?.code)throw new MobileError(error.code==='P0001'?409:503,error.code==='P0001'?'job_update_rejected':'job_update_unavailable');
 const saved=await db.from('mobile_job_updates').select('id,kind,message,estimated_delay_minutes,created_at').eq('job_id',id).eq('technician_id',actor.id).eq('idempotency_key',body.key).maybeSingle();
 if(saved.error||!saved.data)throw new MobileError(503,'job_update_unconfirmed');
 if(saved.data.kind!==body.kind||saved.data.message!==body.message||saved.data.estimated_delay_minutes!==body.delayMinutes)throw new MobileError(409,'job_update_intent_conflict');
 if(!error&&data!==saved.data.id)throw new MobileError(503,'job_update_unconfirmed');
 return {ownerId:actor.id,jobId:id,id:saved.data.id,key:body.key,kind:saved.data.kind,message:saved.data.message,delayMinutes:saved.data.estimated_delay_minutes,createdAt:saved.data.created_at};
}
export async function readOwnRequestDelays(id:string){
 const {actor,db}=own('customer',id),request=await db.from('service_requests').select('id').eq('id',id).eq('customer_id',actor.id).maybeSingle();
 if(request.error)throw new MobileError(503,'request_unavailable');if(!request.data)throw new MobileError(404,'request_unavailable');
 if(!enabled())return {ownerId:actor.id,requestId:id,available:false,truncated:false,items:[]};
 const jobs=await db.from('service_jobs').select('id').eq('service_request_id',id).order('created_at',{ascending:false}).limit(51);
 if(jobs.error||!jobs.data||jobs.data.length>50)throw new MobileError(503,'request_jobs_unavailable');
 if(!jobs.data.length)return {ownerId:actor.id,requestId:id,available:true,truncated:false,items:[]};
 // Private notes are excluded in the database query, not merely hidden by UI.
 const {data,error}=await db.from('mobile_job_updates').select('id,job_id,message,estimated_delay_minutes,created_at').in('job_id',jobs.data.map(row=>row.id)).eq('kind','arrival_delay').order('created_at',{ascending:false}).order('id',{ascending:false}).limit(51);
 if(error)throw new MobileError(503,'request_delays_unavailable');return {ownerId:actor.id,requestId:id,available:true,truncated:(data?.length??0)>50,items:(data??[]).slice(0,50).map(row=>({id:row.id,jobId:row.job_id,message:row.message,delayMinutes:row.estimated_delay_minutes,createdAt:row.created_at}))};
}
