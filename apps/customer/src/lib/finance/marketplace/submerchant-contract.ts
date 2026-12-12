// T154 A3 — iyzico sub-merchant contract: application validation, client-safe views and the payout-eligibility
// contract. Pure module (no I/O). Raw personal data (TCKN, IBAN, VKN, contact data) exists only inside a validated
// application object for the duration of one provider request; it is never returned, stored or logged — only
// *_last4 values leave this module.

export type SubmerchantEnvironment='sandbox'|'live';
export type SubmerchantRole='platform'|'technician';
export type SubmerchantStatus='draft'|'submitted'|'active'|'rejected'|'needs_update'|'disabled';
/** iyzico sub-merchant types (provider contract). Only PERSONAL was exercised in the T153 Sandbox runs. */
export type SubmerchantType='PERSONAL'|'PRIVATE_COMPANY'|'LIMITED_OR_JOINT_STOCK_COMPANY';
export const SUBMERCHANT_TYPES:readonly SubmerchantType[]=Object.freeze(['PERSONAL','PRIVATE_COMPANY','LIMITED_OR_JOINT_STOCK_COMPANY']);

/** Server-side row view returned by the A3 RPCs (service_role only). Never sent to a client as is. */
export type SubmerchantRecord=Readonly<{
  id:string;
  environment:SubmerchantEnvironment;
  role:SubmerchantRole;
  userId:string|null;
  externalId:string;
  submerchantType:SubmerchantType;
  submerchantKey:string|null;
  status:SubmerchantStatus;
  ibanLast4:string|null;
  identityLast4:string|null;
  lastVerifiedAt:string|null;
  revision:number;
}>;

/** Validated, in-memory only. Field names follow the iyzico /onboarding/submerchant contract. */
export type SubmerchantApplication=Readonly<{
  subMerchantType:SubmerchantType;
  name:string;
  email:string;
  gsmNumber:string;
  address:string;
  iban:string;
  contactName?:string;
  contactSurname?:string;
  identityNumber?:string;
  taxOffice?:string;
  taxNumber?:string;
  legalCompanyTitle?:string;
}>;

export class SubmerchantError extends Error{
  constructor(readonly code:string,readonly status:number,message:string){super(message);this.name='SubmerchantError';}
}

const invalid=(code:string,message:string)=>new SubmerchantError(code,400,message);

function field(body:Record<string,unknown>,key:string,max:number,required:boolean):string|undefined{
  const raw=body[key];
  if(raw===undefined||raw===null||raw===''){
    if(required)throw invalid(`missing_${key}`,'Zorunlu alan eksik.');
    return undefined;
  }
  if(typeof raw!=='string')throw invalid(`invalid_${key}`,'Alan biçimi geçersiz.');
  const value=raw.normalize('NFC').trim().replace(/\s+/g,' ');
  if(value.length===0){if(required)throw invalid(`missing_${key}`,'Zorunlu alan eksik.');return undefined;}
  if(value.length>max||/[\u0000-\u001f\u007f<>]/.test(value))throw invalid(`invalid_${key}`,'Alan biçimi geçersiz.');
  return value;
}

/** TR IBAN: 'TR' + 24 digits, ISO 13616 mod-97 check. Spaces are ignored. */
export function normalizeTurkishIban(value:string):string{
  const iban=value.replace(/\s+/g,'').toUpperCase();
  if(!/^TR\d{24}$/.test(iban))throw invalid('invalid_iban','IBAN geçersiz.');
  const rearranged=iban.slice(4)+iban.slice(0,4);
  const numeric=rearranged.replace(/[A-Z]/g,ch=>String(ch.charCodeAt(0)-55));
  let remainder=0;
  for(const digit of numeric)remainder=(remainder*10+Number(digit))%97;
  if(remainder!==1)throw invalid('invalid_iban','IBAN geçersiz.');
  return iban;
}

