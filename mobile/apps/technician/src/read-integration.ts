// Technician-only projection of the existing GET responses. This module has no
// transport, credentials, Auth client, storage, fixture records or mutation API.
export type ReadResource = 'offers' | 'jobs' | 'categories';
export type JobSummary = { id: string; status: string };
export type Category = { id: string; name: string };
export type ReadError = {
  kind: 'session' | 'forbidden' | 'unavailable' | 'offline' | 'timeout' | 'contract' | 'api';
  title: string;
  message: string;
  retryable: boolean;
};
export type ResourceState<T> = { state: 'idle' | 'loading' | 'ready' | 'error'; rows: T[]; error: ReadError | null };
export type ReadSnapshots = { offers: ResourceState<JobSummary>; jobs: ResourceState<JobSummary>; categories: ResourceState<Category> };
export type ExistingReader = (name: ReadResource, signal?: AbortSignal) => Promise<unknown>;
export class ReadContractError extends Error { constructor() { super('invalid_read_response'); } }
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const object = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
export function parseJobSummaries(value: unknown, resource: 'offers' | 'jobs'): JobSummary[] {
  if (!Array.isArray(value) || value.length > 50) throw new ReadContractError();
  const seen = new Set<string>();
  return value.map(row => {
    if (!object(row) || typeof row.id !== 'string' || !uuid.test(row.id) || seen.has(row.id.toLowerCase()) || typeof row.status !== 'string' || !(resource === 'offers' ? ['pending', 'broadcasting'] : ['assigned', 'in_progress']).includes(row.status)) throw new ReadContractError();
    seen.add(row.id.toLowerCase());
    // The current endpoints supply no human service label. Never retain an
    // uncontracted label, nested customer/address or financial payload here.
    return { id: row.id, status: row.status };
  });
}
export function parseCategories(value: unknown): Category[] {
  if (!Array.isArray(value) || value.length > 250) throw new ReadContractError();
  const seen = new Set<string>();
  return value.map(row => {
    if (!object(row) || typeof row.id !== 'string' || !/^[a-z][a-z0-9_]{0,63}$/.test(row.id) || seen.has(row.id) || typeof row.name !== 'string' || !row.name.trim() || row.name.length > 160) throw new ReadContractError();
    seen.add(row.id); return { id: row.id, name: row.name.trim() };
  });
}
export function verifiedTechnician(session: { state: string; role: string; account: { id: string; role: string; active: boolean } | null }): boolean {
  return session.state === 'ready' && session.role === 'technician' && session.account?.role === 'technician' && session.account.active === true && uuid.test(session.account.id);
}
export function readError(error: unknown): ReadError {
  const e = object(error) || error instanceof Error ? error as { status?: unknown; code?: unknown; name?: unknown; message?: unknown } : {};
  if (e.status === 401) return { kind: 'session', title: 'Oturum doğrulanamadı', message: 'Yeniden giriş yaparak devam edin. Önceki hesap verileri gösterilmiyor.', retryable: false };
  if (e.status === 403) return { kind: 'forbidden', title: 'Erişim izni yok', message: 'Bu hesap için veri erişimi reddedildi. Yetkili hesapla yeniden giriş yapabilirsiniz.', retryable: false };
  if (error instanceof ReadContractError || e.code === 'invalid_response') return { kind: 'contract', title: 'Veriler doğrulanamadı', message: 'Sunucu yanıtı beklenen veri sözleşmesine uygun değil. Liste gösterilmiyor.', retryable: true };
  if (e.status === 503) return { kind: 'unavailable', title: 'Güvenli bağlantı kullanılamıyor', message: 'Sunucu veya oturum doğrulama servisi şu anda kullanılamıyor. Bu sonuç boş liste değildir.', retryable: true };
  if (e.name === 'AbortError') return { kind: 'timeout', title: 'Bağlantı zaman aşımına uğradı', message: 'İstek tamamlanamadı. Bağlantınızı kontrol ederek yeniden deneyin.', retryable: true };
  if (typeof e.message === 'string' && /network request failed|failed to fetch|networkerror|internet.*offline/i.test(e.message)) return { kind: 'offline', title: 'İnternet bağlantısı kurulamadı', message: 'Bağlantınızı kontrol ederek yeniden deneyin. Önceki kayıtlar gösterilmiyor.', retryable: true };
  return { kind: 'api', title: 'Veriler yüklenemedi', message: 'İstek güvenli biçimde tamamlanamadı. Daha sonra yeniden deneyin.', retryable: true };
}
export function emptyReads(requested: readonly ReadResource[] = []): ReadSnapshots {
  const state = (key: ReadResource) => ({ state: requested.includes(key) ? 'loading' as const : 'idle' as const, rows: [], error: null });
  return { offers: state('offers'), jobs: state('jobs'), categories: state('categories') };
}
// A request lifecycle, not an API client: all I/O is the existing Session.read.
// The active flag is required even when a transport ignores AbortSignal.
export function startReads(read: ExistingReader, requested: readonly ReadResource[], emit: (value: ReadSnapshots) => void, rejectSession: () => void = () => {}): () => void {
  const abort = new AbortController();
  let active = true, value = emptyReads(requested);
  const publish = () => emit(value);
  publish();
  for (const key of [...new Set(requested)]) {
    void Promise.resolve().then(() => active ? read(key, abort.signal) : undefined).then(raw => {
      if (!active) return;
      const rows = key === 'categories' ? parseCategories(raw) : parseJobSummaries(raw, key);
      value = { ...value, [key]: { state: 'ready', rows, error: null } }; publish();
    }).catch(error => {
      if (!active) return;
      const failure = readError(error);
      if (failure.kind === 'session' || failure.kind === 'forbidden') {
        // Authorization failure closes the whole screen read cycle, including
        // previously resolved sibling requests. Never retain a partial account.
        active = false; abort.abort();
        value = emptyReads();
        for (const resource of requested) value = { ...value, [resource]: { state: 'error', rows: [], error: failure } };
        publish(); if (failure.kind === 'session') rejectSession();
      } else { value = { ...value, [key]: { state: 'error', rows: [], error: failure } }; publish(); }
    });
  }
  return () => { active = false; abort.abort(); };
}
export const summaryTitle = (row: JobSummary, resource: 'offers' | 'jobs') => `${resource === 'offers' ? 'İş teklifi' : 'Aktif iş'} · ${row.id.slice(0, 8)}`;
export const summaryStatus = (row: JobSummary) => ({ pending: 'Teklif bekliyor', broadcasting: 'Teklif dağıtımda', assigned: 'İş atandı', in_progress: 'Devam ediyor' }[row.status] ?? 'Durum doğrulanamadı');
export function visibleSummary(data: ReadSnapshots, resource: unknown, id: unknown): JobSummary | null {
  if ((resource !== 'offers' && resource !== 'jobs') || typeof id !== 'string' || data[resource].state !== 'ready') return null;
  return data[resource].rows.find(row => row.id === id) ?? null;
}
export function parseAvailability(value: unknown): { available: boolean; approved: boolean } {
  if (!value || typeof value !== 'object' || !('available' in value) ||
      !('approved' in value) || typeof value.available !== 'boolean' || typeof value.approved !== 'boolean')
    throw Error('invalid_availability');
  return { available: value.available, approved: value.approved };
}
