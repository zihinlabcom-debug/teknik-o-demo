// T154 A3 — technician's own iyzico sub-merchant (payment account) registration.
// The technician identity comes only from the server-side session (requireRole). The response carries the
// client-safe view only (status, type, last 4 digits) — never the sub-merchant key, external id or raw personal data.
// Nothing here is logged. Marketplace off (IYZICO_MARKETPLACE_ENABLED != 'true') → register/reconcile refused.
import 'server-only';
import {randomUUID} from 'node:crypto';
import {NextResponse} from 'next/server';
import {adminSupabase} from '@/lib/account-supabase';
import {requireRole} from '@/lib/operation-guard';
import {OperationError} from '@/lib/operation-error';
import {parseIyzicoMarketplaceConfig,parseIyzicoSandboxConfig} from '../../../../../../customer/src/lib/finance/iyzico/iyzico-config-contract';
import {IyzicoHttpTransport} from '../../../../../../customer/src/lib/finance/iyzico/iyzico-transport';
import {IyzicoMarketplaceClient} from '../../../../../../customer/src/lib/finance/iyzico/iyzico-client';
import {IyzicoMarketplaceAdapter} from '../../../../../../customer/src/lib/finance/iyzico/iyzico-adapter';
import {SubmerchantError} from '../../../../../../customer/src/lib/finance/marketplace/submerchant-contract';
import {
  SupabaseSubmerchantRepository,type SubmerchantRpcClient,
} from '../../../../../../customer/src/lib/finance/marketplace/submerchant-repository';
import {
  SubmerchantService,type SubmerchantProviderPort,
} from '../../../../../../customer/src/lib/finance/marketplace/submerchant-service';

export const dynamic='force-dynamic';
const MAX_BODY_BYTES=16_384;
const noStore={'Cache-Control':'no-store'};

/** The provider is built lazily: reading the own status never needs iyzico credentials. */
function lazyProvider():SubmerchantProviderPort{
  let adapter:IyzicoMarketplaceAdapter|undefined;
  const get=()=>{
    if(!adapter){
      const config=parseIyzicoSandboxConfig(process.env);
      const marketplace=parseIyzicoMarketplaceConfig(process.env);
      adapter=new IyzicoMarketplaceAdapter(config,marketplace,
        new IyzicoMarketplaceClient(new IyzicoHttpTransport(config,fetch,undefined,marketplace)));
    }
    return adapter;
  };
  return {submerchantCreate:input=>get().submerchantCreate(input),submerchantRetrieve:input=>get().submerchantRetrieve(input)};
}

function service(){
  let enabled=false;
  try{enabled=parseIyzicoMarketplaceConfig(process.env).enabled;}catch{enabled=false;}
  return new SubmerchantService(new SupabaseSubmerchantRepository(adminSupabase() as unknown as SubmerchantRpcClient),
    lazyProvider(),{environment:'sandbox',marketplaceEnabled:enabled,newId:randomUUID});
}

function failure(error:unknown){
  if(error instanceof SubmerchantError||error instanceof OperationError)
    return NextResponse.json({error:error.message,code:error.code},{status:error.status,headers:noStore});
  return NextResponse.json({error:'İşlem tamamlanamadı.',code:'operation_failed'},{status:500,headers:noStore});
}

export async function GET(){
  try{
    const account=await requireRole('technician');
    return NextResponse.json({account:await service().technicianView(account.id)},{headers:noStore});
  }catch(error){return failure(error);}
}

export async function POST(request:Request){
  try{
    const account=await requireRole('technician');
    if(!(request.headers.get('content-type')??'').toLowerCase().startsWith('application/json'))
      throw new SubmerchantError('invalid_content_type',415,'Geçersiz istek.');
    const text=await request.text();
    if(Buffer.byteLength(text,'utf8')>MAX_BODY_BYTES)throw new SubmerchantError('body_too_large',413,'İstek çok büyük.');
    let body:unknown;
    try{body=JSON.parse(text);}catch{throw new SubmerchantError('invalid_body',400,'Geçersiz istek.');}
    if(!body||typeof body!=='object'||Array.isArray(body))throw new SubmerchantError('invalid_body',400,'Geçersiz istek.');
    const {action,application,...rest}=body as Record<string,unknown>;
    if(Object.keys(rest).length>0)throw new SubmerchantError('unexpected_field',400,'Beklenmeyen alan.');
    const svc=service();
    const result=action==='register'?await svc.registerTechnician(account.id,application):
      action==='reconcile'&&application===undefined?await svc.reconcileTechnician(account.id):undefined;
    if(!result)throw new SubmerchantError('invalid_action',400,'Geçersiz işlem.');
    return NextResponse.json({outcome:result.outcome,code:result.code??null,account:result.view},{headers:noStore});
  }catch(error){return failure(error);}
}
