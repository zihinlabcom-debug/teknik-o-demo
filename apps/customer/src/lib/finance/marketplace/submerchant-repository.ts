// T154 A3 — finance_submerchants persistence through the A3 service_role RPCs only (no direct table writes).
// The RPC client is injected (server code passes the service_role Supabase client); this module performs no I/O
// of its own and never logs. Database error texts are mapped to stable codes and never surfaced verbatim.
import {
  SubmerchantError,parseSubmerchantRecord,
  type SubmerchantEligibility,type SubmerchantEnvironment,type SubmerchantRecord,type SubmerchantRole,
  type SubmerchantStatus,type SubmerchantType,
} from './submerchant-contract';

export type SubmerchantRpcClient=Readonly<{
  rpc(name:string,args:Record<string,unknown>):PromiseLike<Readonly<{data:unknown;error:Readonly<{message?:string}>|null}>>;
}>;

export interface SubmerchantRepository{
  reserve(environment:SubmerchantEnvironment,role:SubmerchantRole,userId:string|null,type:SubmerchantType):Promise<SubmerchantRecord>;
  get(environment:SubmerchantEnvironment,role:SubmerchantRole,userId:string|null):Promise<SubmerchantRecord|null>;
  markSubmitted(id:string,revision:number,ibanLast4:string|null,identityLast4:string|null):Promise<SubmerchantRecord>;
  release(id:string,revision:number):Promise<SubmerchantRecord>;
  recordKey(id:string,revision:number,key:string):Promise<SubmerchantRecord>;
  activate(id:string,revision:number,key:string,operationId:string):Promise<SubmerchantRecord>;
  setStatus(id:string,revision:number,status:Extract<SubmerchantStatus,'rejected'|'needs_update'|'disabled'>):Promise<SubmerchantRecord>;
  eligibility(environment:SubmerchantEnvironment,userId:string):Promise<SubmerchantEligibility>;
  platformReady(environment:SubmerchantEnvironment):Promise<boolean>;
}

/** Maps a database error to a stable code. Revision conflicts are expected under concurrency. */
export function mapSubmerchantDbError(message:string|undefined):SubmerchantError{
  const raw=message??'';
  if(/revision conflict/i.test(raw))return new SubmerchantError('submerchant_revision_conflict',409,'Alt üye kaydı başka bir işlemle değişti.');
  if(/type is immutable/i.test(raw))return new SubmerchantError('submerchant_type_immutable',409,'Alt üye tipi değiştirilemez.');
  if(/active technician/i.test(raw))return new SubmerchantError('technician_inactive',403,'Usta hesabı aktif değil.');
  if(/runtime/i.test(raw))return new SubmerchantError('submerchant_runtime_mismatch',503,'Ödeme altyapısı alt üye kaydına hazır değil.');
  if(/transition|cannot be released|immutable|recorded only|last4/i.test(raw))
    return new SubmerchantError('submerchant_transition_refused',409,'Alt üye durumu bu işleme uygun değil.');
  return new SubmerchantError('submerchant_store_unavailable',503,'Alt üye kaydı şu anda işlenemiyor.');
}

export class SupabaseSubmerchantRepository implements SubmerchantRepository{
  constructor(private readonly db:SubmerchantRpcClient){}

  private async call(name:string,args:Record<string,unknown>):Promise<unknown>{
    let result;
    try{result=await this.db.rpc(name,args);}
    catch{throw new SubmerchantError('submerchant_store_unavailable',503,'Alt üye kaydı şu anda işlenemiyor.');}
    if(result.error)throw mapSubmerchantDbError(result.error.message);
    return result.data;
  }
  private async record(name:string,args:Record<string,unknown>):Promise<SubmerchantRecord>{
    return parseSubmerchantRecord(await this.call(name,args));
  }

  reserve(environment:SubmerchantEnvironment,role:SubmerchantRole,userId:string|null,type:SubmerchantType){
    return this.record('t154_submerchant_reserve',{p_environment:environment,p_role:role,p_user_id:userId,p_type:type});
  }
  async get(environment:SubmerchantEnvironment,role:SubmerchantRole,userId:string|null){
    const data=await this.call('t154_submerchant_get',{p_environment:environment,p_role:role,p_user_id:userId});
    return data===null||data===undefined?null:parseSubmerchantRecord(data);
  }
  markSubmitted(id:string,revision:number,ibanLast4:string|null,identityLast4:string|null){
    return this.record('t154_submerchant_mark_submitted',{p_id:id,p_revision:revision,p_iban_last4:ibanLast4,p_identity_last4:identityLast4});
  }
  release(id:string,revision:number){return this.record('t154_submerchant_release',{p_id:id,p_revision:revision});}
  recordKey(id:string,revision:number,key:string){
    return this.record('t154_submerchant_record_key',{p_id:id,p_revision:revision,p_key:key});
  }
  activate(id:string,revision:number,key:string,operationId:string){
    return this.record('t154_submerchant_activate',{p_id:id,p_revision:revision,p_key:key,p_operation_id:operationId});
  }
  setStatus(id:string,revision:number,status:'rejected'|'needs_update'|'disabled'){
    return this.record('t154_submerchant_set_status',{p_id:id,p_revision:revision,p_status:status});
  }
  async eligibility(environment:SubmerchantEnvironment,userId:string):Promise<SubmerchantEligibility>{
    const data=await this.call('t154_submerchant_eligibility',{p_environment:environment,p_user_id:userId});
    if(!data||typeof data!=='object'||typeof (data as Record<string,unknown>).eligible!=='boolean')
      throw new SubmerchantError('submerchant_record_invalid',503,'Alt üye kaydı okunamadı.');
    const r=data as Record<string,unknown>;
    const str=(v:unknown)=>typeof v==='string'&&v.length>0?v:null;
    return Object.freeze({eligible:r.eligible as boolean,reason:str(r.reason),submerchantId:str(r.submerchantId),
      lastVerifiedAt:str(r.lastVerifiedAt)});
  }
  async platformReady(environment:SubmerchantEnvironment){
    return (await this.call('t154_platform_submerchant_ready',{p_environment:environment}))===true;
  }
}
