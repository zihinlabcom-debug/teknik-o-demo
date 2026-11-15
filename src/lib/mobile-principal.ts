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
const identities = new WeakMap<object, Readonly<Identity>>();
export class MobileError extends Error {
    constructor(public status: number, public code: string) { super(code); }
}
export type Identity = {
    id: string;
    email?: string;
    email_confirmed_at?: string;
    phone?: string;
    phone_confirmed_at?: string;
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
}
export async function verifyMobile(request: Request, role: MobileRole, provider: IdentityProvider): Promise<MobileAccount> {
    const header = request.headers.get('authorization') ?? '';
    if (!/^Bearer [A-Za-z0-9._~-]{20,8192}$/.test(header))
        throw new MobileError(401, 'invalid_session');
    const token = header.slice(7), user = await provider.user(token);
    if (!user?.email || !user.email_confirmed_at)
        throw new MobileError(401, 'invalid_session');
    const account = await provider.account(user.id);
    if (!account || account.id !== user.id || account.role !== role || account.is_active !== true || account.is_test !== true)
        throw new MobileError(403, 'account_unavailable');
    if (!await provider.ready(token))
        throw new MobileError(403, 'account_incomplete');
    const actor: MobileAccount = Object.freeze({ id: account.id, role, is_active: true, is_test: true });
    verified.add(actor);
    identities.set(actor, Object.freeze({id:user.id,email:user.email,email_confirmed_at:user.email_confirmed_at,
        ...(typeof user.phone==='string'&&user.phone?{phone:user.phone,...(typeof user.phone_confirmed_at==='string'?{phone_confirmed_at:user.phone_confirmed_at}:{})}:{})}));
    return actor;
}
export function withMobileAccount<T>(account: MobileAccount, read: () => Promise<T>) { if (!verified.has(account))
    throw new MobileError(401, 'unverified_context'); return scope.run(account, read); }
export function mobileAccount() { return scope.getStore() ?? null; }
export function mobileIdentity() { const actor = mobileAccount(); return actor ? identities.get(actor) ?? null : null; }
