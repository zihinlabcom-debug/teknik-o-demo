import 'server-only';
import {readOwnJob} from './mobile-job';
import {technicianT100State,technicianT100Cancel} from './t100-server';
import {T100Error} from '../../../../src/lib/t100-rpc';
import {MobileError,mobileAccount} from '../../../../src/lib/mobile-principal';
import {verifyMobilePassword} from '../../../../src/lib/mobile-password';
import {adminSupabase} from './account-supabase';
export async function mobileCancellationOperation<T>(operation:()=>Promise<T>){try{return await operation()}catch(error){if(error instanceof T100Error)throw new MobileError(error.status>=500?503:error.status,error.code);throw error}}
export async function readOwnCancellation(id:string){
 const job=await readOwnJob(id);if(!job.requestId)throw new MobileError(503,'job_state_unavailable');
 if(job.status==='cancelled')return {jobId:id,status:job.status,policy:null,held:false,writeEnabled:false};
 const state=await technicianT100State(job.requestId);if(state.jobId!==id)throw new MobileError(409,'assignment_changed');
 return {jobId:id,status:job.status,policy:state.policy?{action:state.policy.action,version:state.policy.version,points:state.policy.points,startsAt:state.policy.startsAt}:null,held:state.operationalHold===true,writeEnabled:process.env.T137_MOBILE_LIFECYCLE_ENABLED==='true'};
}
export async function cancelOwnAssignment(id:string,input:unknown,signal:AbortSignal){
 const actor=mobileAccount();if(actor?.role!=='technician')throw new MobileError(403,'account_unavailable');
 if(!input||typeof input!=='object'||Array.isArray(input))throw new MobileError(400,'invalid_cancellation');
 const body=input as Record<string,unknown>;
 if(Object.keys(body).some(key=>!['version','reason','currentPassword'].includes(key))||typeof body.version!=='string'||!body.version||body.version.length>128||typeof body.reason!=='string'||!['availability','emergency','transport','other'].includes(body.reason))throw new MobileError(400,'invalid_cancellation');
 const before=await readOwnCancellation(id);if(before.held||before.policy?.action!=='cancel'||before.policy.version!==body.version)throw new MobileError(409,'cancellation_changed');
 if(!await verifyMobilePassword(actor.id,body.currentPassword))throw new MobileError(403,'invalid_password');
 if(signal.aborted)throw new MobileError(503,'request_cancelled');
 await technicianT100Cancel(id,{action:'cancel',version:body.version,reason:body.reason.trim()});
 // An old cancelled job remains owned by this technician even after redispatch.
 const {data,error}=await adminSupabase().from('service_jobs').select('id,status').eq('id',id).eq('technician_id',actor.id).maybeSingle();
 if(error||!data||data.status!=='cancelled')throw new MobileError(503,'cancellation_unconfirmed');
 return {jobId:id,status:'cancelled'};
}
