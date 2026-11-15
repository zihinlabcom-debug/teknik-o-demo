import 'server-only';
import {createClient} from '@supabase/supabase-js';
import {mobileAccount,MobileError} from './mobile-principal';
export async function readOwnCaseDetail(kind:unknown,id:string){
 const actor=mobileAccount();if(!actor)throw new MobileError(401,'invalid_session');
 if((kind!=='complaint'&&kind!=='warranty')||!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(id))throw new MobileError(400,'invalid_case');if(kind==='warranty'&&actor.role!=='customer')throw new MobileError(403,'account_unavailable');
 if(process.env.NEXT_PUBLIC_SUPABASE_URL!=='https://ysbaycbflopdmzwfhhnc.supabase.co'||!process.env.SUPABASE_SERVICE_ROLE_KEY)throw new MobileError(503,'mobile_disabled');
 const db=createClient(process.env.NEXT_PUBLIC_SUPABASE_URL,process.env.SUPABASE_SERVICE_ROLE_KEY,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}});
 const result=kind==='warranty'
  ?await db.from('service_warranty_claims').select('id,service_request_id,status,description,created_at,customer_reason').eq('customer_id',actor.id).eq('id',id).maybeSingle()
  :await db.from('service_complaints').select('id,service_request_id,status,description,created_at').eq('applicant_user_id',actor.id).eq('id',id).maybeSingle();
 const {data,error}=result;
 if(error)throw new MobileError(503,'cases_unavailable');if(!data)throw new MobileError(404,'case_unavailable');
 if(data.id!==id.toLowerCase()||typeof data.service_request_id!=='string'||!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(data.service_request_id)||typeof data.status!=='string'||typeof data.description!=='string'||data.description.length>1000||!Number.isFinite(Date.parse(data.created_at)))throw new MobileError(503,'invalid_case');
 let customerReason:string|null=null;if(kind==='warranty'){if(!('customer_reason'in data)||!(data.customer_reason===null||typeof data.customer_reason==='string'&&data.customer_reason.length<=1000))throw new MobileError(503,'invalid_case');customerReason=data.customer_reason}
 const row={id:data.id,requestId:data.service_request_id,status:data.status,description:data.description,createdAt:data.created_at,kind,...(kind==='warranty'?{customerReason}:{})};
 return {ownerId:actor.id,truncated:false,complaints:kind==='complaint'?[row]:[],warranties:kind==='warranty'?[row]:[]};
}

function pageCursor(raw:string|null){if(raw===null)return null;if(raw.length>250||!/^[-_A-Za-z0-9]+$/.test(raw))throw new MobileError(400,'invalid_history_cursor');try{const value:unknown=JSON.parse(Buffer.from(raw,'base64url').toString('utf8'));if(!value||typeof value!=='object'||!('id'in value)||typeof value.id!=='string'||!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(value.id)||!('createdAt'in value)||typeof value.createdAt!=='string'||!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,6})?(?:Z|\+00:00)$/.test(value.createdAt)||!Number.isFinite(Date.parse(value.createdAt))||new Date(value.createdAt).toISOString().slice(0,19)!==value.createdAt.slice(0,19))throw Error();return {id:value.id,createdAt:value.createdAt}}catch{throw new MobileError(400,'invalid_history_cursor')}}
export async function readOwnCasePage(kind:unknown,rawCursor:string|null){
 const actor=mobileAccount();if(!actor)throw new MobileError(401,'invalid_session');if(kind!=='complaint'&&kind!=='warranty')throw new MobileError(400,'invalid_case');if(kind==='warranty'&&actor.role!=='customer')throw new MobileError(403,'account_unavailable');const after=pageCursor(rawCursor);
 if(process.env.NEXT_PUBLIC_SUPABASE_URL!=='https://ysbaycbflopdmzwfhhnc.supabase.co'||!process.env.SUPABASE_SERVICE_ROLE_KEY)throw new MobileError(503,'mobile_disabled');const db=createClient(process.env.NEXT_PUBLIC_SUPABASE_URL,process.env.SUPABASE_SERVICE_ROLE_KEY,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}});
 const base=kind==='warranty'
  ?db.from('service_warranty_claims').select('id,service_request_id,status,description,created_at,customer_reason').eq('customer_id',actor.id)
  :db.from('service_complaints').select('id,service_request_id,status,description,created_at').eq('applicant_user_id',actor.id);
 let query=base.order('created_at',{ascending:false}).order('id',{ascending:false});if(after)query=query.or(`created_at.lt.${after.createdAt},and(created_at.eq.${after.createdAt},id.lt.${after.id})`);
 const {data,error}=await query.limit(26);if(error)throw new MobileError(503,'cases_unavailable');const rows=(data??[]).slice(0,25).map(row=>{
  if(typeof row.id!=='string'||!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(row.id)||typeof row.service_request_id!=='string'||!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(row.service_request_id)||typeof row.status!=='string'||typeof row.description!=='string'||row.description.length>1000||!Number.isFinite(Date.parse(row.created_at)))throw new MobileError(503,'invalid_case');
  let customerReason:string|null=null;if(kind==='warranty'){if(!('customer_reason'in row)||!(row.customer_reason===null||typeof row.customer_reason==='string'&&row.customer_reason.length<=1000))throw new MobileError(503,'invalid_case');customerReason=row.customer_reason}
  return {id:row.id,requestId:row.service_request_id,status:row.status,description:row.description,createdAt:row.created_at,kind,...(kind==='warranty'?{customerReason}:{})};
 });const last=rows.at(-1),more=(data?.length??0)>25;return {ownerId:actor.id,truncated:more,complaints:kind==='complaint'?rows:[],warranties:kind==='warranty'?rows:[],nextCursor:more&&last?Buffer.from(JSON.stringify({id:last.id,createdAt:last.createdAt})).toString('base64url'):null};
}
