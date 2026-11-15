import { MobileError } from './mobile-principal';

// A desired boolean state, never a toggle. Repeating a timed-out command must
// not reverse the user's choice. The existing database RPC owns row locking.
export async function availabilityCommand(
    request: Request,
    set: (available: boolean) => Promise<{ changed: boolean }>,
    read: () => Promise<{ available: boolean; approved: boolean }>,
) {
    if (request.signal.aborted) throw new MobileError(503, 'request_cancelled');
    if (request.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json')
        throw new MobileError(415, 'invalid_content_type');
    // Stream with a hard byte bound; do not allocate an unbounded JSON body.
    const reader = request.body?.getReader();
    if (!reader) throw new MobileError(400, 'invalid_body');
    let bytes = 0, text = '';
    const decoder = new TextDecoder('utf-8', { fatal: true });
    try {
        while (true) {
            if (request.signal.aborted) throw new MobileError(503, 'request_cancelled');
            const chunk = await reader.read();
            if (chunk.done) break;
            bytes += chunk.value.byteLength;
            if (bytes > 256) throw new MobileError(413, 'body_too_large');
            text += decoder.decode(chunk.value, { stream: true });
        }
        text += decoder.decode();
    } catch (error) {
        if (error instanceof MobileError) throw error;
        throw new MobileError(400, 'invalid_body');
    } finally { await reader.cancel().catch(() => {}); reader.releaseLock(); }
    let body: unknown;
    try { body = JSON.parse(text); } catch { throw new MobileError(400, 'invalid_body'); }
    if (!body || typeof body !== 'object' || Array.isArray(body) ||
        Object.keys(body).length !== 1 || !('available' in body) || typeof body.available !== 'boolean')
        throw new MobileError(400, 'invalid_body');
    if (request.signal.aborted) throw new MobileError(503, 'request_cancelled');
    await set(body.available);
    // changed=false is a valid idempotent replay, never an invented success.
    const state = await read();
    if (state.available !== body.available) throw new MobileError(409, 'availability_conflict');
    return state;
}
