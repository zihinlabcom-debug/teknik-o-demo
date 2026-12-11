// Replaces every app's `account-supabase.ts` in local (mock) mode: the database is the
// isolated, network-less T145 PostgreSQL container reached through the T145 PG bridge.
import {createBridge} from '../../t145-app-finance/pg-bridge.mjs';

let bridge=null;
function ctx(){const c=globalThis.__t146;if(!c?.guardPassed)throw new Error('t146_guard_not_passed');return c;}
export function publicSupabaseConfig(){throw new Error('t146_public_config_not_available');}
export async function serverSupabase(){throw new Error('t146_session_client_not_available');}
export function adminSupabase(){ctx();if(!bridge)bridge=createBridge(ctx().bridgeLog);return bridge;}
export async function currentAccount(){return ctx().actor??null;}
