import { MobileError } from './mobile-principal';

export async function mobileJson(request: Request, limit = 8192): Promise<unknown> {
    if (request.signal.aborted) throw new MobileError(503, 'request_cancelled');
    if (request.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json')
        throw new MobileError(415, 'invalid_content_type');
    const reader = request.body?.getReader();
    if (!reader) throw new MobileError(400, 'invalid_body');
    let size = 0, text = '';
    const decoder = new TextDecoder('utf-8', {fatal:true});
    try {
        while (true) {
            const part = await reader.read();
            if (request.signal.aborted) throw new MobileError(503, 'request_cancelled');
            if (part.done) break;
            size += part.value.byteLength;
            if (size > limit) throw new MobileError(413, 'body_too_large');
            text += decoder.decode(part.value, {stream:true});
        }
        return JSON.parse(text + decoder.decode()) as unknown;
    } catch (error) {
        if (error instanceof MobileError) throw error;
        throw new MobileError(400, 'invalid_body');
    } finally { await reader.cancel().catch(() => {}); reader.releaseLock(); }
}
