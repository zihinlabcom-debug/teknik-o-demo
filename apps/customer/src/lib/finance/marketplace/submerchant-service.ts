// T154 A3 — iyzico sub-merchant service: create, verify, reconcile and review, for technicians and (separately)
// for the platform placeholder sub-merchant.
//
// Safety rules
// - Duplicate protection: one row per (environment, technician) in the database (A1 unique index + idempotent
//   reserve RPC) and a revision-checked submitted state set BEFORE the provider is called. Whoever loses the
//   revision race never calls the provider.
// - A create request is sent only from draft (nothing was ever sent for this row). Any other doubt goes through a
//   provider detail read (reconciliation), never through a blind re-create.
// - iyzico sub-merchant answers are unsigned (T153). A row becomes active only after a detail read whose external
//   id, type, key and IBAN last4 match what was submitted; trust rests on the pinned Sandbox TLS transport (A2).
// - Raw personal data lives only in the validated application for one provider request; it is never stored,
//   returned or logged. Clients get SubmerchantClientView only (no key, no external id).
import type {MarketplaceProviderResult} from '../provider-contract';
import type {IyzicoSubmerchantCreateInput,IyzicoSubmerchantRetrieveInput} from '../iyzico/iyzico-types';
import {
  SubmerchantError,assertPayoutEligible,last4Digits,parseSubmerchantApplication,platformExternalId,
  technicianExternalId,toSubmerchantClientView,
  type SubmerchantApplication,type SubmerchantClientView,type SubmerchantEligibility,type SubmerchantEnvironment,
  type SubmerchantRecord,
} from './submerchant-contract';
import type {SubmerchantRepository} from './submerchant-repository';

export interface SubmerchantProviderPort{
  submerchantCreate(input:IyzicoSubmerchantCreateInput):Promise<MarketplaceProviderResult>;
  submerchantRetrieve(input:IyzicoSubmerchantRetrieveInput):Promise<MarketplaceProviderResult>;
}

export type SubmerchantServiceOptions=Readonly<{
  environment:SubmerchantEnvironment;
  /** IYZICO_MARKETPLACE_ENABLED (A2). Off: no reservation, no provider call. Reads stay available. */
  marketplaceEnabled:boolean;
  /** Random id source (crypto.randomUUID in production). */
  newId:()=>string;
}>;

export type SubmerchantOutcome='active'|'already_active'|'pending'|'needs_update';
export type SubmerchantActionResult=Readonly<{
  outcome:SubmerchantOutcome;
  /** Stable machine code when the outcome is not active (never contains personal data). */
  code?:string;
  view:SubmerchantClientView;
}>;
export type SubmerchantReviewDecision='rejected'|'needs_update'|'disabled';

const providerCode=(code:string|undefined)=>code&&/^[A-Za-z0-9_.:-]{1,100}$/.test(code)?code:'provider_unknown';

export class SubmerchantService{
  constructor(
    private readonly repository:SubmerchantRepository,
    private readonly provider:SubmerchantProviderPort,
    private readonly options:SubmerchantServiceOptions,
  ){
    if(options.environment!=='sandbox')
      throw new SubmerchantError('submerchant_live_not_approved',503,'Canlı alt üye kaydı onaylanmadı.');
  }

  // ---- technician -------------------------------------------------------------------------------------------
  async technicianView(userId:string):Promise<SubmerchantClientView>{
    technicianExternalId(userId);
    return toSubmerchantClientView(await this.repository.get(this.options.environment,'technician',userId));
  }

  /** Registers the calling technician (userId must come from the server-side session, never from the body). */
  async registerTechnician(userId:string,input:unknown):Promise<SubmerchantActionResult>{
    technicianExternalId(userId);
    const application=parseSubmerchantApplication(input);
    this.assertEnabled();
    const record=await this.repository.reserve(this.options.environment,'technician',userId,application.subMerchantType);
    return this.registerReserved(record,application);
  }

  /** Re-checks a submitted (unknown/unverified) registration with a provider detail read. Never re-creates. */
  async reconcileTechnician(userId:string):Promise<SubmerchantActionResult>{
    technicianExternalId(userId);
    this.assertEnabled();
    const record=await this.repository.get(this.options.environment,'technician',userId);
    if(!record)throw new SubmerchantError('submerchant_not_registered',404,'Alt üye kaydı yok.');
    if(record.status!=='submitted'&&record.status!=='active')
      return this.result(record.status==='needs_update'?'needs_update':'pending',record,`status_${record.status}`);
    return this.verify(record);
  }

