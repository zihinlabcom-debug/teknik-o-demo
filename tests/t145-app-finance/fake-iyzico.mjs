// Controlled iyzico double. Replaces global fetch for the whole test process: the pinned
// Sandbox origin is answered locally by planned handlers; every other origin is refused.
// No request ever leaves the process.
const ORIGIN='https://sandbox-api.iyzipay.com';

export function installFakeIyzico(){
  const state={calls:[],blocked:[],plan:new Map()};
  const original=globalThis.fetch;
  globalThis.fetch=async(url,init={})=>{
    const u=new URL(String(url));
    if(u.origin!==ORIGIN){state.blocked.push(u.href);throw new Error(`t145_network_blocked:${u.origin}`);}
    const body=JSON.parse(String(init.body??'{}'));
    const call={path:u.pathname,body,headers:init.headers};state.calls.push(call);
    const queue=state.plan.get(u.pathname);
    const handler=queue?.shift();
    if(!handler)throw new Error(`t145_unplanned_provider_call:${u.pathname}`);
    const res=await handler(body,call);
    return new Response(JSON.stringify(res.body),{status:res.status??200,headers:{'content-type':'application/json'}});
  };
  return {
    state,
    expect(path,handler){if(!state.plan.has(path))state.plan.set(path,[]);state.plan.get(path).push(handler);},
    reset(){state.calls.length=0;state.plan.clear();},
    restore(){globalThis.fetch=original;},
  };
}
