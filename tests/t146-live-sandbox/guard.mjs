// T146 environment guard. Pure, fail-closed checks that run before any product module or
// network call. Stricter than the product gate (which also accepts the legacy Staging host).
export const TEST_REF='ysbaycbflopdmzwfhhnc';
export const TEST_URL=`https://${TEST_REF}.supabase.co`;
export const FORBIDDEN_REFS=Object.freeze(['dvrjwsbfircyngjggdxx','ygrvtndujbmeatexjdej']);
export const SANDBOX_ORIGIN='https://sandbox-api.iyzipay.com';
export const PREVIEW_ORIGIN='https://teknik-o-customer-git-codex-t112-native-mobile-teknik-o.vercel.app';
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SANDBOX_KEY=/^sandbox-[!-~]{8,240}$/;

/** Presence only; never returns or logs a value. */
export function presence(env,keys){
  return Object.fromEntries(keys.map(k=>[k,typeof env[k]==='string'&&env[k].length>0?'VAR':'YOK']));
}

/**
 * @param env process.env-like object
 * @param mode 'dry' | 'live' | 'local'
 * @returns {{ok:boolean,violations:string[],warnings:string[]}}
 */
export function evaluateGuard(env,mode){
  const violations=[],warnings=[];
  const v=code=>violations.push(code);
  // 1. Forbidden projects anywhere in the environment (URLs, refs, keys' issuer hints).
  for(const [k,val] of Object.entries(env)){
    if(typeof val!=='string')continue;
    for(const ref of FORBIDDEN_REFS)if(val.includes(ref))v(`forbidden_project_reference:${k}`);
  }
  if(!['dry','live','local'].includes(mode))v('unknown_mode');
  if(env.VERCEL_ENV!==undefined)v('vercel_runtime_not_allowed');
  if(env.NODE_ENV!=='development')v('node_env_must_be_development');
  if(env.APP_ENV!=='staging')v('app_env_must_be_staging');
  if(env.T100_SIMULATION_ONLY!=='false')v('simulation_only_must_be_false');
  if(env.STAGE12_FAKE_FINANCE_ENABLED!=='false')v('fake_finance_must_be_false');
  if(env.STAGE12_IYZICO_SANDBOX_ENABLED!=='true')v('iyzico_sandbox_flag_must_be_true');
  if(env.T100_IYZICO_EXECUTION_ENABLED!=='true')v('iyzico_execution_flag_must_be_true');
  const base=env.IYZICO_BASE_URL;
  if(base!==undefined&&base!==''&&base!==SANDBOX_ORIGIN&&base!==`${SANDBOX_ORIGIN}/`)v('iyzico_base_url_not_sandbox');
  // 2. Exact TEST project (no trailing-slash variants: mobile gates compare raw strings).
  if(env.NEXT_PUBLIC_SUPABASE_URL!==TEST_URL)v('supabase_url_not_test_project');
  // 3. Mode-specific credentials. Values are tested, never echoed.
  if(mode==='live'||mode==='dry'){
    const need=mode==='live';
    const check=(k,ok,code)=>{if(!env[k]){if(need)v(`missing:${k}`);else warnings.push(`missing:${k}`);}else if(!ok(env[k]))v(code);};
    check('IYZICO_SANDBOX_API_KEY',x=>SANDBOX_KEY.test(x),'iyzico_api_key_not_sandbox_format');
    check('IYZICO_SANDBOX_SECRET_KEY',x=>SANDBOX_KEY.test(x),'iyzico_secret_key_not_sandbox_format');
    check('SUPABASE_SERVICE_ROLE_KEY',x=>x.split('.').length===3||x.startsWith('sb_secret_'),'service_role_key_format');
    for(const k of ['T146_CUSTOMER_ID','T146_CUSTOMER2_ID','T146_TECHNICIAN_ID','T146_ADMIN_ID'])
      check(k,x=>UUID.test(x),`invalid_actor_id:${k}`);
    if(env.SUPABASE_SERVICE_ROLE_KEY&&env.SUPABASE_SERVICE_ROLE_KEY.split('.').length===3){
      try{
        const payload=JSON.parse(Buffer.from(env.SUPABASE_SERVICE_ROLE_KEY.split('.')[1],'base64url').toString('utf8'));
        if(payload.ref!==TEST_REF)v('service_role_key_not_for_test_project');
        if(payload.role!=='service_role')v('service_role_key_wrong_role');
      }catch{v('service_role_key_unreadable');}
    }
  }
  if(mode==='local'){
    if(env.IYZICO_SANDBOX_API_KEY&&!env.IYZICO_SANDBOX_API_KEY.startsWith('sandbox-t146-local-'))v('local_mode_refuses_real_keys');
    if(env.SUPABASE_SERVICE_ROLE_KEY)v('local_mode_refuses_service_role_key');
  }
  return {ok:violations.length===0,violations:[...new Set(violations)],warnings};
}

/** Live database fingerprint. Read-only. Throws on any mismatch. */
export async function assertDbFingerprint(db,actors){
  const {data:status,error}=await db.rpc('finance_iyzico_integration_status');
  if(error||!status)throw new Error('db_fingerprint_status_unavailable');
  if(status.enabled!==true||status.gateMode!=='test_only'||status.provider!=='iyzico'||status.environment!=='sandbox')
    throw new Error('db_runtime_gate_not_test_sandbox');
  for(const [role,id] of actors){
    const {data:u,error:e}=await db.from('users').select('id,role,is_test,is_active').eq('id',id).maybeSingle();
    if(e||!u)throw new Error(`actor_missing:${role}`);
    if(u.role!==role)throw new Error(`actor_role_mismatch:${role}`);
    if(u.is_test!==true||u.is_active!==true)throw new Error(`actor_not_active_test_account:${role}`);
  }
  return status;
}
