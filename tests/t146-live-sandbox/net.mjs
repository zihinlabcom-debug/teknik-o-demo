// T146 network fence. Replaces global fetch for the whole process before any product module
// is imported. Every origin not explicitly allowed for the mode is refused; iyzico calls are
// counted against a hard budget; logs never contain bodies, headers, keys or card data.
import {SANDBOX_ORIGIN,TEST_URL,PREVIEW_ORIGIN} from './guard.mjs';

const DRY_READ_RPCS=new Set(['finance_iyzico_integration_status','finance_gate_required_for_customer']);
export const INVALID_PROBE_AUTH='Bearer t146-deliberately-invalid-probe';
export const IYZICO_PATHS=Object.freeze(['/payment/preauth','/payment/auth','/payment/postauth','/payment/cancel','/payment/refund','/payment/detail']);

export class NetworkRefused extends Error{constructor(code){super(code);this.code=code;}}

const mask=v=>typeof v==='string'&&v.length>4?`…${v.slice(-4)}`:v===undefined?undefined:'…';

/**
 * @param {{mode:'dry'|'live'|'local', budget?:Record<string,number>, fake?:(path:string,body:object)=>Promise<{status?:number,body:object}>}} opts
 */
export function installNetwork(opts){
  const original=globalThis.fetch;
  const state={providerCalls:[],supabaseCalls:0,previewCalls:[],refused:[],budget:{...(opts.budget??{})},aborted:null};
  const refuse=(code,href)=>{state.refused.push({code,target:href.replace(/\?.*$/,'')});throw new NetworkRefused(code);};
  globalThis.fetch=async(input,init={})=>{
    const url=new URL(typeof input==='string'?input:input.url??String(input));
    const method=String(init.method??input?.method??'GET').toUpperCase();
    // ---------------- iyzico Sandbox
    if(url.origin===SANDBOX_ORIGIN){
      if(opts.mode==='dry')refuse('provider_blocked_in_dry_run',url.href);
      if(!IYZICO_PATHS.includes(url.pathname))refuse('provider_path_not_allowed',url.href);
      if(state.aborted)refuse('run_aborted',url.href);
      const left=state.budget[url.pathname]??0;
      if(left<=0){state.aborted=`budget_exhausted:${url.pathname}`;refuse('provider_budget_exhausted',url.href);}
      state.budget[url.pathname]=left-1;
      const started=Date.now();
      let status=0,providerStatus,errorCode,phase,paymentId;
      try{
        let res;
        if(opts.mode==='local'){
          const body=JSON.parse(String(init.body??'{}'));
          const signal=init.signal;
          const out=await new Promise((resolve,reject)=>{
            if(signal?.aborted)return reject(signal.reason??new DOMException('aborted','AbortError'));
            signal?.addEventListener('abort',()=>reject(signal.reason??new DOMException('aborted','AbortError')),{once:true});
            opts.fake(url.pathname,body).then(resolve,reject);
          });
          res=new Response(JSON.stringify(out.body),{status:out.status??200,headers:{'content-type':'application/json'}});
        }else res=await original(input,init);
        status=res.status;
        try{const j=await res.clone().json();providerStatus=j.status;errorCode=j.errorCode;phase=j.phase;paymentId=mask(j.paymentId);}catch{}
        return res;
      }catch(error){errorCode=error?.name==='AbortError'?'transport_abort':'transport_error';throw error;}
      finally{state.providerCalls.push({path:url.pathname,httpStatus:status,providerStatus,errorCode,phase,paymentId,ms:Date.now()-started});}
    }
    // ---------------- Supabase TEST (live/dry only)
    if(url.origin===TEST_URL){
      if(opts.mode==='local')refuse('supabase_blocked_in_local',url.href);
      if(opts.mode==='dry'){
        const rpc=url.pathname.match(/^\/rest\/v1\/rpc\/([a-z0-9_]+)$/)?.[1];
        const readOnly=(method==='GET'&&url.pathname.startsWith('/rest/v1/'))||(method==='POST'&&rpc&&DRY_READ_RPCS.has(rpc))||method==='HEAD';
        if(!readOnly)refuse('supabase_write_blocked_in_dry_run',url.href);
      }
      if(url.pathname.startsWith('/auth/')||url.pathname.startsWith('/storage/')||url.pathname.startsWith('/functions/'))
        refuse('supabase_surface_not_allowed',url.href);
      state.supabaseCalls++;
      return original(input,init);
    }
    // ---------------- Preview: only credential-less negative probes
    if(url.origin===PREVIEW_ORIGIN&&opts.mode==='live'){
      const h=new Headers(init.headers);
      if(h.has('cookie')||(h.has('authorization')&&h.get('authorization')!==INVALID_PROBE_AUTH))refuse('preview_credentials_not_allowed',url.href);
      const res=await original(input,init);state.previewCalls.push({path:url.pathname,method,status:res.status});return res;
    }
    refuse('origin_not_allowed',url.href);
  };
  return {state,restore(){globalThis.fetch=original;}};
}
