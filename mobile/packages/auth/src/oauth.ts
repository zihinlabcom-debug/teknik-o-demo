import type { SupabaseClient } from '@supabase/supabase-js';
import * as WebBrowser from 'expo-web-browser';
import { callbackCode, nativeAuthRedirect, type MobileAuthRole } from './oauth-policy';

// Provider activation and exact redirect registration are separate external
// approvals. No administrative user creation or provider activation is performed
// here. Supabase may provision an Auth user on a first provider sign-in; such a
// real test therefore also needs the separately approved test-account scope.
export async function signInWithGoogle(client: SupabaseClient, role: MobileAuthRole, valid:()=>boolean=()=>true) {
    if (process.env.EXPO_PUBLIC_GOOGLE_AUTH_ENABLED !== 'true') throw Error('google_auth_not_configured');
    if(!valid())throw Error('stale_account');
    const redirectTo = nativeAuthRedirect(role);
    const { data, error } = await client.auth.signInWithOAuth({ provider: 'google',
        options: { redirectTo, skipBrowserRedirect: true, queryParams: { prompt: 'select_account' } } });
    if (error || !data.url) throw Error('oauth_unavailable');
    const url = new URL(data.url);
    if (url.origin !== 'https://ysbaycbflopdmzwfhhnc.supabase.co' || url.pathname !== '/auth/v1/authorize' ||
        url.searchParams.get('provider') !== 'google' || url.searchParams.get('redirect_to') !== redirectTo ||
        url.searchParams.get('code_challenge_method') !== 's256' || !url.searchParams.get('code_challenge'))
        throw Error('invalid_oauth_origin');
    const result = await WebBrowser.openAuthSessionAsync(data.url, redirectTo);
    if (result.type !== 'success') return 'cancelled' as const;
    if(!valid())throw Error('stale_account');
    const code = callbackCode(result.url, role);
    const exchanged = await client.auth.exchangeCodeForSession(code);
    if (exchanged.error || !exchanged.data.session) throw Error('oauth_exchange_failed');
    // This is not an authorization decision. The caller must still obtain the
    // verified application principal through the Bearer Gateway /account guard.
    return 'exchanged' as const;
}