  /** Periodic re-verification of an active technician; a mismatch moves the row to needs_update. */
  async reverifyTechnician(userId:string):Promise<SubmerchantActionResult>{
    return this.reconcileTechnician(userId);
  }

  /** Admin/operator review outcome. expectedRevision protects against acting on a stale screen. */
  async reviewTechnician(userId:string,decision:SubmerchantReviewDecision,expectedRevision:number):Promise<SubmerchantClientView>{
    technicianExternalId(userId);
    if(!['rejected','needs_update','disabled'].includes(decision))
      throw new SubmerchantError('invalid_review_decision',400,'Geçersiz inceleme kararı.');
    const record=await this.repository.get(this.options.environment,'technician',userId);
    if(!record)throw new SubmerchantError('submerchant_not_registered',404,'Alt üye kaydı yok.');
    if(record.revision!==expectedRevision)
      throw new SubmerchantError('submerchant_revision_conflict',409,'Alt üye kaydı başka bir işlemle değişti.');
    return toSubmerchantClientView(await this.repository.setStatus(record.id,record.revision,decision));
  }

  technicianEligibility(userId:string):Promise<SubmerchantEligibility>{
    technicianExternalId(userId);
    return this.repository.eligibility(this.options.environment,userId);
  }

  /** Contract for A5 / distribution: returns the sub-merchant id or throws. */
  async assertTechnicianPayoutEligible(userId:string,verifiedAfter?:Date):Promise<string>{
    return assertPayoutEligible(await this.technicianEligibility(userId),verifiedAfter);
  }

  // ---- platform (separate, operator-only) --------------------------------------------------------------------
  /**
   * Registers the platform placeholder sub-merchant (PRE_AUTH target before a technician is known). Operator-only:
   * the caller must repeat the deterministic external id as an explicit confirmation. Never reachable from a
   * technician route. The platform key is never returned.
   */
  async registerPlatform(input:unknown,confirmExternalId:string):Promise<SubmerchantActionResult>{
    if(confirmExternalId!==platformExternalId(this.options.environment))
      throw new SubmerchantError('platform_confirmation_required',400,'Platform alt üye kaydı açık onay gerektirir.');
    const application=parseSubmerchantApplication(input);
    this.assertEnabled();
    const record=await this.repository.reserve(this.options.environment,'platform',null,application.subMerchantType);
    return this.registerReserved(record,application);
  }
  async reconcilePlatform():Promise<SubmerchantActionResult>{
    this.assertEnabled();
    const record=await this.repository.get(this.options.environment,'platform',null);
    if(!record)throw new SubmerchantError('submerchant_not_registered',404,'Alt üye kaydı yok.');
    if(record.status!=='submitted'&&record.status!=='active')return this.result('pending',record,`status_${record.status}`);
    return this.verify(record);
  }
  /** Marketplace mode must stay off (fail closed) while this is false. */
  platformReady():Promise<boolean>{return this.repository.platformReady(this.options.environment);}

  // ---- internals ---------------------------------------------------------------------------------------------
  private assertEnabled(){
    if(this.options.marketplaceEnabled!==true)
      throw new SubmerchantError('marketplace_disabled',503,'Pazaryeri ödeme modeli kapalı.');
  }

  private context(kind:'create'|'detail',record:SubmerchantRecord){
    const id=this.options.newId().replace(/[^A-Za-z0-9-]/g,'').slice(0,64);
    if(id.length<8)throw new SubmerchantError('submerchant_id_unavailable',503,'İşlem kimliği üretilemedi.');
    return {operationId:`sm-${kind}-${id}`,conversationId:`sm-${kind}-${id}`,
      businessOperationKey:`submerchant-${kind}:${record.externalId}:r${record.revision}`};
  }

  private result(outcome:SubmerchantOutcome,record:SubmerchantRecord|null,code?:string):SubmerchantActionResult{
    return Object.freeze({outcome,...(code?{code}:{}),view:toSubmerchantClientView(record,outcome==='pending')});
  }

  private async rereadAfterConflict(record:SubmerchantRecord,error:unknown):Promise<SubmerchantActionResult>{
    if(!(error instanceof SubmerchantError)||error.code!=='submerchant_revision_conflict')throw error;
    const current=await this.repository.get(record.environment,record.role,record.userId);
    return this.result(current?.status==='active'?'already_active':'pending',current,'concurrent_registration');
  }

