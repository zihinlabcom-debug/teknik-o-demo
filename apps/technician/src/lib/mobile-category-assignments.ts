import 'server-only';
import {adminSupabase} from './account-supabase';
import {mobileAccount,MobileError} from '../../../../src/lib/mobile-principal';
import {verifyMobilePassword} from '../../../../src/lib/mobile-password';
function actor(){const a=mobileAccount();if(a?.role!=='technician')throw new MobileError(403,'account_unavailable');return a}
export async function readOwnCategoryAssignments(){
 const a=actor(),db=adminSupabase();const [catalog,assigned]=await Promise.all([
  db.from('service_categories').select('id,name,requires_document,is_active',{count:'exact'}).order('name').limit(1000),
  db.from('technician_service_categories').select('category_id,approval_status',{count:'exact'}).eq('technician_id',a.id).limit(1000)]);
 if(catalog.error||assigned.error||catalog.count!==catalog.data?.length||assigned.count!==assigned.data?.length)throw new MobileError(503,'category_assignments_unavailable');
 return {ownerId:a.id,writeEnabled:process.env.T137_MOBILE_PROFILE_ENABLED==='true',catalog:(catalog.data??[]).map(row=>({id:row.id,name:row.name,active:row.is_active===true,requiresDocument:row.requires_document===true})),assigned:(assigned.data??[]).map(row=>({categoryId:row.category_id,status:row.approval_status}))};
}
export async function addOwnCategoryAssignment(raw:unknown,signal:AbortSignal){
 const a=actor();if(!raw||typeof raw!=='object'||Array.isArray(raw))throw new MobileError(400,'invalid_category');const body=raw as Record<string,unknown>;
 if(Object.keys(body).some(key=>!['categoryId','currentPassword'].includes(key))||typeof body.categoryId!=='string'||!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(body.categoryId))throw new MobileError(400,'invalid_category');
 const before=await readOwnCategoryAssignments();if(!before.catalog.some(row=>row.id===body.categoryId&&row.active))throw new MobileError(409,'category_unavailable');
 if(before.assigned.some(row=>row.categoryId===body.categoryId))return before;
 if(!await verifyMobilePassword(a.id,body.currentPassword))throw new MobileError(403,'invalid_password');if(signal.aborted)throw new MobileError(503,'request_cancelled');
 const {data,error}=await adminSupabase().rpc('add_technician_profile_category',{p_actor_id:a.id,p_category_id:body.categoryId});
 const saved=await readOwnCategoryAssignments(),assignment=saved.assigned.find(row=>row.categoryId===body.categoryId);
 if(!assignment||!error&&assignment.status!==data)throw new MobileError(503,'category_assignment_unconfirmed');return saved;
}
