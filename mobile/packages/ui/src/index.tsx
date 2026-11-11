import { mark } from './performance';
import React, { createContext, useContext, useEffect, useMemo, useState, useRef } from 'react';
import { AppState, View, Text, TextInput, Pressable, ActivityIndicator, FlatList, StyleSheet } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { Stack, Redirect, router } from 'expo-router';
import { createMobileAuth, isolation } from '@hizmetpey/auth';
import { createApi } from '@hizmetpey/api-client';
import { parseAccount, parseSummaries, type Role, type Account } from '@hizmetpey/contracts';
type State = 'loading' | 'anonymous' | 'ready';
type Context = {
    role: Role;
    state: State;
    account: Account | null;
    error: string;
    enabled: boolean;
    login: (e: string, p: string) => Promise<void>;
    logout: () => Promise<void>;
    read: (name: 'requests' | 'jobs' | 'offers' | 'categories', signal?: AbortSignal) => Promise<unknown>;
};
const Session = createContext<Context | null>(null);
function useSession() { const s = useContext(Session); if (!s)
    throw Error('Missing session'); return s; }
const messages: Record<string, string> = { session_verification_unavailable: 'Aktif oturum denetimi sunucuda henüz kurulmadı. Erişim güvenli biçimde durduruldu.', mobile_disabled: 'Mobil API bu ortamda henüz etkin değil.', account_unavailable: 'Bu uygulama için hesap yetkiniz bulunmuyor.', invalid_session: 'Oturum geçersiz. Yeniden giriş yapın.' };
function Provider({ role, children }: {
    role: Role;
    children: React.ReactNode;
}) {
    const auth = useMemo(() => createMobileAuth(role), [role]), gate = useMemo(() => isolation(), [role]);
    const [state, setState] = useState<State>('loading'), [account, setAccount] = useState<Account | null>(null), [error, setError] = useState('');
    const api = useMemo(() => { try {
        return createApi(process.env.EXPO_PUBLIC_API_URL ?? '', async () => { const r = await auth?.client.auth.getSession(); return r?.data.session?.access_token ?? null; });
    }
    catch {
        return null;
    } }, [auth]);
    const permitted = useRef(true), busy = useRef(false);
    const clear = () => { permitted.current = false; gate.invalidate(); setAccount(null); setState('anonymous'); };
    async function check() { if (!permitted.current)
        return; const valid = gate.ticket(); try {
        if (!auth || !api) {
            clear();
            return;
        }
        const r = await auth.client.auth.getSession();
        if (!r.data.session) {
            clear();
            return;
        }
        const a = parseAccount(await api.read('account'), role);
        if (valid()) {
            setAccount(a);
            setState('ready');
            setError('');
            if (AppState.currentState === 'active')
                auth.client.auth.startAutoRefresh();
        }
    }
    catch (e) {
        if (valid()) {
            clear();
            setError(messages[(e as {
                code?: string;
            }).code ?? ''] ?? 'Güvenli bağlantı kurulamadı. Daha sonra tekrar deneyin.');
            await auth?.clear().catch(() => { });
        }
    } }
    useEffect(() => { mark('shell-mounted'); void check(); const events = auth?.client.auth.onAuthStateChange(event => { if (event === 'SIGNED_OUT')
        clear();
    else if (event === 'TOKEN_REFRESHED')
        queueMicrotask(() => void check()); }); const app = AppState.addEventListener('change', value => { if (value === 'active' && permitted.current) {
        auth?.client.auth.startAutoRefresh();
        void check();
    }
    else
        auth?.client.auth.stopAutoRefresh(); }); if (AppState.currentState === 'active')
        auth?.client.auth.startAutoRefresh(); return () => { gate.invalidate(); events?.data.subscription.unsubscribe(); app.remove(); auth?.client.auth.stopAutoRefresh(); }; }, [auth, api]);
    async function login(email: string, password: string) { if (!auth || !api || busy.current)
        return; busy.current = true; clear(); permitted.current = true; setState('loading'); setError(''); const valid = gate.ticket(); try {
        const r = await auth.client.auth.signInWithPassword({ email, password });
        if (r.error)
            throw Error('login');
        if (valid())
            await check();
    }
    catch {
        if (valid()) {
            clear();
            setError('Giriş tamamlanamadı. E-posta doğrulamasını ve bilgilerinizi kontrol edin.');
        }
    }
    finally {
        busy.current = false;
    } }
    async function logout() { busy.current = true; clear(); setError(''); try {
        await auth?.clear();
    }
    catch {
        setError('Yerel oturum temizlendi; uzak oturum kapatma doğrulanamadı.');
    }
    finally {
        busy.current = false;
    } }
    const read: Context['read'] = async (name, signal) => { if (state !== 'ready' || !api)
        throw Error('unauthenticated'); const valid = gate.ticket(); const data = await api.read(name, signal); if (!valid())
        throw Error('stale_account'); return data; };
    return <Session.Provider value={{ role, state, account, error, enabled: !!auth && !!api, login, logout, read }}>{children}</Session.Provider>;
}
export function Root({ role }: {
    role: Role;
}) { return <SafeAreaProvider><Provider role={role}><Stack screenOptions={{ headerTitle: role === 'customer' ? 'HizmetPey' : 'HizmetPey Hizmet Veren' }}/></Provider></SafeAreaProvider>; }
function Screen({ children }: {
    children: React.ReactNode;
}) { return <SafeAreaView style={styles.screen}>{children}</SafeAreaView>; }
export function Loading() { return <View accessibilityRole="progressbar" accessibilityLabel="Yükleniyor"><ActivityIndicator /><Text>Yükleniyor…</Text></View>; }
export function Notice({ text }: {
    text: string;
}) { return <Text accessibilityRole="alert" style={styles.notice}>{text}</Text>; }
export function Empty() { return <Text>Henüz kayıt bulunmuyor.</Text>; }
function Button({ title, onPress, disabled = false }: {
    title: string;
    onPress: () => void;
    disabled?: boolean;
}) { return <Pressable accessibilityRole="button" accessibilityState={{ disabled }} disabled={disabled} onPress={onPress} style={[styles.button, disabled && { opacity: .5 }]}><Text style={{ color: 'white', fontWeight: '600' }}>{title}</Text></Pressable>; }
export function Welcome() { const s = useSession(); if (s.state === 'loading')
    return <Screen><Loading /></Screen>; if (s.state === 'ready')
    return <Redirect href="/(protected)/home"/>; return <Screen><Text style={styles.title}>{s.role === 'customer' ? 'HizmetPey — Müşteri' : 'HizmetPey Hizmet Veren'}</Text><Text>T113 teknik prototip. Nihai tasarım değildir. Hizmet ve ödeme işlemleri kapalıdır.</Text><Button title="Girişe geç" onPress={() => router.push('/login')}/></Screen>; }
