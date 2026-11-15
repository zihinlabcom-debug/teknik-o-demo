import {MobileError,mobileAccount} from './mobile-principal';
import {mobileFileLimit} from './mobile-upload';
export type CaseKind='complaint'|'warranty';
export type SavedMobileCase={id:string;requestId:string;description:string;status:string};
export function mobileCaseInput(kind:unknown,form:FormData){
 if(kind!=='complaint'&&kind!=='warranty')throw new MobileError(400,'invalid_case');
 if(mobileAccount()?.role!=='customer'&&kind==='warranty')throw new MobileError(403,'account_unavailable');
 const requestId=form.get('requestId'),description=form.get('description'),idempotencyKey=form.get('idempotencyKey'),evidence=form.get('evidence');
 if(typeof requestId!=='string'||!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(requestId)||typeof description!=='string'||description.trim().length<20||description.trim().length>1000||typeof idempotencyKey!=='string'||!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(idempotencyKey))throw new MobileError(400,'invalid_case');
 if(evidence!==null&&(!(evidence instanceof File)||evidence.size<1||evidence.size>mobileFileLimit||evidence.name.length>200))throw new MobileError(400,'invalid_evidence');
 if(kind==='warranty'&&(!evidence||!['image/jpeg','image/png','image/webp','video/mp4','video/quicktime','video/webm'].includes(evidence.type)))throw new MobileError(400,'evidence_required');
 return {kind,requestId,description:description.trim(),idempotencyKey,files:evidence?[evidence]:[]};
}
export async function runMobileCase(input:ReturnType<typeof mobileCaseInput>,lookup:(key:string)=>Promise<SavedMobileCase|null>,create:()=>Promise<{id:unknown}>){
 if(!mobileAccount())throw new MobileError(403,'account_unavailable');
 const match=(row:SavedMobileCase,replayed:boolean)=>{if(row.requestId!==input.requestId||row.description!==input.description)throw new MobileError(409,'case_conflict');return {id:row.id,requestId:row.requestId,status:row.status,replayed}};
 const prior=await lookup(input.idempotencyKey);if(prior)return match(prior,true);
 let created:{id:unknown};try{created=await create()}catch(error){if(error&&typeof error==='object'&&(('status'in error&&typeof error.status==='number'&&error.status>=400&&error.status<=599)||('code'in error&&typeof error.code==='string'&&error.code.trim().length>0)))throw error;const saved=await lookup(input.idempotencyKey);if(saved)return match(saved,true);throw error}
 const saved=await lookup(input.idempotencyKey);if(!saved||saved.id!==created.id)throw new MobileError(503,'case_write_unconfirmed');return match(saved,false);
}
