import type { SupabaseClient } from '@supabase/supabase-js';
import { callbackCode, nativeAuthRedirect, type MobileAuthRole } from './oauth-policy';

export function createPasswordRecovery(client: SupabaseClient, role: MobileAuthRole,
    verifyApplicationUser: (id: string) => Promise<void>, now = () => Date.now()) {
    let grant: { id: string; expires: number } | null = null;
    let busy = false;
    let generation = 0;
    let requested=false;
    const configured = () => { if (process.env.EXPO_PUBLIC_PASSWORD_RECOVERY_ENABLED !== 'true') throw Error('recovery_not_configured'); };
    return {
        requestAccepted:()=>requested,
        invalidate() { generation++; grant = null; requested=false; },
        async request(email: string) {
            requested=false;const ticket=generation;
            configured();
            if (email.length > 320 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) throw Error('invalid_email');
            const { error } = await client.auth.resetPasswordForEmail(email.trim().toLowerCase(), { redirectTo: nativeAuthRedirect(role, 'recovery') });
            if (error) throw Error('recovery_unavailable');
            if(ticket!==generation)throw Error('stale_recovery');requested=true;
            // Acceptance does not reveal account existence or guarantee delivery.
        },
        async complete(url: string) {
            configured();
            if (busy) throw Error('recovery_busy');
            busy = true; grant = null; const ownGeneration = ++generation;
            let recoveryUserId: string | null = null;
            const { data: listener } = client.auth.onAuthStateChange((event, session) => {
                if (event === 'PASSWORD_RECOVERY' && session?.user.id) recoveryUserId = session.user.id;
            });
            try {
                const code = callbackCode(url, role, 'recovery');
                const result = await client.auth.exchangeCodeForSession(code);
                if (result.error || !result.data.user || !result.data.session || recoveryUserId !== result.data.user.id)
                    throw Error('invalid_recovery');
                const { data, error } = await client.auth.getUser();
                if (error || data.user?.id !== result.data.user.id) throw Error('invalid_recovery');
                await verifyApplicationUser(data.user.id);
                if (generation !== ownGeneration) throw Error('invalid_recovery');
                grant = { id: data.user.id, expires: now() + 10 * 60 * 1000 };
            } finally { listener.subscription.unsubscribe(); busy = false; }
        },
        async reset(password: string) {
            configured();
            if (busy || !grant || grant.expires <= now()) throw Error('invalid_recovery');
            if (password.length < 10 || password.length > 128 || !/[a-z]/.test(password) || !/[A-Z]/.test(password) || !/[0-9]/.test(password)) throw Error('invalid_password');
            const own = grant; grant = null; busy = true; const ownGeneration = generation;
            try {
                const { data, error } = await client.auth.getUser();
                if (error || data.user?.id !== own.id) throw Error('invalid_recovery');
                await verifyApplicationUser(own.id);
                if (generation !== ownGeneration) throw Error('invalid_recovery');
                const result = await client.auth.updateUser({ password });
                if (result.error || result.data.user?.id !== own.id) throw Error('password_update_unverified');
                // Password change and session revocation are separate outcomes.
                let sessionsRevoked = false;
                try { sessionsRevoked = !(await client.auth.signOut({ scope: 'global' })).error; } catch { /* report uncertainty */ }
                return { changed: true as const, sessionsRevoked };
            } finally { busy = false; }
        },
    };
}
