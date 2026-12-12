// T154 A6 — operator-only, one-time registration of the platform placeholder sub-merchant (Sandbox, Hosted TEST).
//
// This module holds the decisions; scripts/t154-platform-submerchant.mjs only wires real dependencies. It reuses
// SubmerchantService.registerPlatform()/reconcilePlatform() and adds operator rules on top:
// - Fixed target: Hosted TEST project and iyzico Sandbox only. Any other Supabase URL is refused before any I/O.
// - register runs only when no platform row exists yet (or a released draft). An existing submitted/needs_update row
//   is never re-sent: the operator must run reconcile, which is a provider detail read only. An active row is
//   reported as already active without any provider call. Concurrent runs are settled by the A3 revision check.
// - An unknown provider answer leaves the row submitted; the next step is reconcile (read), never a new create.
// - Every command writes an audit entry (before and after any provider call). Audit entries and printed results
//   never contain the application, the sub-merchant key, credentials or raw provider text.
import type {MarketplaceProviderResult} from '../provider-contract';
import type {IyzicoSubmerchantCreateInput,IyzicoSubmerchantRetrieveInput} from '../iyzico/iyzico-types';
import {
  SubmerchantError,platformExternalId,toSubmerchantClientView,
  type SubmerchantClientView,type SubmerchantRecord,
} from './submerchant-contract';
import type {SubmerchantRepository} from './submerchant-repository';
import {SubmerchantService,type SubmerchantProviderPort} from './submerchant-service';

export const T154_TEST_PROJECT_REF='ysbaycbflopdmzwfhhnc';
export const T154_TEST_SUPABASE_URL=`https://${T154_TEST_PROJECT_REF}.supabase.co`;
export const PLATFORM_OPERATOR_COMMANDS=['preflight','status','register','reconcile'] as const;
export type PlatformOperatorCommand=typeof PLATFORM_OPERATOR_COMMANDS[number];

export type PlatformOperatorEnv=Readonly<{supabaseUrl:string;serviceRoleKey:string;marketplaceEnabled:boolean}>;

export type PlatformOperatorAuditEntry=Readonly<{
  at:string;
  command:PlatformOperatorCommand;
  phase:'started'|'finished'|'refused'|'failed';
  project:string;
  environment:'sandbox';
  outcome?:string;
  code?:string;
  status?:string;
  revision?:number;
  providerCalls:Readonly<{create:number;detail:number}>;
}>;

export type PlatformOperatorResult=Readonly<{
  command:PlatformOperatorCommand;
  outcome:string;
  code?:string;
  platformReady:boolean;
  providerCalls:Readonly<{create:number;detail:number}>;
  view:SubmerchantClientView;
}>;

export type PlatformOperatorDeps=Readonly<{
  repository:SubmerchantRepository;
  provider:SubmerchantProviderPort;
  marketplaceEnabled:boolean;
  newId:()=>string;
  now:()=>Date;
  audit:(entry:PlatformOperatorAuditEntry)=>Promise<void>;
}>;

export type PlatformOperatorArgs=Readonly<{confirm?:string;application?:unknown}>;

const fail=(code:string,message:string)=>new SubmerchantError(code,400,message);

/** Validates the operator environment before any network or database access. Never echoes values. */
export function parsePlatformOperatorEnv(env:Record<string,string|undefined>,command:PlatformOperatorCommand):PlatformOperatorEnv{
  if(!PLATFORM_OPERATOR_COMMANDS.includes(command))throw fail('operator_command_invalid','Geçersiz komut.');
  if(env.NEXT_PUBLIC_SUPABASE_URL!==T154_TEST_SUPABASE_URL)
    throw fail('operator_project_not_test','Yalnızca Supabase TEST projesine izin verilir.');
  if(env.T154_OPERATOR_PROJECT_REF!==T154_TEST_PROJECT_REF)
    throw fail('operator_project_confirmation_required','TEST proje referansı ayrıca onaylanmalı.');
  const key=env.SUPABASE_SERVICE_ROLE_KEY;
  if(!key||key.length<20)throw fail('operator_service_key_missing','Sunucu anahtarı eksik.');
  if(env.T100_SIMULATION_ONLY==='true')throw fail('operator_simulation_only','Simülasyon kipinde sağlayıcı erişimi kapalı.');
  const marketplaceEnabled=env.IYZICO_MARKETPLACE_ENABLED==='true';
  if((command==='register'||command==='reconcile')&&!marketplaceEnabled)
    throw fail('operator_marketplace_flag_required','Bu komut yalnızca bu süreçte IYZICO_MARKETPLACE_ENABLED=true ile çalışır.');
  return Object.freeze({supabaseUrl:T154_TEST_SUPABASE_URL,serviceRoleKey:key,marketplaceEnabled});
}

