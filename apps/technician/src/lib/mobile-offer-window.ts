import 'server-only';
import {adminSupabase} from './account-supabase';
import {technicianOffers} from './operation-server';
import {mobileAccount,MobileError} from '../../../../src/lib/mobile-principal';
export async function ownOfferWindows(ids:string[]){
 const actor=mobileAccount();if(actor?.role!=='technician')throw new MobileError(403,'account_unavailable');
 if(ids.length>50||ids.some(id=>!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(id)))throw new MobileError(400,'invalid_offer');
 if(!ids.length)return [];
 const db=adminSupabase(),candidates=await db.from('service_dispatch_candidates').select('dispatch_id').eq('technician_id',actor.id).eq('status','offered').in('dispatch_id',ids);
 if(candidates.error)throw new MobileError(503,'offer_unavailable');const own=(candidates.data??[]).map(row=>row.dispatch_id);if(!own.length)return [];
 const {data,error}=await db.from('service_dispatches').select('id,status,expires_at').in('id',own).in('status',['pending','broadcasting']);
 if(error)throw new MobileError(503,'offer_unavailable');const serverNow=new Date().toISOString();
 return (data??[]).map(row=>{if(row.expires_at!==null&&(typeof row.expires_at!=='string'||!Number.isFinite(Date.parse(row.expires_at))))throw new MobileError(503,'invalid_offer_window');const canAccept=row.expires_at===null||Date.parse(row.expires_at)>Date.parse(serverNow);return {id:row.id,status:row.status,expiresAt:row.expires_at as string|null,serverNow,canAccept,canDecline:canAccept&&process.env.T137_MOBILE_OFFER_DECLINE_ENABLED==='true'}});
}
export async function readOwnOpenMobileOffers(){
 const actor=mobileAccount();if(actor?.role!=='technician')throw new MobileError(403,'account_unavailable');
 // Canonical exclusion/accepted-quote eligibility remains mandatory. Then check
 // current own candidate and dispatch window without exposing request/address data.
 const offers=(await technicianOffers(50)).slice(0,50),windows=await ownOfferWindows(offers.map(row=>row.id));
 return windows.filter(row=>row.canAccept).map(row=>({id:row.id,status:row.status}));
}

// Read only the caller's own candidate state. This fallback never grants acceptance.
export async function readOwnOfferState(id:string){const actor=mobileAccount();if(actor?.role!=='technician')throw new MobileError(403,'account_unavailable');if(!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(id))throw new MobileError(400,'invalid_offer');const db=adminSupabase();
 const candidate=await db.from('service_dispatch_candidates').select('status').eq('dispatch_id',id).eq('technician_id',actor.id).maybeSingle();if(candidate.error)throw new MobileError(503,'offer_unavailable');if(!candidate.data)throw new MobileError(404,'offer_unavailable');if(!['offered','accepted','declined','withdrawn','expired'].includes(candidate.data.status))throw new MobileError(503,'offer_state_invalid');
 const dispatch=await db.from('service_dispatches').select('id,status,expires_at').eq('id',id).maybeSingle();if(dispatch.error)throw new MobileError(503,'offer_unavailable');const row=dispatch.data;if(!row)throw new MobileError(404,'offer_unavailable');if(row.id!==id||!['pending','broadcasting','accepted','expired','cancelled'].includes(row.status)||!(row.expires_at===null||typeof row.expires_at==='string'&&Number.isFinite(Date.parse(row.expires_at))))throw new MobileError(503,'offer_state_invalid');
 return {id,status:row.status,candidateStatus:candidate.data.status,expiresAt:row.expires_at as string|null,serverNow:new Date().toISOString(),canAccept:false,canDecline:false,category:null,totalAmount:null,currency:null};
}
