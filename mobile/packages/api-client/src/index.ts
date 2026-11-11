export class ApiError extends Error {
 constructor(public status:number,public code:string){super(code)}
}
export function createApi(base:string,token:()=>Promise<string|null>,transport:typeof fetch=fetch,timeoutMs=10000){
 const url=new URL(base);
 if(!Number.isFinite(timeoutMs)||timeoutMs<1||timeoutMs>10000)throw Error('invalid_timeout');
 if(url.username||url.password||url.search||url.hash||url.pathname!=='/'||!(url.protocol==='https:'&&/^teknik-o-(customer|technician)-git-codex-t112-native-mobile-teknik-o\.vercel\.app$/.test(url.hostname)||url.protocol==='http:'&&['localhost','127.0.0.1'].includes(url.hostname)))throw Error('invalid_api_origin');
 return {async read(resource:'account'|'categories'|'requests'|'offers'|'jobs',signal?:AbortSignal){
  if(!['account','categories','requests','offers','jobs'].includes(resource))throw Error('read_only');
  const access=await token();if(!access)throw new ApiError(401,'invalid_session');
  const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),timeoutMs),cancel=()=>controller.abort();
  if(signal?.aborted)controller.abort();else signal?.addEventListener('abort',cancel,{once:true});
  try{
   const r=await transport(new URL('/api/mobile/v1/'+resource,url),{method:'GET',headers:{Authorization:'Bearer '+access,Accept:'application/json'},signal:controller.signal,redirect:'error'});
   const body=await r.json().catch(()=>null);
   if(!r.ok)throw new ApiError(r.status,body?.error?.code??'unavailable');
   if(!body||!Object.hasOwn(body,'data'))throw new ApiError(503,'invalid_response');return body.data as unknown;
  }finally{clearTimeout(timer);signal?.removeEventListener('abort',cancel)}
 }};
}