/** T.C. kimlik numarası: 11 digits, first non-zero, official checksum digits 10 and 11. */
export function isValidTckn(value:string):boolean{
  if(!/^[1-9]\d{10}$/.test(value))return false;
  const d=[...value].map(Number);
  const odd=d[0]+d[2]+d[4]+d[6]+d[8];const even=d[1]+d[3]+d[5]+d[7];
  if(((odd*7-even)%10+10)%10!==d[9])return false;
  return d.slice(0,10).reduce((a,b)=>a+b,0)%10===d[10];
}

/** Vergi kimlik numarası: 10 digits (format only; the tax office is the authority). */
export function isValidVkn(value:string):boolean{return /^\d{10}$/.test(value);}

/**
 * Validates a sub-merchant application. Required fields per type follow the iyzico provider contract as recorded
 * in T153 (PERSONAL: contact name/surname + TCKN; companies: + tax office and legal title; Ltd/AŞ: + tax number).
 * IBAN is required here: iyzico allows creating without it but requires it before payout approval, and A3 only
 * registers sub-merchants in order to pay them. Error codes never echo the submitted values.
 */
export function parseSubmerchantApplication(input:unknown):SubmerchantApplication{
  if(!input||typeof input!=='object'||Array.isArray(input))throw invalid('invalid_body','Geçersiz istek.');
  const body=input as Record<string,unknown>;
  const allowed=new Set(['subMerchantType','name','email','gsmNumber','address','iban','contactName','contactSurname',
    'identityNumber','taxOffice','taxNumber','legalCompanyTitle']);
  for(const key of Object.keys(body))if(!allowed.has(key))throw invalid('unexpected_field','Beklenmeyen alan.');
  const type=body.subMerchantType;
  if(typeof type!=='string'||!(SUBMERCHANT_TYPES as readonly string[]).includes(type))
    throw invalid('invalid_subMerchantType','Alt üye tipi geçersiz.');
  const subMerchantType=type as SubmerchantType;
  const personal=subMerchantType==='PERSONAL';
  const limited=subMerchantType==='LIMITED_OR_JOINT_STOCK_COMPANY';
  const name=field(body,'name',200,true)!;
  const email=field(body,'email',254,true)!;
  if(!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email))throw invalid('invalid_email','E-posta geçersiz.');
  const gsmRaw=field(body,'gsmNumber',20,true)!.replace(/[\s()-]/g,'');
  if(!/^\+90[5]\d{9}$/.test(gsmRaw))throw invalid('invalid_gsmNumber','Cep telefonu geçersiz.');
  const address=field(body,'address',500,true)!;
  const iban=normalizeTurkishIban(field(body,'iban',40,true)!);
  const contactName=field(body,'contactName',100,personal);
  const contactSurname=field(body,'contactSurname',100,personal);
  const identityNumber=field(body,'identityNumber',11,personal);
  if(identityNumber!==undefined&&!isValidTckn(identityNumber))throw invalid('invalid_identityNumber','Kimlik numarası geçersiz.');
  const taxOffice=field(body,'taxOffice',100,!personal);
  const legalCompanyTitle=field(body,'legalCompanyTitle',200,!personal);
  const taxNumber=field(body,'taxNumber',10,limited);
  if(taxNumber!==undefined&&!isValidVkn(taxNumber))throw invalid('invalid_taxNumber','Vergi numarası geçersiz.');
  return Object.freeze({subMerchantType,name,email,gsmNumber:gsmRaw,address,iban,
    ...(contactName?{contactName}:{}),...(contactSurname?{contactSurname}:{}),
    ...(identityNumber?{identityNumber}:{}),...(taxOffice?{taxOffice}:{}),
    ...(taxNumber?{taxNumber}:{}),...(legalCompanyTitle?{legalCompanyTitle}:{})});
}

export function last4Digits(value:string|undefined):string|null{
  const digits=(value??'').replace(/\D/g,'');
  return digits.length>=4?digits.slice(-4):null;
}

