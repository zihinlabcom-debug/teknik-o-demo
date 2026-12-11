import {createHash} from 'node:crypto';
const SAFE_KEYS=new Set([
  'provider','operation','operationId','endpoint','httpStatus','durationMs','errorCode','errorGroup',
  'retryable','paymentId','paymentTransactionId','conversationId','currency','amount','outcome',
  'signatureVerified','requestFingerprint',
]);
const SENSITIVE_KEY=/api.?key|secret|authorization|x-iyzi-rnd|card|pan|cvv|cvc|identity|email|phone|address|token|iban|submerchantkey|gsm|tax|contact|legalcompany/i;

/** T154 A2: log-safe, non-reversible reference for a sub-merchant key (the key itself never reaches logs). */
export function maskSubMerchantKey(key:string):string{
  if(typeof key!=='string'||key.length===0)return '[SM:none]';
  return '[SM:'+createHash('sha256').update(key,'utf8').digest('hex').slice(0,10)+']';
}

function scrub(value:string,secrets:readonly string[]):string{
  let result=value;
  for(const secret of secrets)if(secret)result=result.split(secret).join('[REDACTED]');
  result=result.replace(/\b\d{12,19}\b/g,'[REDACTED]');
  return result.length>240?`${result.slice(0,240)}…`:result;
}

export function sanitizeIyzicoLog(
  value:Record<string,unknown>,secrets:readonly string[]=[]
):Record<string,unknown>{
  const safe:Record<string,unknown>={};
  for(const [key,raw] of Object.entries(value)){
    if(SENSITIVE_KEY.test(key)||!SAFE_KEYS.has(key))continue;
    if(typeof raw==='string')safe[key]=scrub(raw,secrets);
    else if(typeof raw==='number'||typeof raw==='boolean'||raw===null)safe[key]=raw;
  }
  return safe;
}
