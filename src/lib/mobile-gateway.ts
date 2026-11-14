import 'server-only';
import { createClient, isAuthApiError, isAuthSessionMissingError } from '@supabase/supabase-js';
import { MobileError, verifyMobile, withMobileAccount, type MobileRole, type IdentityProvider } from './mobile-principal';
export async function mobileRead(req: Request, role: MobileRole, read: () => Promise<unknown>) {
    const headers = { 'Cache-Control': 'private, no-store', 'Vary': 'Authorization', 'X-Content-Type-Options': 'nosniff' };
    try {
        if (req.method !== 'GET') throw new MobileError(405, 'mobile_read_only');
        if (req.signal.aborted) throw new MobileError(503, 'request_cancelled');
        if (process.env.VERCEL_ENV === 'preview' && process.env.VERCEL_GIT_COMMIT_REF !== 'codex/t112-native-mobile')
            throw new MobileError(503, 'mobile_disabled');
        if (!(process.env.VERCEL_ENV === 'preview' || process.env.VERCEL_ENV === undefined && process.env.NODE_ENV === 'development') || process.env.T113_MOBILE_READ_ENABLED !== 'true' || process.env.APP_ENV !== 'staging' || process.env.NEXT_PUBLIC_SUPABASE_URL !== 'https://ysbaycbflopdmzwfhhnc.supabase.co' || process.env.T100_SIMULATION_ONLY !== 'true' || process.env.STAGE12_IYZICO_SANDBOX_ENABLED !== 'false' || process.env.T100_IYZICO_EXECUTION_ENABLED !== 'false')
            throw new MobileError(503, 'mobile_disabled');
        const url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY, secret = process.env.SUPABASE_SERVICE_ROLE_KEY;
        if (!key || !secret)
            throw new MobileError(503, 'mobile_unavailable');
        const options = { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } };
        const admin = createClient(url, secret, options), userDb = (token: string) => createClient(url, key, { ...options, global: { headers: { Authorization: 'Bearer ' + token } } });
        const provider: IdentityProvider = {
            async user(token) {
                try {
                    const { data, error } = await userDb(token).auth.getUser(token);
                    if (isAuthSessionMissingError(error)) throw new MobileError(401, 'session_revoked');
                    if (error) {
                        if (isAuthApiError(error) && (error.status === 401 || ([400, 403].includes(error.status) && ['bad_jwt', 'no_authorization', 'user_not_found', 'user_banned', 'session_not_found', 'session_expired'].includes(error.code ?? '')))) {
                            const revoked = error.code === 'session_not_found' || error.code === 'session_expired';
                            throw new MobileError(401, revoked ? 'session_revoked' : 'invalid_session');
                        }
                        throw new MobileError(503, 'session_verification_unavailable');
                    }
                    if (!data?.user || typeof data.user.id !== 'string' || !data.user.id) throw new MobileError(401, 'invalid_session');
                    return data.user;
                } catch (error) {
                    if (error instanceof MobileError) throw error;
                    throw new MobileError(503, 'session_verification_unavailable');
                }
            },
            async account(id) { const { data, error } = await admin.from('users').select('id,role,is_active,is_test').eq('id', id).maybeSingle(); if (error)
                throw new MobileError(503, 'mobile_unavailable'); return data; },
            async ready(token) { const { data, error } = await userDb(token).rpc('email_account_ready'); if (error)
                throw new MobileError(503, 'mobile_unavailable'); return data === true; },

        };
        const actor = await verifyMobile(req, role, provider);
        if (req.signal.aborted) throw new MobileError(503, 'request_cancelled');
        return Response.json({ data: await withMobileAccount(actor, read) }, { headers });
    }
    catch (e) {
        const safe = e instanceof MobileError ? e : new MobileError(503, 'mobile_unavailable');
        return Response.json({ error: { code: safe.code } }, { status: safe.status, headers });
    }
}
