// T154 G1 / A14 — technician payment-account eligibility (locked decision). The database is the authority
// (20261219100000): availability, dispatch, redistribution, offer acceptance and new assignments are refused there.
// This module only reads the same rule for the UI; refusals are mapped with payment-eligibility-rules.
import 'server-only';
import {adminSupabase} from '@/lib/account-supabase';
import {requireRole} from '@/lib/operation-guard';
import {parseTechnicianPaymentGate,type TechnicianPaymentGate} from './payment-eligibility-rules';

export {PAYMENT_ACCOUNT_REQUIRED_MESSAGE,isPaymentEligibilityRefusal} from './payment-eligibility-rules';
export type {TechnicianPaymentGate} from './payment-eligibility-rules';

/** The signed-in technician's own gate. Fails closed to "required and not eligible" when it cannot be read. */
export async function ownTechnicianPaymentGate():Promise<TechnicianPaymentGate>{
  const account=await requireRole('technician');
  const {data,error}=await adminSupabase().rpc('t154_g1_technician_payment_gate',{p_technician_id:account.id});
  if(error)return {required:true,eligible:false};
  return parseTechnicianPaymentGate(data);
}