/** Client-safe status view: no key, no external id, no internal ids, no raw personal data. */
export type SubmerchantClientView=Readonly<{
  registered:boolean;
  status:SubmerchantStatus|'not_registered';
  submerchantType:SubmerchantType|null;
  ibanLast4:string|null;
  identityLast4:string|null;
  verified:boolean;
  lastVerifiedAt:string|null;
  /** Server-side reconciliation is pending; the technician should not resubmit. */
  pending:boolean;
}>;

export function toSubmerchantClientView(record:SubmerchantRecord|null,pending=false):SubmerchantClientView{
  if(!record)return Object.freeze({registered:false,status:'not_registered' as const,submerchantType:null,
    ibanLast4:null,identityLast4:null,verified:false,lastVerifiedAt:null,pending:false});
  return Object.freeze({registered:true,status:record.status,submerchantType:record.submerchantType,
    ibanLast4:record.ibanLast4,identityLast4:record.identityLast4,
    verified:record.status==='active'&&!!record.lastVerifiedAt,lastVerifiedAt:record.lastVerifiedAt,
    pending:pending||record.status==='submitted'});
}

/** Payout-eligibility contract (the A3 DB function t154_submerchant_eligibility is the source of truth). */
export type SubmerchantEligibility=Readonly<{
  eligible:boolean;
  reason:string|null;
  submerchantId:string|null;
  lastVerifiedAt:string|null;
}>;

/**
 * Throws unless the technician can receive a payout assignment. A5 must call this before creating an assignment;
 * the database enforces the same rule (finance_payout_assignments_target_eligible). Freshness of the last provider
 * verification is a product decision not taken yet: pass verifiedAfter once it is decided.
 */
export function assertPayoutEligible(eligibility:SubmerchantEligibility,verifiedAfter?:Date):string{
  if(!eligibility.eligible||!eligibility.submerchantId)
    throw new SubmerchantError(`payout_target_${eligibility.reason??'ineligible'}`,409,'Usta ödeme almaya uygun değil.');
  if(verifiedAfter){
    const at=eligibility.lastVerifiedAt?Date.parse(eligibility.lastVerifiedAt):Number.NaN;
    if(!Number.isFinite(at)||at<verifiedAfter.getTime())
      throw new SubmerchantError('payout_target_verification_stale',409,'Usta ödeme hesabı yeniden doğrulanmalı.');
  }
  return eligibility.submerchantId;
}

const uuidPattern=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export function technicianExternalId(userId:string):string{
  if(!uuidPattern.test(userId))throw new SubmerchantError('invalid_user',400,'Geçersiz kullanıcı.');
  return `hp-tech-${userId.toLowerCase()}`;
}
export function platformExternalId(environment:SubmerchantEnvironment):string{return `hp-platform-${environment}`;}

export function parseSubmerchantRecord(value:unknown):SubmerchantRecord{
  if(!value||typeof value!=='object'||Array.isArray(value))
    throw new SubmerchantError('submerchant_record_invalid',503,'Alt üye kaydı okunamadı.');
  const r=value as Record<string,unknown>;
  const str=(v:unknown)=>typeof v==='string'&&v.length>0?v:null;
  const statuses=['draft','submitted','active','rejected','needs_update','disabled'];
  if(!str(r.id)||(r.environment!=='sandbox'&&r.environment!=='live')||(r.role!=='platform'&&r.role!=='technician')||
      !str(r.externalId)||!(SUBMERCHANT_TYPES as readonly unknown[]).includes(r.submerchantType)||
      !statuses.includes(r.status as string)||!Number.isSafeInteger(r.revision)||(r.revision as number)<1)
    throw new SubmerchantError('submerchant_record_invalid',503,'Alt üye kaydı okunamadı.');
  return Object.freeze({id:r.id as string,environment:r.environment,role:r.role,userId:str(r.userId),
    externalId:r.externalId as string,submerchantType:r.submerchantType as SubmerchantType,
    submerchantKey:str(r.submerchantKey),status:r.status as SubmerchantStatus,ibanLast4:str(r.ibanLast4),
    identityLast4:str(r.identityLast4),lastVerifiedAt:str(r.lastVerifiedAt),revision:r.revision as number});
}
