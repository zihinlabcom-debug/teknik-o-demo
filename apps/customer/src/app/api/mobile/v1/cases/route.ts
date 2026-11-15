import {readOwnCaseDetail,readOwnCasePage} from '../../../../../../../../src/lib/mobile-case-detail';
import {mobileRead} from '../../../../../../../../src/lib/mobile-gateway';
import {MobileError,mobileAccount} from '../../../../../../../../src/lib/mobile-principal';
import {adminSupabase} from '../../../../../lib/account-supabase';
export const dynamic='force-dynamic';
export async function GET(request:Request){return mobileRead(request,'customer',async()=>{
 const actor=mobileAccount();if(actor?.role!=='customer')throw new MobileError(403,'account_unavailable');
 const id=new URL(request.url).searchParams.get('id');if(id!==null)return readOwnCaseDetail(new URL(request.url).searchParams.get('kind'),id);
 const kind=new URL(request.url).searchParams.get('kind');if(kind!==null)return readOwnCasePage(kind,new URL(request.url).searchParams.get('cursor'));
 const db=adminSupabase();
 const complaints=await db.from('service_complaints').select('id,service_request_id,status,description,created_at').eq('applicant_user_id',actor.id).order('created_at',{ascending:false}).limit(51);
 const warranties=await db.from('service_warranty_claims').select('id,service_request_id,status,description,created_at,customer_reason').eq('customer_id',actor.id).order('created_at',{ascending:false}).limit(51);
 if(complaints.error||warranties.error)throw new MobileError(503,'cases_unavailable');
 const project=(rows:NonNullable<typeof complaints.data>,kind:'complaint'|'warranty')=>rows.slice(0,50).map(row=>({id:row.id,requestId:row.service_request_id,status:row.status,description:row.description,createdAt:row.created_at,kind,...(kind==='warranty'?{customerReason:'customer_reason'in row&&typeof row.customer_reason==='string'?row.customer_reason:null}:{})}));
 return {ownerId:actor.id,truncated:(complaints.data??[]).length>50||(warranties.data??[]).length>50,complaints:project(complaints.data??[],'complaint'),warranties:project(warranties.data??[],'warranty')};
})}
