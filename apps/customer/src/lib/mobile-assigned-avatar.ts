import 'server-only';
import {adminSupabase} from './account-supabase';
import {mobileAccount,MobileError} from '../../../../src/lib/mobile-principal';

// No caller-supplied technician id or Storage path is accepted. Assignment and
// ownership are checked again immediately before issuing a short-lived URL.
export async function ownAssignedTechnicianAvatar(requestId:string,jobId:string|null):Promise<string|null>{
 const actor=mobileAccount();if(actor?.role!=='customer')throw new MobileError(403,'account_unavailable');
 if(!jobId)return null;
 const db=adminSupabase();
 const request=await db.from('service_requests').select('id').eq('id',requestId).eq('customer_id',actor.id).maybeSingle();
 if(request.error)throw new MobileError(503,'request_unavailable');if(!request.data)throw new MobileError(404,'request_unavailable');
 const job=await db.from('service_jobs').select('technician_id,status').eq('id',jobId).eq('service_request_id',requestId).maybeSingle();
 if(job.error)throw new MobileError(503,'job_state_unavailable');
 if(!job.data||!['assigned','in_progress','completed'].includes(job.data.status))return null;
 const technician=job.data.technician_id;
 if(typeof technician!=='string'||!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(technician))throw new MobileError(503,'invalid_assigned_technician');
 const profile=await db.from('technician_profiles').select('avatar_path').eq('user_id',technician).maybeSingle();
 if(profile.error)throw new MobileError(503,'assigned_avatar_unavailable');if(!profile.data?.avatar_path)return null;
 const expected=`technician/${technician}/avatar`;
 if(profile.data.avatar_path!==expected)throw new MobileError(503,'invalid_avatar_path');
 const signed=await db.storage.from('profile-avatars').createSignedUrl(expected,120);
 if(signed.error||!signed.data?.signedUrl)throw new MobileError(503,'assigned_avatar_unavailable');
 return signed.data.signedUrl;
}