export function Login() { const s = useSession(), [email, setEmail] = useState(''), [password, setPassword] = useState(''); if (s.state === 'ready')
    return <Redirect href="/(protected)/home"/>; return <Screen><Text style={styles.title}>TEST hesabı girişi</Text><TextInput accessibilityLabel="E-posta" placeholder="E-posta" autoCapitalize="none" keyboardType="email-address" autoComplete="email" value={email} onChangeText={setEmail} style={styles.input}/><TextInput accessibilityLabel="Şifre" placeholder="Şifre" secureTextEntry autoComplete="current-password" value={password} onChangeText={setPassword} style={styles.input}/>{!s.enabled && <Notice text="TEST bağlantı ayarları eksik. Uzak bağlantı başlatılmadı."/>}{s.error && <Notice text={s.error}/>}<Button title="Giriş yap" disabled={!s.enabled || s.state === 'loading' || !email || !password} onPress={() => { const p = password; setPassword(''); void s.login(email, p); }}/>{s.state === 'loading' && <Loading />}</Screen>; }
export function Protected() { const s = useSession(); if (s.state === 'loading')
    return <Loading />; return s.state === 'ready' ? <Stack screenOptions={{ headerShown: false }}/> : <Redirect href="/login"/>; }
export function Home(){
 const s=useSession();const [rows,setRows]=useState<Array<{id:string;status?:string;label?:string}>>([]);
 const [resource,setResource]=useState<'requests'|'jobs'|'offers'>(s.role==='customer'?'requests':'jobs');
 const [loading,setLoading]=useState(true),[error,setError]=useState('');const user=s.account?.id;
 useEffect(()=>{mark('home-mounted');setRows([]);setError('');setLoading(true);const abort=new AbortController();
  s.read(resource,abort.signal).then(x=>{if(!abort.signal.aborted)setRows(parseSummaries(x))}).catch(()=>{if(!abort.signal.aborted)setError('Özetler okunamadı.')}).finally(()=>{if(!abort.signal.aborted)setLoading(false)});
  return ()=>abort.abort();
 },[user,resource]);
 return <Screen><Text style={styles.title}>Teknik ana ekran</Text><Text>{s.role==='customer'?'Taleplerim':'İş özetlerim'}</Text>
 {s.role==='technician'&&<View style={{gap:8}}><Button title="Yeni teklifler" onPress={()=>setResource('offers')}/><Button title="Aktif işler" onPress={()=>setResource('jobs')}/></View>}
 {error&&<Notice text={error}/>}{loading?<Loading/>:<FlatList data={rows} keyExtractor={item=>item.id} initialNumToRender={8} windowSize={5} ListEmptyComponent={Empty} renderItem={({item})=><View style={styles.row}><Text>{item.id.slice(0,8)}</Text><Text>{item.label??item.status}</Text></View>}/>}
 <Button title="Güvenli çıkış" onPress={()=>void s.logout()}/></Screen>;
}
const styles = StyleSheet.create({ screen: { flex: 1, padding: 20, gap: 16, backgroundColor: '#F6F8FB' }, title: { fontSize: 24, fontWeight: '700', color: '#082B4C' }, input: { minHeight: 48, padding: 12, borderWidth: 1, borderColor: '#667085', borderRadius: 8 }, button: { minHeight: 48, padding: 14, borderRadius: 8, backgroundColor: '#9A4A22', alignItems: 'center', justifyContent: 'center' }, notice: { color: '#8B1A1A' }, row: { paddingVertical: 12, borderBottomWidth: 1, borderColor: '#CCC' } });
// Additive bridge for the customer presentation layer; technician exports and Auth behavior are unchanged.
export { Provider as MobileSessionProvider, useSession };
