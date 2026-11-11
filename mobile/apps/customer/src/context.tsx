import React, { createContext, useContext, useEffect, useState } from 'react';
import { MobileSessionProvider, useSession } from '@hizmetpey/ui';
import { catalog, parseCategories, parseRequests, previewAllowed, previewRequests, type Category, type RequestItem } from './model';

type Data = { preview: boolean; state: 'loading' | 'anonymous' | 'ready'; enabled: boolean; error: string; loading: boolean;
  categories: Category[]; requests: RequestItem[]; login: (email: string, password: string) => Promise<void>; logout: () => Promise<void> };
const Context = createContext<Data | null>(null);
export function useCustomer() { const data = useContext(Context); if (!data) throw Error('missing_customer_context'); return data; }
function Connected({ children }: { children: React.ReactNode }) {
  const session = useSession();
  const [data, setData] = useState<{ owner: string | null; categories: Category[]; requests: RequestItem[] }>({ owner: null, categories: [], requests: [] });
  const [error, setError] = useState(''), [loading, setLoading] = useState(false);
  const owner = session.account?.id ?? null;
  useEffect(() => {
    const controller = new AbortController(); setData({ owner: null, categories: [], requests: [] }); setError('');
    if (session.state !== 'ready' || !owner) { setLoading(false); return () => controller.abort(); }
    setLoading(true);
    Promise.all([session.read('categories', controller.signal), session.read('requests', controller.signal)])
      .then(([categories, requests]) => { if (!controller.signal.aborted) setData({ owner, categories: parseCategories(categories), requests: parseRequests(requests) }); })
      .catch(() => { if (!controller.signal.aborted) setError('Hizmet bilgileri okunamadı. Bağlantınızı kontrol edin.'); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [owner, session.state]);
  // Never render the previous principal's rows, even for the frame before effect cleanup.
  const visible = data.owner === owner && session.state === 'ready';
  return <Context.Provider value={{ preview: false, state: session.state, enabled: session.enabled, error: session.error || error, loading,
    categories: visible ? data.categories : [], requests: visible ? data.requests : [], login: session.login, logout: session.logout }}>{children}</Context.Provider>;
}
export function CustomerProvider({ children }: { children: React.ReactNode }) {
  const preview = previewAllowed(__DEV__, process.env.EXPO_PUBLIC_CUSTOMER_UI_PREVIEW);
  if (preview) {
    // A visibly labelled offline gallery, NOT an authenticated session. No Auth provider is mounted.
    return <Context.Provider value={{ preview: true, state: 'anonymous', enabled: false, error: '', loading: false,
      categories: catalog.map(c => ({ ...c, available: c.id !== 'moving' })), requests: previewRequests(),
      login: async () => { throw Error('preview_no_auth'); }, logout: async () => {} }}>{children}</Context.Provider>;
  }
  return <MobileSessionProvider role="customer"><Connected>{children}</Connected></MobileSessionProvider>;
}
