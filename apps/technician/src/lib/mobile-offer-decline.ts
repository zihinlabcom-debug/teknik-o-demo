import 'server-only';
import {adminSupabase} from './account-supabase';
import {mobileAccount,MobileError} from '../../../../src/lib/mobile-principal';
export async function declineOwnMobileOffer(id:string,body:unknown,signal:AbortSignal){
 const actor=mobileAccount();if(actor?.role!=='technician')throw new MobileError(403,'account_unavailable');if(!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(id)||!body||typeof body!=='object'||Array.isArray(body)||Object.keys(body).length!==0)throw new MobileError(400,'invalid_offer_decline');
 if(process.env.T137_MOBILE_OFFER_DECLINE_ENABLED!=='true')throw new MobileError(503,'offer_decline_not_installed');if(signal.aborted)throw new MobileError(503,'request_cancelled');
 const db=adminSupabase(),result=await db.rpc('mobile_decline_service_offer',{p_actor_id:actor.id,p_dispatch_id:id});
 if(result.error?.message==='Mobile actor denied')throw new MobileError(403,'account_unavailable');
 if(result.error?.message==='Offer expired')throw new MobileError(410,'offer_expired');
 if(result.error&&['Offer closed','Own offered candidate required'].includes(result.error.message))throw new MobileError(409,'offer_changed');
 if(result.error?.message==='Canonical decline exclusion not recorded')throw new MobileError(503,'offer_decline_unconfirmed');
 if(result.error?.code)throw new MobileError(result.error.code==='P0001'?409:503,result.error.code==='P0001'?'offer_changed':'offer_decline_unavailable');
 const saved=await db.from('service_dispatch_candidates').select('id,status').eq('dispatch_id',id).eq('technician_id',actor.id).maybeSingle();
 if(saved.error||!saved.data||saved.data.status!=='declined')throw new MobileError(result.error&&['Offer closed','Own offered candidate required'].includes(result.error.message)?409:503,result.error&&['Offer closed','Own offered candidate required'].includes(result.error.message)?'offer_changed':'offer_decline_unconfirmed');
 if(!result.error&&result.data!==saved.data.id)throw new MobileError(503,'offer_decline_unconfirmed');
 const dispatch=await db.from('service_dispatches').select('service_request_id').eq('id',id).maybeSingle();if(dispatch.error||!dispatch.data)throw new MobileError(503,'offer_decline_unconfirmed');
 const exclusion=await db.from('service_request_technician_exclusions').select('service_request_id').eq('service_request_id',dispatch.data.service_request_id).eq('technician_id',actor.id).maybeSingle();if(exclusion.error||!exclusion.data)throw new MobileError(503,'offer_decline_unconfirmed');
 return {ownerId:actor.id,offerId:id,status:'declined',redispatchConfirmed:false};
}
