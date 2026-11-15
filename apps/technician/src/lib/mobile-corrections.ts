import 'server-only';
import {adminSupabase} from './account-supabase';
import {respondWarrantyCorrection} from './stage10-server';
import {OperationError} from './operation-error';
import {mobileAccount,MobileError} from '../../../../src/lib/mobile-principal';
import {verifyMobilePassword} from '../../../../src/lib/mobile-password';
function actor(){const account=mobileAccount();if(account?.role!=='technician')throw new MobileError(403,'account_unavailable');return account}
export async function correctionOperation<T>(operation:()=>Promise<T>){try{return await operation()}catch(error){if(error instanceof OperationError)throw new MobileError(error.status>=500?503:error.status,error.code);throw error}}
function historyCursor(raw:string|null){
 if(raw===null)return null;if(raw.length>250||!/^[-_A-Za-z0-9]+$/.test(raw))throw new MobileError(400,'invalid_history_cursor');
 try{const v:unknown=JSON.parse(Buffer.from(raw,'base64url').toString('utf8'));if(!v||typeof v!=='object'||!('id'in v)||typeof v.id!=='string'||!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(v.id)||!('offeredAt'in v)||typeof v.offeredAt!=='string'||!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,6})?(?:Z|\+00:00)$/.test(v.offeredAt)||!Number.isFinite(Date.parse(v.offeredAt))||new Date(v.offeredAt).toISOString().slice(0,19)!==v.offeredAt.slice(0,19))throw Error();return {id:v.id,offeredAt:v.offeredAt}}catch{throw new MobileError(400,'invalid_history_cursor')}
}
export async function readOwnCorrections(rawCursor?:string|null){
 const account=actor(),paged=rawCursor!==undefined,after=paged?historyCursor(rawCursor):null,size=paged?25:50;
 let query=adminSupabase().from('warranty_correction_assignments').select('id,warranty_claim_id,assignment_kind,status,cost_responsibility,offered_at').eq('technician_id',account.id).order('offered_at',{ascending:false}).order('id',{ascending:false});if(after)query=query.or(`offered_at.lt.${after.offeredAt},and(offered_at.eq.${after.offeredAt},id.lt.${after.id})`);
 const {data,error}=await query.limit(size+1);if(error)throw new MobileError(503,'corrections_unavailable');const rows=(data??[]).slice(0,size),last=rows.at(-1),more=(data?.length??0)>size;
 return {ownerId:account.id,truncated:more,writeEnabled:process.env.T137_MOBILE_LIFECYCLE_ENABLED==='true',...(paged?{nextCursor:more&&last?Buffer.from(JSON.stringify({id:last.id,offeredAt:last.offered_at})).toString('base64url'):null}:{}),items:rows.map(row=>({id:row.id,claimId:row.warranty_claim_id,kind:row.assignment_kind,status:row.status,costResponsibility:row.cost_responsibility,offeredAt:row.offered_at}))};
}
export async function writeOwnCorrection(input:unknown,signal:AbortSignal){
 const account=actor();if(!input||typeof input!=='object'||Array.isArray(input))throw new MobileError(400,'invalid_correction');const body=input as Record<string,unknown>;
 if(Object.keys(body).some(key=>!['id','action','currentPassword'].includes(key))||typeof body.id!=='string'||!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(body.id)||(body.action!=='accept'&&body.action!=='decline'&&body.action!=='complete'))throw new MobileError(400,'invalid_correction');
 const {data:before,error}=await adminSupabase().from('warranty_correction_assignments').select('id,status').eq('id',body.id).eq('technician_id',account.id).maybeSingle();if(error)throw new MobileError(503,'corrections_unavailable');if(!before)throw new MobileError(404,'correction_unavailable');
 if(before.status!==(body.action==='complete'?'accepted':'offered'))throw new MobileError(409,'correction_changed');
 if(!await verifyMobilePassword(account.id,body.currentPassword))throw new MobileError(403,'invalid_password');if(signal.aborted)throw new MobileError(503,'request_cancelled');
 await respondWarrantyCorrection(body.id,body.action);
 const {data:saved,error:readError}=await adminSupabase().from('warranty_correction_assignments').select('id,status').eq('id',body.id).eq('technician_id',account.id).maybeSingle();
 if(readError||!saved||saved.id!==body.id||saved.status!==({accept:'accepted',decline:'declined',complete:'completed'} as const)[body.action])throw new MobileError(503,'correction_unconfirmed');return {...await readOwnCorrections(),confirmed:{id:saved.id,status:saved.status}};
}
