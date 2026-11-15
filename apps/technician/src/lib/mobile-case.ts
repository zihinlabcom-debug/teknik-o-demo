import 'server-only';
import {adminSupabase} from './account-supabase';
import {createTechnicianComplaint} from './stage10-server';
import {OperationError} from './operation-error';
import {mobileAccount,MobileError} from '../../../../src/lib/mobile-principal';
import {mobileCaseInput,runMobileCase,type CaseKind} from '../../../../src/lib/mobile-case-command';
export async function lookupOwnCase(kind:unknown,key:string){
 const actor=mobileAccount();if(actor?.role!=='technician')throw new MobileError(403,'account_unavailable');
 if((kind!=='complaint'&&kind!=='warranty')||kind==='warranty'||!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(key))throw new MobileError(400,'invalid_case');
 const table=kind==='complaint'?'service_complaints':'service_warranty_claims',owner=kind==='complaint'?'applicant_user_id':'customer_id';
 const {data,error}=await adminSupabase().from(table).select('id,service_request_id,description,status').eq(owner,actor.id).eq('idempotency_key',key).maybeSingle();
 if(error)throw new MobileError(503,'cases_unavailable');
 return data?{id:data.id,requestId:data.service_request_id,description:data.description,status:data.status}:null;
}
export async function submitOwnCase(kind:unknown,form:FormData){
 if(mobileAccount()?.role!=='technician')throw new MobileError(403,'account_unavailable');
 const input=mobileCaseInput(kind,form);if(input.kind!=='complaint')throw new MobileError(400,'invalid_case');
 if(input.files.length&&process.env.T137_MOBILE_STORAGE_ENABLED!=='true')throw new MobileError(503,'mobile_write_disabled');
 try{return await runMobileCase(input,key=>lookupOwnCase(input.kind,key),()=>createTechnicianComplaint(input))}
 catch(error){if(error instanceof OperationError)throw new MobileError(error.status>=500?503:error.status,error.code);throw error}
}
