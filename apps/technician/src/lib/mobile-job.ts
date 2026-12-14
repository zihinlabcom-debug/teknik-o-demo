import {readServiceLocation} from '../../../../src/lib/mobile-service-location';
import 'server-only';
import {technicianJobDetail,technicianOffers,acceptTechnicianDispatch,createTechnicianAppointment,startTechnicianJob,completeTechnicianJob} from './operation-server';
import {OperationError} from './operation-error';
import {adminSupabase} from './account-supabase';
import {requireId} from './operation-guard';
import {MobileError,mobileAccount} from '../../../../src/lib/mobile-principal';
import {technicianCommandInput} from '../../../../src/lib/mobile-service-command';
import {ownOfferWindows,readOwnOfferState} from './mobile-offer-window';
export async function mobileOperation<T>(operation:()=>Promise<T>):Promise<T>{
    try{return await operation()}catch(error){
        if(error instanceof OperationError)throw new MobileError(error.status>=500?503:error.status,error.code);
        throw error;
    }
}
export async function readOwnJob(id:string){
    const actor=mobileAccount();if(!actor||actor.role!=='technician')throw new MobileError(403,'account_unavailable');
    const job=await technicianJobDetail(id);
    const {data:report,error}=await adminSupabase().from('t100_completion_reports').select('reported_at,deadline')
        .eq('job_id',id).eq('technician_id',actor.id).is('voided_at',null).maybeSingle();
    if(error)throw new MobileError(503,'job_state_unavailable');
    const timeline=([['assigned','assigned_at'],['started','started_at'],['completed','completed_at'],['cancelled','cancelled_at']] as const).flatMap(([kind,key])=>{const at=job[key];if(at===null||at===undefined)return [];if(typeof at!=='string'||!Number.isFinite(Date.parse(at)))throw new MobileError(503,'job_timeline_unavailable');return [{kind,at}]}).sort((a,b)=>Date.parse(a.at)-Date.parse(b.at));
    const location=await readServiceLocation(job.address,{city:async id=>{const result=await adminSupabase().from('cities').select('name').eq('id',id).maybeSingle();if(result.error)throw new MobileError(503,'service_location_unavailable');return result.data},district:async(id,cityId)=>{const result=await adminSupabase().from('districts').select('name').eq('id',id).eq('city_id',cityId).maybeSingle();if(result.error)throw new MobileError(503,'service_location_unavailable');return result.data}});
    return {location,timeline,id:job.id,...(typeof job.service_request_id==='string'?{requestId:job.service_request_id}:{}),status:job.status,category:job.category?.name??null,addressLine:job.address?.address_line??null,
        canSchedule:job.status==='assigned'&&!job.has_active_appointment&&!job.appointment_scheduling_expired,
        completionReport:report?{reportedAt:report.reported_at,deadline:report.deadline}:null,
        appointments:job.appointments.map(item=>({id:item.id,status:item.status,startsAt:item.starts_at,endsAt:item.ends_at}))};
}
export async function readOwnOffer(id:string){
    if(mobileAccount()?.role!=='technician')throw new MobileError(403,'account_unavailable');
    requireId(id);
    const offer=(await technicianOffers(50)).find(row=>row.id===id);
    if(!offer)return readOwnOfferState(id);
    const window=(await ownOfferWindows([id])).find(row=>row.id===id);
    if(!window)return readOwnOfferState(id);
    const category=offer.request?.category_id?await adminSupabase().from('service_categories').select('name').eq('id',offer.request.category_id).maybeSingle():{data:null,error:null};
    if(category.error)throw new MobileError(503,'offer_unavailable');
    const amount=Number(offer.quote?.total_amount);
    return {id:offer.id,status:window.status,expiresAt:window.expiresAt,serverNow:window.serverNow,canAccept:window.canAccept,canDecline:window.canDecline,category:category.data?.name??null,totalAmount:Number.isFinite(amount)&&amount>0?amount:null,currency:offer.quote?.currency==='TRY'?'TRY':null,
        // T152: preliminary kombi diagnosis and price ceiling; no customer identity or address.
        diagnosisSummary:Array.isArray((offer as {diagnosisSummary?:unknown}).diagnosisSummary)?(offer as {diagnosisSummary:{label:string;value:string}[]}).diagnosisSummary:[]};
}
export async function runOwnJobCommand(id:string,command:unknown,body:unknown){
    if(mobileAccount()?.role!=='technician')throw new MobileError(403,'account_unavailable');
    requireId(id);const input=technicianCommandInput(command,body);
    if(input.command==='accept'){
        // Canonical helper: atomic acceptance, stable per-dispatch/actor key,
        // exclusion check and active-assignment check on idempotent replay.
        const accepted=await acceptTechnicianDispatch(id);return {job:await readOwnJob(accepted.id)};
    }
    if(input.command==='appointment')await createTechnicianAppointment(id,input.startsAt);
    else if(input.command==='start')await startTechnicianJob(id);
    else await completeTechnicianJob(id,undefined,body&&Object.keys(body).length?body:undefined);
    const job=await readOwnJob(id);
    if(input.command==='start'&&job.status!=='in_progress')throw new MobileError(409,'job_changed');
    if(input.command==='complete'&&!job.completionReport&&job.status!=='completed')throw new MobileError(409,'job_changed');
    return {job};
}
