// T154 G1 / A14 — pure rules shared by the technician server code and tests (no server-only imports).
export const PAYMENT_ACCOUNT_REQUIRED_MESSAGE=
  'Ödeme hesabınız doğrulanmadan müsait duruma geçemez ve yeni iş alamazsınız. Ödeme hesabı bilgilerinizi tamamlayın; mevcut işleriniz ve hak edişleriniz korunur.';

/** Exact refusals raised by 20261219100000 (availability, offer accept, new assignment). */
export const PAYMENT_ELIGIBILITY_DB_REFUSALS=[
  'T154 payment account verification required before availability',
  'T154 technician payment account is not eligible for new work',
] as const;

export function isPaymentEligibilityRefusal(message:unknown):boolean{
  return typeof message==='string'&&PAYMENT_ELIGIBILITY_DB_REFUSALS.some(refusal=>message.includes(refusal));
}

export type TechnicianPaymentGate={required:boolean;eligible:boolean};

/** Fails closed: anything that is not an explicit {required:false} or {eligible:true} counts as blocked. */
export function parseTechnicianPaymentGate(data:unknown):TechnicianPaymentGate{
  if(!data||typeof data!=='object')return {required:true,eligible:false};
  const gate=data as {required?:unknown;eligible?:unknown};
  return {required:gate.required!==false,eligible:gate.eligible===true};
}