/** Wraps the provider so the audit can state exactly how many provider calls were made. */
function countingProvider(inner:SubmerchantProviderPort){
  const calls={create:0,detail:0};
  const port:SubmerchantProviderPort={
    submerchantCreate:(input:IyzicoSubmerchantCreateInput):Promise<MarketplaceProviderResult>=>{
      calls.create+=1;return inner.submerchantCreate(input);},
    submerchantRetrieve:(input:IyzicoSubmerchantRetrieveInput):Promise<MarketplaceProviderResult>=>{
      calls.detail+=1;return inner.submerchantRetrieve(input);},
  };
  return {port,calls};
}

export async function runPlatformOperator(
  command:PlatformOperatorCommand,args:PlatformOperatorArgs,deps:PlatformOperatorDeps,
):Promise<PlatformOperatorResult>{
  if(!PLATFORM_OPERATOR_COMMANDS.includes(command))throw fail('operator_command_invalid','Geçersiz komut.');
  const {port,calls}=countingProvider(deps.provider);
  const service=new SubmerchantService(deps.repository,port,
    {environment:'sandbox',marketplaceEnabled:deps.marketplaceEnabled,newId:deps.newId});
  const audit=(phase:PlatformOperatorAuditEntry['phase'],extra:Partial<PlatformOperatorAuditEntry>={})=>
    deps.audit(Object.freeze({at:deps.now().toISOString(),command,phase,project:T154_TEST_PROJECT_REF,
      environment:'sandbox' as const,...extra,providerCalls:Object.freeze({...calls})}));
  const snapshot=(record:SubmerchantRecord|null)=>record?{status:record.status,revision:record.revision}:{status:'not_registered'};
  const done=async(outcome:string,code:string|undefined,view:SubmerchantClientView):Promise<PlatformOperatorResult>=>{
    const ready=await service.platformReady();
    const after=await deps.repository.get('sandbox','platform',null);
    await audit('finished',{outcome,...(code?{code}:{}),...snapshot(after)});
    return Object.freeze({command,outcome,...(code?{code}:{}),platformReady:ready,
      providerCalls:Object.freeze({...calls}),view});
  };
  const refuse=async(code:string,message:string,record:SubmerchantRecord|null)=>{
    await audit('refused',{code,...snapshot(record)});
    throw new SubmerchantError(code,409,message);
  };

  try{
    const current=await deps.repository.get('sandbox','platform',null);
    switch(command){
      case 'preflight':case 'status':
        await audit('started',snapshot(current));
        return done(current?'registered':'not_registered',undefined,toSubmerchantClientView(current));
      case 'reconcile':{
        if(!current)return refuse('platform_not_registered','Platform alt üye kaydı yok; önce register çalıştırılmalı.',null);
        await audit('started',snapshot(current));
        const r=await service.reconcilePlatform();
        return done(r.outcome,r.code,r.view);
      }
      case 'register':{
        if(args.confirm!==platformExternalId('sandbox'))
          return refuse('platform_confirmation_required','Platform kaydı için açık onay gerekir.',current);
        if(current?.status==='active')return done('already_active',undefined,toSubmerchantClientView(current));
        if(current&&current.status!=='draft')
          return refuse('platform_reconcile_required',
            'Platform kaydı daha önce gönderildi; yeniden gönderilmez, reconcile ile iyzico\'dan doğrulanmalı.',current);
        await audit('started',snapshot(current));
        const r=await service.registerPlatform(args.application,args.confirm);
        return done(r.outcome,r.code,r.view);
      }
    }
    throw fail('operator_command_invalid','Geçersiz komut.');
  }catch(error){
    if(error instanceof SubmerchantError&&/^platform_(confirmation_required|reconcile_required|not_registered)$/.test(error.code))
      throw error;
    const code=error instanceof SubmerchantError?error.code:'operator_unexpected_failure';
    let after:SubmerchantRecord|null=null;
    try{after=await deps.repository.get('sandbox','platform',null);}catch{/* audit without snapshot */}
    await audit('failed',{code,...snapshot(after)});
    if(error instanceof SubmerchantError)throw error;
    throw new SubmerchantError('operator_unexpected_failure',500,'İşlem tamamlanamadı.');
  }
}