  private async registerReserved(record:SubmerchantRecord,application:SubmerchantApplication):Promise<SubmerchantActionResult>{
    switch(record.status){
      case 'active':return this.result('already_active',record);
      case 'submitted':return this.verify(record);
      case 'rejected':case 'disabled':
        throw new SubmerchantError('submerchant_review_required',409,'Alt üye kaydı inceleme bekliyor.');
      case 'needs_update':
        // Updating an existing iyzico sub-merchant needs PUT /onboarding/submerchant, which A2 does not provide.
        if(record.submerchantKey)
          throw new SubmerchantError('submerchant_update_not_supported',409,'Alt üye bilgisi güncellemesi henüz desteklenmiyor.');
        return this.submitAfterReconcile(record,application);
      case 'draft':return this.submitNew(record,application);
    }
  }

  private async markSubmitted(record:SubmerchantRecord,application:SubmerchantApplication){
    return this.repository.markSubmitted(record.id,record.revision,last4Digits(application.iban),
      last4Digits(application.identityNumber));
  }

  /** draft → submitted → provider create. Nothing was ever sent for a draft row. */
  private async submitNew(record:SubmerchantRecord,application:SubmerchantApplication):Promise<SubmerchantActionResult>{
    let submitted:SubmerchantRecord;
    try{submitted=await this.markSubmitted(record,application);}
    catch(error){return this.rereadAfterConflict(record,error);}
    const context=this.context('create',submitted);
    const created=await this.provider.submerchantCreate({...context,subMerchantExternalId:submitted.externalId,...application});
    if(created.outcome==='declined'&&!/^\d+$/.test(created.errorCode??'')){
      // Local refusal (flag, validation, configuration): the request never left the server. Release the row.
      await this.repository.release(submitted.id,submitted.revision);
      const disabled=created.errorCode==='marketplace_disabled';
      throw new SubmerchantError(disabled?'marketplace_disabled':'submerchant_provider_refused',disabled?503:400,
        'Alt üye kaydı sağlayıcıya gönderilemedi.');
    }
    if(created.outcome!=='accepted_unverified'||!created.submerchant?.subMerchantKey)
      return this.result('pending',submitted,providerCode(created.errorCode));
    let keyed:SubmerchantRecord;
    try{keyed=await this.repository.recordKey(submitted.id,submitted.revision,created.submerchant.subMerchantKey);}
    catch(error){return this.rereadAfterConflict(submitted,error);}
    return this.verify(keyed);
  }

  /** needs_update without a key: a create may or may not have reached iyzico. Look before (never) re-creating. */
  private async submitAfterReconcile(record:SubmerchantRecord,application:SubmerchantApplication):Promise<SubmerchantActionResult>{
    let submitted:SubmerchantRecord;
    try{submitted=await this.markSubmitted(record,application);}
    catch(error){return this.rereadAfterConflict(record,error);}
    return this.verify(submitted);
  }

  /** Provider detail read → activate only on a full match. Unknown answers change nothing. */
  private async verify(record:SubmerchantRecord):Promise<SubmerchantActionResult>{
    const context=this.context('detail',record);
    const detail=await this.provider.submerchantRetrieve({...context,subMerchantExternalId:record.externalId});
    if(detail.outcome!=='accepted_unverified'||!detail.submerchant?.subMerchantKey)
      return this.result(record.status==='active'?'active':'pending',record,providerCode(detail.errorCode));
    const sm=detail.submerchant;
    const subMerchantKey=detail.submerchant.subMerchantKey;
    const mismatch=sm.subMerchantExternalId!==record.externalId?'provider_reference_mismatch':
      !sm.subMerchantType?'provider_type_missing':
      sm.subMerchantType!==record.submerchantType?'provider_type_mismatch':
      record.submerchantKey&&subMerchantKey!==record.submerchantKey?'provider_key_mismatch':
      record.ibanLast4&&sm.ibanLast4&&sm.ibanLast4!==record.ibanLast4?'provider_iban_mismatch':
      record.role==='technician'&&record.ibanLast4&&!sm.ibanLast4?'provider_iban_missing':undefined;
    if(mismatch){
      if(record.status==='active'){
        const flagged=await this.repository.setStatus(record.id,record.revision,'needs_update');
        return this.result('needs_update',flagged,mismatch);
      }
      return this.result('pending',record,mismatch);
    }
    try{
      let current=record;
      if(!current.submerchantKey)current=await this.repository.recordKey(current.id,current.revision,subMerchantKey);
      const active=await this.repository.activate(current.id,current.revision,subMerchantKey,context.operationId);
      return this.result(record.status==='active'?'already_active':'active',active);
    }catch(error){return this.rereadAfterConflict(record,error);}
  }
}

