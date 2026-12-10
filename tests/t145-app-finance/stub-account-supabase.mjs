// Test seam for every app's `account-supabase.ts`: the Supabase service client is the
// isolated-PG bridge and the session account is the synthetic actor chosen by the test.
function harness(){
  const h=globalThis.__t145;
  if(!h?.db)throw new Error('t145_bridge_not_installed');
  return h;
}
export function publicSupabaseConfig(){throw new Error('t145_public_config_not_available');}
export async function serverSupabase(){throw new Error('t145_session_client_not_available');}
export function adminSupabase(){return harness().db;}
export async function currentAccount(){return harness().actor??null;}
