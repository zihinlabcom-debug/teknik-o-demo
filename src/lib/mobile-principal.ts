import { AsyncLocalStorage } from 'node:async_hooks';
export type MobileRole = 'customer' | 'technician';
export type MobileAccount = Readonly<{
    id: string;
    role: MobileRole;
    is_active: true;
    is_test: true;
}>;
const scope = new AsyncLocalStorage<MobileAccount>();
const verified = new WeakSet<object>();
export class MobileError extends Error {
    constructor(public status: number, public code: string) { super(code); }
}
export type Identity = {
    id: string;
    email?: string;
    email_confirmed_at?: string;
};
export interface IdentityProvider {
    user(token: string): Promise<Identity | null>;
    account(id: string): Promise<{
        id: string;
        role: string;
        is_active: boolean;
        is_test: boolean;
    } | null>;
    ready(token: string): Promise<boolean>;
    sessionActive(token: string): Promise<boolean>;
}
export async function verifyMobile(request: Request, role: MobileRole, provider: IdentityProvider): Promise<MobileAccount> {
    const header = request.headers.get('authorization') ?? '';
    if (!/^Bearer [A-Za-z0-9._~-]{20,8192}$/.test(header))
        throw new MobileError(401, 'invalid_session');
    const token = header.slice(7), user = await provider.user(token);
    if (!user?.email || !user.email_confirmed_at)
        throw new MobileError(401, 'invalid_session');
    const account = await provider.account(user.id);
    if (!account || account.id !== user.id || account.role !== role || !account.is_active || !account.is_test)
        throw new MobileError(403, 'account_unavailable');
    if (!await provider.ready(token))
        throw new MobileError(403, 'account_incomplete');
    if (!await provider.sessionActive(token))
        throw new MobileError(401, 'session_revoked');
    const actor: MobileAccount = Object.freeze({ id: account.id, role, is_active: true, is_test: true });
    verified.add(actor);
    return actor;
}
export function withMobileAccount<T>(account: MobileAccount, read: () => Promise<T>) { if (!verified.has(account))
    throw new MobileError(401, 'unverified_context'); return scope.run(account, read); }
export function mobileAccount() { return scope.getStore() ?? null; }
