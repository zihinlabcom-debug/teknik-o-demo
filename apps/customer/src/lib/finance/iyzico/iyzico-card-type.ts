// T154 G1 R2 / A13 — card type check before a PRE_AUTH. Locked decision (R2): only CREDIT_CARD may carry a PRE_AUTH;
// DEBIT_CARD and PREPAID_CARD are refused; an undetermined type is NEVER treated as credit (no PRE_AUTH is started).
// Source: iyzico docs, "Taksit ve BIN Sorgulama": POST /payment/bin/check, request {locale,conversationId,binNumber(8)},
// response cardType ∈ CREDIT_CARD | DEBIT_CARD | PREPAID_CARD. The endpoint moves no money and has no documented
// response signature, so its answer is trusted only over the pinned Sandbox transport and only when it echoes the
// same BIN. Anything else is "unknown": no PRE_AUTH starts and the customer is NOT told a debit/prepaid card was used.
// Only the first 8 digits ever leave this module; the card number, BIN and response are never stored or logged.
import type {IyzicoTransportLike} from './iyzico-client';
import {IYZICO_ENDPOINTS,type IyzicoTransportResponse} from './iyzico-transport';

export type PreAuthCardType='credit'|'debit'|'prepaid'|'unknown';

export const CREDIT_CARD_ONLY_PREAUTH_MESSAGE=
  'Bu hizmet için yalnızca kredi kartı kullanılabilir. Lütfen kredi kartınızla devam edin.';
/** Shown when the card type could not be verified; deliberately says nothing about the card being debit/prepaid. */
export const CARD_TYPE_UNVERIFIED_MESSAGE=
  'Kart türü şu anda doğrulanamadı. Ödeme başlatılmadı ve kartınızdan işlem yapılmadı. Lütfen kart bilgilerinizi yeniden girerek tekrar deneyin.';

export type PreAuthCardDecision='allow'|'credit_card_required'|'card_type_unverified';
/** Locked R2 rule: CREDIT_CARD → allow; DEBIT_CARD, PREPAID_CARD → refuse; unknown → refuse without a type claim. */
export function preAuthCardDecision(type:PreAuthCardType):PreAuthCardDecision{
  if(type==='credit')return 'allow';
  if(type==='debit'||type==='prepaid')return 'credit_card_required';
  return 'card_type_unverified';
}

/** The 8-digit BIN of a syntactically plausible card number, or undefined. */
export function cardBin(cardNumber:unknown):string|undefined{
  if(typeof cardNumber!=='string')return undefined;
  const digits=cardNumber.replace(/[\s-]/g,'');
  return /^\d{12,19}$/.test(digits)?digits.slice(0,8):undefined;
}

export function parseBinCheckCardType(response:IyzicoTransportResponse,bin:string):PreAuthCardType{
  if(response.trust!=='pinned_https_sandbox'||response.httpStatus!==200)return 'unknown';
  const body=response.body;
  if(body.status!=='success'||String(body.binNumber??'')!==bin)return 'unknown';
  switch(body.cardType){
    case 'CREDIT_CARD':return 'credit';
    case 'DEBIT_CARD':return 'debit';
    case 'PREPAID_CARD':return 'prepaid';
    default:return 'unknown';
  }
}

/** Read-only lookup; any transport or provider failure yields 'unknown' (never a false debit claim). */
export async function lookupPreAuthCardType(
  transport:IyzicoTransportLike,cardNumber:unknown,conversationId:string,
):Promise<PreAuthCardType>{
  const bin=cardBin(cardNumber);
  if(!bin)return 'unknown';
  try{
    const response=await transport.post(IYZICO_ENDPOINTS.binCheck,{locale:'tr',conversationId,binNumber:bin});
    return parseBinCheckCardType(response,bin);
  }catch{return 'unknown';}
}
