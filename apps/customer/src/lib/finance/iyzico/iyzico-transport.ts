import {parseProviderBody} from './g3-precision';
import type {IyzicoMarketplaceConfig,IyzicoSandboxConfig} from './iyzico-config-contract';
import {IYZICO_MARKETPLACE_DISABLED,IYZICO_SANDBOX_ORIGIN} from './iyzico-config-contract';
import {IyzicoError} from './iyzico-errors';
import {createIyzicoAuthorization,createIyzicoRandomKey} from './iyzico-signature';

export const IYZICO_ENDPOINTS=Object.freeze({
  authorize:'/payment/preauth',directCharge:'/payment/auth',capture:'/payment/postauth',cancel:'/payment/cancel',
  refund:'/payment/refund',retrieve:'/payment/detail',
  // T154 G1 / A13: read-only card type lookup (no money movement).
  binCheck:'/payment/bin/check',
});
const allowedPaths:ReadonlySet<string>=new Set(Object.values(IYZICO_ENDPOINTS));

// T154 A2: marketplace endpoints (T153 Option A). Allowed per HTTP method, and only when the marketplace flag is on.
export const IYZICO_MARKETPLACE_ENDPOINTS=Object.freeze({
  itemUpdate:'/payment/item',itemApprove:'/payment/iyzipos/item/approve',
  submerchantCreate:'/onboarding/submerchant',submerchantRetrieve:'/onboarding/submerchant/detail',
});
export type IyzicoHttpMethod='POST'|'PUT';
const marketplaceRoutes:ReadonlySet<string>=new Set([
  'PUT /payment/item',
  'POST /payment/iyzipos/item/approve',
  'POST /onboarding/submerchant',
  'POST /onboarding/submerchant/detail',
]);
/** Method x path decision. Standard routes stay POST-only and unchanged; PUT exists only for /payment/item. */
export function isAllowedIyzicoRoute(method:IyzicoHttpMethod,path:string,marketplace:IyzicoMarketplaceConfig):boolean{
  if(method==='POST'&&allowedPaths.has(path))return true;
  return marketplace.enabled===true&&marketplaceRoutes.has(method+' '+path);
}

export type IyzicoTransportResponse=Readonly<{
  httpStatus:number;
  body:Record<string,unknown>;
  trust:'pinned_https_sandbox';
}>;

export type IyzicoFetch=typeof fetch;

function responseTooLarge():IyzicoError{
  return new IyzicoError('iyzico_response_too_large','unknown',false,
    'İyzico yanıtı güvenlik sınırını aştı.');
}

async function readBoundedResponseBody(
  response:Response,maxResponseBytes:number,signal:AbortSignal,
):Promise<string>{
  if(!response.body)return '';
  const reader=response.body.getReader();
  const decoder=new TextDecoder('utf-8',{fatal:true});
  let totalBytes=0;
  let raw='';
  let rejectOnAbort:((reason?:unknown)=>void)|undefined;
  const aborted=new Promise<never>((_resolve,reject)=>{rejectOnAbort=reject;});
  const onAbort=()=>rejectOnAbort?.(new DOMException('Aborted','AbortError'));
  if(signal.aborted)onAbort();
  else signal.addEventListener('abort',onAbort,{once:true});

  try{
    while(true){
      const {done,value}=await Promise.race([reader.read(),aborted]);
      if(done)break;
      totalBytes+=value.byteLength;
      if(totalBytes>maxResponseBytes)throw responseTooLarge();
      raw+=decoder.decode(value,{stream:true});
    }
    raw+=decoder.decode();
    return raw;
  }catch(error){
    try{await reader.cancel();}catch{/* Preserve the original payment outcome error. */}
    throw error;
  }finally{
    signal.removeEventListener('abort',onAbort);
    reader.releaseLock();
  }
}

export class IyzicoHttpTransport{
  constructor(
    private readonly config:IyzicoSandboxConfig,
    private readonly fetchImpl:IyzicoFetch=fetch,
    private readonly randomKeyFactory:()=>string=createIyzicoRandomKey,
    private readonly marketplace:IyzicoMarketplaceConfig=IYZICO_MARKETPLACE_DISABLED,
  ){}

  post(path:string,payload:Record<string,unknown>):Promise<IyzicoTransportResponse>{
    return this.send('POST',path,payload);
  }

  /** T154 A2: PUT is accepted for /payment/item only, and only with the marketplace flag on. */
  put(path:string,payload:Record<string,unknown>):Promise<IyzicoTransportResponse>{
    return this.send('PUT',path,payload);
  }

  private async send(method:IyzicoHttpMethod,path:string,payload:Record<string,unknown>):Promise<IyzicoTransportResponse>{
    // Recheck before signing/fetching, including transports created before the flag changed.
    if(process.env.T100_SIMULATION_ONLY==='true')
      throw new IyzicoError('iyzico_simulation_only','configuration',false,'Simülasyonda sağlayıcı erişimi kapalı.');
    if(this.config.baseUrl!==IYZICO_SANDBOX_ORIGIN||!isAllowedIyzicoRoute(method,path,this.marketplace))
      throw new IyzicoError('sandbox_endpoint_denied','configuration',false,'İyzico Sandbox endpointi reddedildi.');
    const serializedRequest=JSON.stringify(payload);
    const randomKey=this.randomKeyFactory();
    const signed=createIyzicoAuthorization(this.config,randomKey,path,serializedRequest);
    const controller=new AbortController();
    const timer=setTimeout(()=>controller.abort(),this.config.timeoutMs);
    try{
      const response=await this.fetchImpl(`${this.config.baseUrl}${path}`,{
        method,signal:controller.signal,headers:{
          'content-type':'application/json','accept':'application/json',
          'authorization':signed.authorization,'x-iyzi-rnd':signed.randomKey,
        },body:serializedRequest,cache:'no-store',redirect:'error',
      });
      const declared=response.headers.get('content-length');
      if(declared&&/^\d+$/.test(declared)&&Number(declared)>this.config.maxResponseBytes)
        throw responseTooLarge();
      const raw=await readBoundedResponseBody(response,this.config.maxResponseBytes,controller.signal);
      let parsed:unknown;
      try{parsed=parseProviderBody(raw);}catch(error){
        throw new IyzicoError('iyzico_invalid_json','unknown',false,'İyzico yanıtı doğrulanamadı.',{cause:error});
      }
      if(!parsed||typeof parsed!=='object'||Array.isArray(parsed))
        throw new IyzicoError('iyzico_invalid_response','unknown',false,'İyzico yanıtı doğrulanamadı.');
      return Object.freeze({httpStatus:response.status,body:parsed as Record<string,unknown>,
        trust:'pinned_https_sandbox' as const});
    }catch(error){
      if(error instanceof IyzicoError)throw error;
      throw new IyzicoError('iyzico_transport_unknown','unknown',true,
        'İyzico isteğinin sonucu doğrulanamadı.',{cause:error});
    }finally{clearTimeout(timer);}
  }
}
