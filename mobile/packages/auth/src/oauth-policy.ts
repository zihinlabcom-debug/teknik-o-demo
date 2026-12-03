export type MobileAuthRole = 'customer' | 'technician';
export function nativeAuthRedirect(role: MobileAuthRole, purpose: 'callback' | 'recovery' = 'callback') {
    return `hizmetpey-${role}-dev://auth/${purpose}`;
}
export function callbackCode(raw: string, role: MobileAuthRole, purpose: 'callback' | 'recovery' = 'callback') {
    if (raw.length > 4096) throw Error('invalid_auth_callback');
    const url = new URL(raw), expected = new URL(nativeAuthRedirect(role, purpose));
    if (url.protocol !== expected.protocol || url.hostname !== expected.hostname || url.pathname !== expected.pathname ||
        url.port || url.username || url.password || url.hash || url.searchParams.has('error') || url.searchParams.getAll('code').length !== 1)
        throw Error('invalid_auth_callback');
    for (const key of url.searchParams.keys()) if (key !== 'code') throw Error('invalid_auth_callback');
    const code = url.searchParams.get('code')!;
    if (!/^[A-Za-z0-9_-]{16,512}$/.test(code)) throw Error('invalid_auth_callback');
    return code;
}
