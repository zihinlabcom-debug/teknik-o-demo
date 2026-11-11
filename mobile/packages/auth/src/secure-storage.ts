export interface SecureBackend {
    getItemAsync(key: string): Promise<string | null>;
    setItemAsync(key: string, value: string): Promise<void>;
    deleteItemAsync(key: string): Promise<void>;
}
export function secureStorage(backend: SecureBackend, namespace: string) {
    if (!/^[a-z0-9-]{1,50}$/.test(namespace))
        throw Error('invalid_namespace');
    let queue: Promise<unknown> = Promise.resolve(), generation = 0;
    const index = (key: string) => { if (!/^[A-Za-z0-9._-]{1,100}$/.test(key))
        throw Error('invalid_storage_key'); return namespace + '.' + key + '.index'; };
    const serial = <T>(work: () => Promise<T>): Promise<T> => { const next = queue.then(work); queue = next.catch(() => { }); return next; };
    type Manifest = {
        key: string;
        id: string;
        count: number;
    };
    const manifest = async (key: string) => { const text = await backend.getItemAsync(index(key)); if (!text)
        return null; const m = JSON.parse(text) as Manifest; if (typeof m.key !== 'string' || !/^\d+-\d+$/.test(m.id) || !Number.isInteger(m.count) || m.count < 1 || m.count > 100)
        throw Error('invalid_secure_record'); return m; };
    const part = (m: Manifest, i: number) => namespace + '.' + m.id + '.' + i;
    const erase = async (m: Manifest | null) => { if (m)
        for (let i = 0; i < m.count; i++)
            await backend.deleteItemAsync(part(m, i)); };
    return { getItem: (key: string) => serial(async () => { const m = await manifest(key); if (!m || m.key !== key)
            return null; let value = ''; for (let i = 0; i < m.count; i++) {
            const s = await backend.getItemAsync(part(m, i));
            if (s === null)
                throw Error('incomplete_secure_record');
            value += s;
        } return JSON.parse(value) as string; }),
        setItem: (key: string, value: string) => serial(async () => { const old = await manifest(key); const ascii = JSON.stringify(value).replace(/[^\x00-\x7F]/g, c => String.fromCharCode(92) + 'u' + c.charCodeAt(0).toString(16).padStart(4, '0')); if (ascii.length > 100000)
            throw Error('secure_record_too_large'); const m = { key, id: Date.now() + '-' + (++generation), count: Math.ceil(ascii.length / 1000) }; try {
            for (let i = 0; i < m.count; i++)
                await backend.setItemAsync(part(m, i), ascii.slice(i * 1000, (i + 1) * 1000));
            await backend.setItemAsync(index(key), JSON.stringify(m));
        }
        catch (e) {
            await erase(m).catch(() => { });
            throw e;
        } await erase(old); }),
        removeItem: (key: string) => serial(async () => { const m = await manifest(key); if (m?.key === key) {
            await backend.deleteItemAsync(index(key));
            await erase(m);
        } }) };
}
