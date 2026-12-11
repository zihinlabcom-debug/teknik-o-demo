// Replaces every app's `account-supabase.ts` in live/dry mode.
// adminSupabase(): real service-role client, pinned to the TEST project by the guard.
// currentAccount(): the controlled test actor chosen by the runner after it re-read the
// actor's row from TEST and confirmed role, is_active and is_test. Cookie/JWT session
// validation is NOT exercised here; results are reported as server-layer integration.
import {createClient} from '@supabase/supabase-js';
import {TEST_URL} from '../guard.mjs';

let client=null;
function ctx(){const c=globalThis.__t146;if(!c?.guardPassed)throw new Error('t146_guard_not_passed');return c;}
export function publicSupabaseConfig(){return {url:TEST_URL,key:'t146-public-key-not-used'};}
export async function serverSupabase(){throw new Error('t146_session_client_not_available');}
export function adminSupabase(){
  ctx();
  if(!client){
    const key=process.env.SUPABASE_SERVICE_ROLE_KEY;
    if(!key)throw new Error('t146_service_role_missing');
    client=createClient(TEST_URL,key,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}});
  }
  return client;
}
export async function currentAccount(){return ctx().actor??null;}
