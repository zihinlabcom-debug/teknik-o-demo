import 'server-only';
import {adminSupabase} from './account-supabase';
import {mobileAccount,MobileError} from '../../../../src/lib/mobile-principal';
function minor(raw:unknown){if(!(typeof raw==='number'||typeof raw==='string'&&/^[0-9]+$/.test(raw)))throw new MobileError(503,'financial_record_invalid');const value=Number(raw);if(!Number.isSafeInteger(value)||value<0)throw new MobileError(503,'financial_record_invalid');return value}
export async function readOwnFinancialReadiness(){
 const actor=mobileAccount();if(actor?.role!=='technician')throw new MobileError(403,'account_unavailable');const db=adminSupabase();
 const {data,error}=await db.from('t100_distribution_simulations').select('finalization_id,service_request_id,technician_minor,mode,bank_transfer,created_at').eq('technician_id',actor.id).eq('mode','simulation').eq('bank_transfer',false).order('created_at',{ascending:false}).limit(51);
 if(error)throw new MobileError(503,'financial_records_unavailable');const rows=(data??[]).slice(0,50);
 const finalizations=rows.length?await db.from('t100_finalizations').select('id,intent_id,state,service_request_id').in('id',rows.map(row=>row.finalization_id)):{data:[],error:null};if(finalizations.error)throw new MobileError(503,'financial_records_unavailable');
 const ids=(finalizations.data??[]).flatMap(row=>row.intent_id?[row.intent_id]:[]);
 const payments=ids.length?await db.from('finance_payment_intents').select('id,currency,environment').in('id',ids).eq('environment','sandbox'):{data:[],error:null};if(payments.error)throw new MobileError(503,'financial_records_unavailable');
 const simulations=rows.map(row=>{const finalization=finalizations.data?.find(item=>item.id===row.finalization_id&&item.service_request_id===row.service_request_id&&item.state==='verified'),payment=payments.data?.find(item=>item.id===finalization?.intent_id);if(row.mode!=='simulation'||row.bank_transfer!==false||!finalization||!payment||payment.currency!=='TRY'||payment.environment!=='sandbox')throw new MobileError(503,'financial_record_unverified');return {id:row.finalization_id,requestId:row.service_request_id,mode:'simulation' as const,bankTransfer:false as const,currency:'TRY' as const,simulatedShareMinor:minor(row.technician_minor),createdAt:row.created_at}});
 return {ownerId:actor.id,state:'blocked' as const,reason:'financial_contract_unapproved' as const,payableBalance:null,bankAccount:null,capabilities:{bankWrite:false as const,transfer:false as const,finalizePayout:false as const},simulations,truncated:(data??[]).length>50};
}
