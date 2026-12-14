import {fetch as nativeFetch} from 'expo/fetch';
import { mark } from './performance';
import React, { createContext, useContext, useEffect, useMemo, useState, useRef, useCallback } from 'react';
import { AppState, Platform, View, Text, TextInput, Pressable, ActivityIndicator, FlatList, StyleSheet } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { Stack, Redirect, router } from 'expo-router';
import { createMobileAuth, createPushInstallation, createPhoneContact, createRegistration, signInWithApple, signInWithGoogle, createPasswordRecovery, useAuthCallbackUrl, isolation } from '@hizmetpey/auth';
import { createApi,createRegistrationApi } from '@hizmetpey/api-client';
import { parseAccount, parseSummaries, type Role, type Account, type CustomerProfileWrite } from '@hizmetpey/contracts';
type State = 'loading' | 'anonymous' | 'ready';
type Context = {
    role: Role;
    state: State;
    account: Account | null;
    error: string;
    enabled: boolean;
    registrationCatalog:()=>Promise<unknown>;
    registrationPending:()=>boolean;
    registrationCompleted:()=>boolean;
    recoveryRequestAccepted:()=>boolean;
    beginRegistration:(input:{application:{email:string;[key:string]:unknown};password:string;acceptedTermsVersion:string;readPrivacyVersion:string})=>Promise<void>;
    completeRegistrationProfile:(input:{application:{email:string;[key:string]:unknown};acceptedTermsVersion:string;readPrivacyVersion:string})=>Promise<void>;
    verifyRegistration:(code:string)=>Promise<void>;
    resendRegistration:()=>Promise<void>;
    login: (e: string, p: string) => Promise<void>;
    logout: () => Promise<void>;
    googleLogin: () => Promise<void>;
    appleLogin: () => Promise<void>;
    requestPasswordRecovery: (email:string) => Promise<void>;
    completePasswordRecovery: (url:string) => Promise<void>;
    resetPassword: (password:string) => Promise<void>;
    recoveryAllowed: boolean;
    passwordChanged: boolean;
    sessionsRevoked: boolean;

    requestActions:(id:string,signal?:AbortSignal)=>Promise<unknown>;
    requestAction:(id:string,body:{action:'cancel'|'review'|'answer';version?:string;reason?:string;jobId?:string;reportVersion?:string;answer?:'yes'|'no';currentPassword:string},signal?:AbortSignal)=>Promise<unknown>;
    submitCase:(kind:'complaint'|'warranty',input:{requestId:string;description:string;idempotencyKey:string;file?:Blob;fileName?:string},signal?:AbortSignal)=>Promise<unknown>;
    casePage:(kind:'complaint'|'warranty',cursor:string|null,signal?:AbortSignal)=>Promise<unknown>;
    caseDetail:(kind:'complaint'|'warranty',id:string,signal?:AbortSignal)=>Promise<unknown>;
    caseInbox:(cursor:string|null,signal?:AbortSignal)=>Promise<unknown>;
    caseQuestion:(id:string,signal?:AbortSignal)=>Promise<unknown>;
    respondCaseQuestion:(id:string,body:{key:string;text:string},signal?:AbortSignal)=>Promise<unknown>;
    caseResponseStatus:(id:string,key:string,signal?:AbortSignal)=>Promise<unknown>;
    caseStatus:(kind:'complaint'|'warranty',key:string,signal?:AbortSignal)=>Promise<unknown>;
    removeAvatar:(password?:string,signal?:AbortSignal)=>Promise<unknown>;
    uploadAvatar:(file:Blob,name:string,password?:string,signal?:AbortSignal)=>Promise<unknown>;
    uploadDocument:(file:Blob,name:string,categoryId:string,password:string,signal?:AbortSignal)=>Promise<unknown>;
    createServiceRequest:(body:{conversationToken:string;requestedServiceMode:'immediate'|'scheduled';requestedServiceDate:string|null;acceptedTotalMinor:number;addressId:string},signal?:AbortSignal)=>Promise<unknown>;
    creationStatus:(conversationToken:string,signal?:AbortSignal)=>Promise<unknown>;
    nativeInteraction:<T>(operation:()=>Promise<T>)=>Promise<T>;
    configureService:(input:{category:'painting'|'cleaning'|'sofa_cleaning'|'carpet_cleaning';subtype:string;draft:Record<string,string>;counts:Record<string,number>},signal?:AbortSignal)=>Promise<unknown>;
    assessBoiler:(body:{message:string;history:{role:'user'|'assistant';content:string}[];conversationToken:string|null;turnId:string},signal?:AbortSignal)=>Promise<unknown>;
    readDocument:(id:string,signal?:AbortSignal)=>Promise<unknown>;
    readRequest:(id:string,signal?:AbortSignal)=>Promise<unknown>;
    declineOffer:(id:string,signal?:AbortSignal)=>Promise<unknown>;
    registerPushInstallation:()=>Promise<{registered:boolean;expiresAt:string;deliveryConfirmed:boolean}>;
    renewPushInstallation:()=>Promise<{renewed:boolean}>;
    revokePushInstallation:()=>Promise<{revoked:boolean}>;
    readSecurityStatus:(signal?:AbortSignal)=>Promise<unknown>;
    readPhoneContact:(signal?:AbortSignal)=>Promise<unknown>;
    beginPhoneContact:(phone:string,password:string,signal?:AbortSignal)=>Promise<{phase:'otp_required';phone:string;expiresAt:string}|{phase:'saved';phone:string;profileSaved:true}>;
    verifyPhoneContact:(code:string,signal?:AbortSignal)=>Promise<{phone:string;profileSaved:true}>;
    reconcilePhoneContact:(signal?:AbortSignal)=>Promise<{phone:string;profileSaved:true}>;
    pendingPhoneContact:()=>{phone:string;expiresAt:string}|null;
    cancelPhoneContact:()=>void;
    contactRevision:number;
    readOffer:(id:string,signal?:AbortSignal)=>Promise<unknown>;
    technicianCommand:(command:'accept'|'appointment'|'start'|'complete',id:string,body?:{startsAt?:string;finalAmount?:string;reason?:string},signal?:AbortSignal)=>Promise<unknown>;
    readJob: (id:string,signal?:AbortSignal) => Promise<unknown>;
    setNotificationRead:(id:string,read:boolean,signal?:AbortSignal)=>Promise<unknown>;
    rating:(id:string,body?:unknown,signal?:AbortSignal)=>Promise<unknown>;
    supportStatus:(key:string,signal?:AbortSignal)=>Promise<unknown>;
    supportMessages:(body?:unknown,signal?:AbortSignal)=>Promise<unknown>;
    notificationPreferences:(body?:unknown,signal?:AbortSignal)=>Promise<unknown>;
    serviceAttachments:(scope:'requests'|'jobs',id:string,signal?:AbortSignal)=>Promise<unknown>;
    serviceAttachmentStatus:(scope:'requests'|'jobs',id:string,key:string,signal?:AbortSignal)=>Promise<unknown>;
    serviceAttachmentUrl:(scope:'requests'|'jobs',id:string,attachmentId:string,signal?:AbortSignal)=>Promise<unknown>;
    uploadServiceAttachment:(scope:'requests'|'jobs',id:string,input:{key:string;purpose:'request_attachment'|'before_photo'|'after_photo';file:Blob;name:string},signal?:AbortSignal)=>Promise<unknown>;
    jobUpdates:(id:string,body?:unknown,signal?:AbortSignal)=>Promise<unknown>;
    requestDelays:(id:string,signal?:AbortSignal)=>Promise<unknown>;
    requestHistory:(cursor:string|null,signal?:AbortSignal)=>Promise<unknown>;
    readNotification:(id:string,signal?:AbortSignal)=>Promise<unknown>;
    appointmentHistory:(cursor:string|null,signal?:AbortSignal)=>Promise<unknown>;
    paintingColors:(query:string,signal?:AbortSignal)=>Promise<unknown>;
    funding:(id:string,body?:{costId:string;approvalVersion?:number;currentPassword:string},signal?:AbortSignal)=>Promise<unknown>;
    providerSandboxPayment:(id:string,body?:{action:'authorize'|'reconcile';preset?:'success'|'decline';currentPassword:string},signal?:AbortSignal)=>Promise<unknown>;
    sandboxPayment:(id:string,body?:{approve:boolean;currentPassword:string},signal?:AbortSignal)=>Promise<unknown>;
    paymentHistory:(cursor:string|null,signal?:AbortSignal)=>Promise<unknown>;
    notificationHistory:(cursor:string|null,signal?:AbortSignal)=>Promise<unknown>;
    jobHistory:(cursor:string|null,signal?:AbortSignal)=>Promise<unknown>;
    financialReadiness:(signal?:AbortSignal)=>Promise<unknown>;
    correctionHistory:(cursor:string|null,signal?:AbortSignal)=>Promise<unknown>;
    corrections:(body?:unknown,signal?:AbortSignal)=>Promise<unknown>;
    additionalCosts:(id:string,body?:unknown,signal?:AbortSignal)=>Promise<unknown>;
    technicianCancellation:(id:string,body?:unknown,signal?:AbortSignal)=>Promise<unknown>;
    categoryAssignments:(body?:unknown,signal?:AbortSignal)=>Promise<unknown>;
    technicianProfile:(body?:unknown,signal?:AbortSignal)=>Promise<unknown>;
    updateCustomerProfile:(body:CustomerProfileWrite,signal?:AbortSignal)=>Promise<unknown>;
    setAvailability: (available: boolean, signal?: AbortSignal) => Promise<unknown>;
    read: (name: 'requests' | 'jobs' | 'offers' | 'categories' | 'availability' | 'profile' | 'addresses' | 'locations' | 'appointments' | 'cases' | 'notifications' | 'payments', signal?: AbortSignal) => Promise<unknown>;
};
const Session = createContext<Context | null>(null);
function useSession() { const s = useContext(Session); if (!s)
    throw Error('Missing session'); return s; }
// Inactive presentation hooks may render without Auth. Active callers still require it.
export function useSessionWhen(active:boolean){const session=useContext(Session);if(active&&!session)throw Error('Missing session');return session;}


const messages: Record<string, string> = {
 session_verification_unavailable: 'Oturum doğrulama hizmetine ulaşılamıyor. Daha sonra yeniden deneyin.',
 mobile_disabled: 'Mobil API bu ortamda henüz etkin değil.', account_unavailable: 'Bu uygulama için hesap yetkiniz bulunmuyor.',
 account_incomplete: 'Hesabınızın doğrulama işlemleri tamamlanmalı.', invalid_session: 'Oturum geçersiz. Yeniden giriş yapın.', session_revoked: 'Oturum sona erdi. Yeniden giriş yapın.'
};
function Provider({ role, children }: { role: Role; children: React.ReactNode }) {
 const auth = useMemo(() => createMobileAuth(role), [role]), gate = useMemo(() => isolation(), [role]);
 const [nativeLock,setNativeLock]=useState(false),nativeBlock=useRef(false);
 const [state, setState] = useState<State>('loading'), [account, setAccount] = useState<Account | null>(null), [error, setError] = useState('');
 // Refs invalidate access before React commits the next render.
 const current = useRef<Account | null>(null), busy = useRef(false), mounted = useRef(true);
 const api = useMemo(() => { try { return createApi(process.env.EXPO_PUBLIC_API_URL ?? '', async () => {
  const result = await auth?.client.auth.getSession();
  if(result?.error || current.current && result?.data.session?.user.id !== current.current.id) return null;
  return result?.data.session?.access_token ?? null;
 },fetch,10000,nativeFetch); } catch { return null; } }, [auth]);
 const pushFlow=useMemo(()=>auth&&api?createPushInstallation(role,auth.client,async(action,body,signal)=>{const owner=current.current?.id;if(!owner)throw Error('unauthenticated');const ticket=gate.ticket();return api.pushInstallation(action,body,signal,()=>ticket()&&current.current?.id===owner)},{platform:()=>Platform.OS,loadSDK:()=>import('expo-notifications')}):null,[auth,api,gate,role]);
 const phoneFlow=useMemo(()=>auth&&api?createPhoneContact(auth.client,async(action,body,signal)=>{const owner=current.current?.id;if(!owner)throw Error('unauthenticated');const ticket=gate.ticket();return api.phoneContact(action,body,signal,()=>ticket()&&current.current?.id===owner)}):null,[auth,api,gate]);
 useEffect(()=>()=>phoneFlow?.invalidate(),[phoneFlow]);
 const [contactRevision,setContactRevision]=useState(0);
 const registration=useMemo(()=>{try{return auth?createRegistration(auth.client,createRegistrationApi(process.env.EXPO_PUBLIC_API_URL??'')):null}catch{return null}},[auth]);
 useEffect(()=>()=>registration?.invalidate(),[registration]);
 const registrationCatalog=useCallback(async()=>{if(!registration)throw Error('registration_unavailable');return registration.catalog()},[registration]);
 const [recoveryAllowed,renderRecoveryAllowed]=useState(false),[passwordChanged,setPasswordChanged]=useState(false),[sessionsRevoked,setSessionsRevoked]=useState(false);
 const recoveryActive=useRef(false);
 const setRecoveryAllowed=useCallback((allowed:boolean)=>{recoveryActive.current=allowed;renderRecoveryAllowed(allowed)},[]);
 const recovery=useMemo(()=>auth&&api?createPasswordRecovery(auth.client,role,async id=>{
  const verified=parseAccount(await api.read('account'),role);if(verified.id!==id)throw Error('principal_mismatch');
 }):null,[auth,api,role]);
 const clear = useCallback(() => { gate.invalidate(); current.current = null; auth?.client.auth.stopAutoRefresh();
  if (mounted.current) { setAccount(null); setState('anonymous'); }
 }, [auth, gate]);
 const check = useCallback(async () => { const valid = gate.ticket(); try {
  if (!auth || !api) { clear(); return; }
  if(recoveryActive.current){clear();return;}
  const result = await auth.client.auth.getSession(); if (!valid() || !mounted.current) return;
  if (result.error || !result.data.session) { clear(); return; }
  const next = parseAccount(await api.read('account'), role);
  if (next.id !== result.data.session.user.id) throw Error('principal_mismatch');
  if (valid() && mounted.current) { current.current = next; setAccount(next); setState('ready'); setError('');
   if (AppState.currentState === 'active') auth.client.auth.startAutoRefresh(); }
 } catch (failure) { if (valid() && mounted.current) { clear(); setError(messages[(failure as {code?: string}).code ?? ''] ?? 'Güvenli bağlantı kurulamadı. Daha sonra tekrar deneyin.'); }
 // Outages fail closed without erasing credentials or racing a new login with remote logout.
 } }, [auth, api, gate, role, clear]);
 useEffect(() => { mounted.current = true; mark('shell-mounted'); void check();
  const events = auth?.client.auth.onAuthStateChange(event => {
   if (event === 'SIGNED_OUT') { registration?.invalidate();phoneFlow?.invalidate();recovery?.invalidate();setRecoveryAllowed(false);clear(); }
   else if (!busy.current && ['SIGNED_IN', 'TOKEN_REFRESHED', 'USER_UPDATED'].includes(event)) {
    if(event==='SIGNED_IN'){registration?.invalidate();phoneFlow?.invalidate();recovery?.invalidate();setRecoveryAllowed(false);setPasswordChanged(false);setSessionsRevoked(false);}
    clear();setState('loading'); queueMicrotask(() => { if (mounted.current) void check(); }); }
  });
  const app = AppState.addEventListener('change', value => { if (value === 'active' && !busy.current) { clear();setState('loading'); void check(); }
   else auth?.client.auth.stopAutoRefresh(); });
  return () => { mounted.current = false; gate.invalidate(); current.current = null; events?.data.subscription.unsubscribe(); app.remove(); auth?.client.auth.stopAutoRefresh(); };
 }, [auth, check, clear, gate, recovery,phoneFlow,registration]);
 const login = useCallback(async (email: string, password: string) => { if (!auth || !api || busy.current) return;
  busy.current = true; phoneFlow?.invalidate();registration?.invalidate();recovery?.invalidate();setRecoveryAllowed(false);setPasswordChanged(false);setSessionsRevoked(false);clear(); setState('loading'); setError(''); const valid = gate.ticket();
  try { const result = await auth.client.auth.signInWithPassword({ email: email.trim(), password }); if (result.error) throw Error('login');
   if (valid() && mounted.current) await check();
  } catch { if (valid() && mounted.current) { clear(); setError('Giriş tamamlanamadı. E-posta doğrulamasını ve bilgilerinizi kontrol edin.'); } }
  finally { busy.current = false; }
 }, [auth, api, gate, check, clear,recovery,registration,phoneFlow]);
 const registrationCompleted=useCallback(()=>{const id=registration?.completedUser();return !!id&&(!current.current||current.current.id===id)},[registration]);
 const recoveryRequestAccepted=useCallback(()=>!!recovery?.requestAccepted(),[recovery]);
 const registrationPending=useCallback(()=>!!registration?.hasPending()&&!current.current,[registration]);
 const beginRegistration=useCallback<Context['beginRegistration']>(async input=>{if(!registration||busy.current||current.current)throw Error('registration_unavailable');busy.current=true;phoneFlow?.invalidate();clear();const ticket=gate.ticket();try{await registration.begin(input,()=>ticket()&&mounted.current)}finally{busy.current=false}},[registration,clear,gate,phoneFlow]);
 const completeRegistrationProfile=useCallback<Context['completeRegistrationProfile']>(async input=>{if(!registration||busy.current||current.current)throw Error('registration_unavailable');busy.current=true;phoneFlow?.invalidate();recovery?.invalidate();setRecoveryAllowed(false);clear();const ticket=gate.ticket();try{await registration.completeProfile(input,()=>ticket()&&mounted.current);if(ticket()&&mounted.current)await check()}finally{busy.current=false}},[registration,recovery,clear,gate,check,phoneFlow]);
 const resendRegistration=useCallback<Context['resendRegistration']>(async()=>{if(!registration||busy.current||current.current)throw Error('registration_unavailable');busy.current=true;const ticket=gate.ticket();try{await registration.resend(()=>ticket()&&mounted.current)}finally{busy.current=false}},[registration,gate]);
 const verifyRegistration=useCallback<Context['verifyRegistration']>(async code=>{if(!registration||busy.current||current.current)throw Error('registration_unavailable');busy.current=true;recovery?.invalidate();setRecoveryAllowed(false);clear();const ticket=gate.ticket();try{await registration.verify(code,()=>ticket()&&mounted.current);if(ticket()&&mounted.current)await check()}finally{busy.current=false}},[registration,recovery,clear,gate,check]);
 const requestPasswordRecovery=useCallback<Context['requestPasswordRecovery']>(async email=>{
  if(!recovery||busy.current)throw Error('recovery_unavailable');await recovery.request(email);
 },[recovery]);
 const completePasswordRecovery=useCallback<Context['completePasswordRecovery']>(async url=>{
  if(!recovery||busy.current)throw Error('recovery_unavailable');busy.current=true;phoneFlow?.invalidate();clear();setPasswordChanged(false);
  try{await recovery.complete(url);setRecoveryAllowed(true);}catch(failure){recovery.invalidate();setRecoveryAllowed(false);throw failure;}finally{busy.current=false;}
 },[recovery,clear,phoneFlow]);
 const resetPassword=useCallback<Context['resetPassword']>(async password=>{
  if(!recovery||!recoveryAllowed||busy.current)throw Error('invalid_recovery');busy.current=true;phoneFlow?.invalidate();
  try{const result=await recovery.reset(password);setPasswordChanged(result.changed);setSessionsRevoked(result.sessionsRevoked);}
  finally{recovery.invalidate();setRecoveryAllowed(false);clear();await auth?.clear().catch(()=>{});busy.current=false;}
 },[recovery,recoveryAllowed,clear,auth,phoneFlow]);
 const googleLogin = useCallback(async () => {
  if (!auth || !api || busy.current) return;
  busy.current = true;phoneFlow?.invalidate();registration?.invalidate();recovery?.invalidate();setRecoveryAllowed(false);setPasswordChanged(false);setSessionsRevoked(false);clear(); setState('loading'); setError(''); const valid = gate.ticket();
  try { const result = await signInWithGoogle(auth.client, role,()=>valid()&&mounted.current);
   if (valid() && mounted.current) { if (result==='exchanged') await check(); else clear(); }
  } catch (failure) { if (valid() && mounted.current) { clear(); setError(failure instanceof Error && failure.message==='google_auth_not_configured' ? 'Google ile giriş için sağlayıcı ve mobil dönüş adresi yapılandırması bekleniyor.' : 'Google ile giriş tamamlanamadı. Yeniden deneyin.'); } }
  finally { busy.current = false; }
 }, [auth,api,role,clear,gate,check,recovery,registration,phoneFlow]);
 const appleLogin=useCallback(async()=>{
  if(!auth||!api||busy.current)return;busy.current=true;phoneFlow?.invalidate();registration?.invalidate();recovery?.invalidate();setRecoveryAllowed(false);setPasswordChanged(false);setSessionsRevoked(false);clear();setState('loading');setError('');const valid=gate.ticket();
  try{const result=await signInWithApple(auth.client,()=>valid()&&mounted.current);if(valid()&&mounted.current){if(result==='exchanged')await check();else clear()}}
  catch(failure){if(valid()&&mounted.current){clear();setError(failure instanceof Error&&['apple_auth_not_configured','apple_auth_unavailable'].includes(failure.message)?'Apple ile giriş için iOS cihazı ve onaylı sağlayıcı/native yapılandırması gerekiyor.':'Apple ile giriş tamamlanamadı. Yeniden deneyin.')}}
  finally{busy.current=false}
 },[auth,api,clear,gate,check,recovery,registration,phoneFlow]);
 const logout = useCallback(async () => {
  const owner=account?.id;if(owner&&current.current?.id!==owner)throw Error('stale_account');if(busy.current)return;busy.current=true;nativeBlock.current=true;setNativeLock(true);let pushWarning=false;
  try{if(owner&&pushFlow){const ticket=gate.ticket();try{await pushFlow.revoke(owner,()=>ticket()&&mounted.current&&current.current?.id===owner)}catch{pushWarning=true}}
   registration?.invalidate();phoneFlow?.invalidate();recovery?.invalidate();setRecoveryAllowed(false);setPasswordChanged(false);setSessionsRevoked(false);clear();setError('');
   try{await auth?.clear()}catch{if(mounted.current)setError('Yerel oturum temizlendi; uzak oturum kapatma doğrulanamadı.')}
   if(pushWarning&&mounted.current)setError('Yerel oturum kapatıldı; cihaz bildirim kaydının sunucuda iptali doğrulanamadı. Kayıt iptal edilmiş sayılmaz.');
  }finally{busy.current=false;nativeBlock.current=false;if(mounted.current)setNativeLock(false)}
 },[auth,clear,recovery,account?.id,phoneFlow,pushFlow,gate,registration]);
 const actionGuard=useCallback((requiredRole?:Role)=>{
  if(nativeBlock.current)throw Error('session_verification_pending');
  const expectedId=account?.id;
  if(!expectedId||current.current?.id!==expectedId||requiredRole&&current.current.role!==requiredRole)throw Error('unauthenticated');
  const ticket=gate.ticket();return ()=>ticket()&&current.current?.id===expectedId;
 },[account?.id,gate]);
 const readSecurityStatus=useCallback<Context['readSecurityStatus']>(async signal=>{if(!api)throw Error('unauthenticated');const valid=actionGuard();try{return await api.readSecurityStatus(signal,valid)}catch(error){if(valid()&&(error as {status?:number}).status===401)clear();throw error}},[api,actionGuard,clear]);
 const readPhoneContact=useCallback<Context['readPhoneContact']>(async signal=>{if(!api)throw Error('unauthenticated');const valid=actionGuard();try{return await api.readPhoneContact(signal,valid)}catch(error){if(valid()&&(error as {status?:number}).status===401)clear();throw error}},[api,actionGuard,clear]);
 const runPhone=useCallback(async<T,>(operation:(owner:string,valid:()=>boolean)=>Promise<T>):Promise<T>=>{
  const owner=current.current?.id;if(!auth||!api||!phoneFlow||!owner||busy.current||nativeBlock.current)throw Error('phone_contact_unavailable');const valid=actionGuard(role);busy.current=true;nativeBlock.current=true;setNativeLock(true);auth.client.auth.stopAutoRefresh();
  try{const outcome=await operation(owner,()=>valid()&&mounted.current).then(value=>({ok:true as const,value}),error=>({ok:false as const,error}));
   const session=await auth.client.auth.getSession().catch(()=>null);if(session?.data.session?.user.id&&session.data.session.user.id!==owner){phoneFlow.invalidate();clear();await auth.clear().catch(()=>{});}
   if(!mounted.current)throw Error('stale_account');await check();if(!mounted.current||current.current?.id!==owner)throw Error('phone_contact_reverification_failed');if(!outcome.ok)throw outcome.error;
   if(outcome.value&&typeof outcome.value==='object'&&'profileSaved'in outcome.value&&outcome.value.profileSaved===true)setContactRevision(old=>old+1);return outcome.value;
  }finally{busy.current=false;nativeBlock.current=false;if(mounted.current)setNativeLock(false)}
 },[auth,api,phoneFlow,actionGuard,role,clear,check]);
 const beginPhoneContact=useCallback<Context['beginPhoneContact']>((phone,password,signal)=>runPhone((owner,valid)=>phoneFlow!.begin(owner,phone,password,valid,signal)),[runPhone,phoneFlow]);
 const verifyPhoneContact=useCallback<Context['verifyPhoneContact']>((code,signal)=>runPhone((owner,valid)=>phoneFlow!.verify(owner,code,valid,signal)),[runPhone,phoneFlow]);
 const reconcilePhoneContact=useCallback<Context['reconcilePhoneContact']>((signal)=>runPhone((owner,valid)=>phoneFlow!.reconcile(owner,valid,signal)),[runPhone,phoneFlow]);
 const pendingPhoneContact=useCallback<Context['pendingPhoneContact']>(()=>current.current&&current.current.id===account?.id?phoneFlow?.pending(current.current.id)??null:null,[phoneFlow,account?.id]);
 const cancelPhoneContact=useCallback(()=>{if(busy.current||nativeBlock.current)throw Error('phone_contact_unavailable');actionGuard(role);phoneFlow?.invalidate()},[actionGuard,role,phoneFlow]);
 const nativeInteraction=useCallback(async<T,>(operation:()=>Promise<T>):Promise<T>=>{
  const expected=account?.id;if(!auth||!api||!expected||current.current?.id!==expected||busy.current||nativeBlock.current)throw Error('native_interaction_unavailable');
  busy.current=true;nativeBlock.current=true;setNativeLock(true);
  try{const outcome=await Promise.resolve().then(operation).then(value=>({ok:true as const,value}),error=>({ok:false as const,error}));
   if(!mounted.current)throw Error('stale_account');await check();
   if(!mounted.current||current.current?.id!==expected)throw Error('native_reverification_failed');
   if(!outcome.ok)throw outcome.error;return outcome.value;
  }finally{nativeBlock.current=false;busy.current=false;if(mounted.current)setNativeLock(false)}
 },[account?.id,auth,api,gate,check]);
 const read = useCallback<Context['read']>(async (name, signal) => {
  if(!api)throw Error('unauthenticated');const valid=actionGuard();
  try { const result = await api.read(name, signal,valid); if (!valid()) throw Error('stale_account'); return result; }
  catch (failure) { const status = (failure as {status?: number}).status, code = (failure as {code?: string}).code;
   if (valid() && (status === 401 || status === 403 || code === 'session_verification_unavailable')) clear(); throw failure; }
 }, [api, gate, clear,actionGuard]);
 const readJob = useCallback<Context['readJob']>(async (id,signal) => {
  if(!api)throw Error('unauthenticated');const valid=actionGuard('technician');
  try{const result=await api.readJob(id,signal,valid);if(!valid())throw Error('stale_account');return result}
  catch(failure){if(valid()&&(failure as {status?:number}).status===401)clear();throw failure;}
 },[api,gate,clear,actionGuard]);
 const registerPushInstallation=useCallback<Context['registerPushInstallation']>(async()=>{const owner=account?.id;if(!owner||!pushFlow)throw Error('unauthenticated');const valid=actionGuard(role);return nativeInteraction(()=>pushFlow.register(owner,valid))},[account?.id,pushFlow,actionGuard,role,nativeInteraction]);
 const renewPushInstallation=useCallback<Context['renewPushInstallation']>(async()=>{const owner=account?.id;if(!owner||!pushFlow)throw Error('unauthenticated');const valid=actionGuard(role);return nativeInteraction(()=>pushFlow.renew(owner,valid))},[account?.id,pushFlow,actionGuard,role,nativeInteraction]);
 const revokePushInstallation=useCallback<Context['revokePushInstallation']>(async()=>{const owner=account?.id;if(!owner||!pushFlow)throw Error('unauthenticated');const valid=actionGuard(role);return nativeInteraction(()=>pushFlow.revoke(owner,valid))},[account?.id,pushFlow,actionGuard,role,nativeInteraction]);
 const requestActions=useCallback<Context['requestActions']>(async(id,signal)=>{
  if(!api)throw Error('unauthenticated');const valid=actionGuard('customer');try{const result=await api.requestActions(id,signal,valid);if(!valid())throw Error('stale_account');return result}catch(error){if(valid()&&(error as {status?:number}).status===401)clear();throw error}
 },[api,actionGuard,clear]);
 const requestAction=useCallback<Context['requestAction']>(async(id,body,signal)=>{
  if(!api)throw Error('unauthenticated');const valid=actionGuard('customer');try{const result=await api.requestAction(id,body,signal,valid);if(!valid())throw Error('stale_account');return result}catch(error){if(valid()&&(error as {status?:number}).status===401)clear();throw error}
 },[api,actionGuard,clear]);
 const submitCase=useCallback<Context['submitCase']>(async(kind,input,signal)=>{
  if(!api)throw Error('unauthenticated');const valid=actionGuard(kind==='warranty'?'customer':undefined);
  try{const result=await api.submitCase(kind,input,signal,valid);if(!valid())throw Error('stale_account');return result}catch(error){if(valid()&&(error as {status?:number}).status===401)clear();throw error}
 },[api,actionGuard,clear]);
 const caseStatus=useCallback<Context['caseStatus']>(async(kind,key,signal)=>{
  if(!api)throw Error('unauthenticated');const valid=actionGuard(kind==='warranty'?'customer':undefined);
  try{const result=await api.caseStatus(kind,key,signal,valid);if(!valid())throw Error('stale_account');return result}catch(error){if(valid()&&(error as {status?:number}).status===401)clear();throw error}
 },[api,actionGuard,clear]);
 const removeAvatar=useCallback<Context['removeAvatar']>(async(password,signal)=>{if(!api)throw Error('unauthenticated');const valid=actionGuard();try{const result=await api.removeAvatar(role==='technician'?password:undefined,signal,valid);if(!valid())throw Error('stale_account');return result}catch(error){if(valid()&&(error as {status?:number}).status===401)clear();throw error}},[api,actionGuard,clear,role]);
 const uploadAvatar=useCallback<Context['uploadAvatar']>(async(file,name,password,signal)=>{
  if(!api)throw Error('unauthenticated');const valid=actionGuard();
  try{const result=await api.uploadAvatar(file,name,role==='technician'?password:undefined,signal,valid);if(!valid())throw Error('stale_account');return result}
  catch(failure){if(valid()&&(failure as {status?:number}).status===401)clear();throw failure}
 },[api,role,actionGuard,clear]);
 const uploadDocument=useCallback<Context['uploadDocument']>(async(file,name,categoryId,password,signal)=>{
  if(!api)throw Error('unauthenticated');const valid=actionGuard('technician');
  try{const result=await api.uploadDocument(file,name,categoryId,password,signal,valid);if(!valid())throw Error('stale_account');return result}
  catch(failure){if(valid()&&(failure as {status?:number}).status===401)clear();throw failure}
 },[api,actionGuard,clear]);
 const createServiceRequest=useCallback<Context['createServiceRequest']>(async(body,signal)=>{
  if(!api)throw Error('unauthenticated');const valid=actionGuard('customer');try{const result=await api.createServiceRequest(body,signal,valid);if(!valid())throw Error('stale_account');return result}catch(error){if(valid()&&(error as {status?:number}).status===401)clear();throw error}
 },[api,actionGuard,clear]);
 const creationStatus=useCallback<Context['creationStatus']>(async(token,signal)=>{
  if(!api)throw Error('unauthenticated');const valid=actionGuard('customer');try{const result=await api.creationStatus(token,signal,valid);if(!valid())throw Error('stale_account');return result}catch(error){if(valid()&&(error as {status?:number}).status===401)clear();throw error}
 },[api,actionGuard,clear]);
 const configureService=useCallback<Context['configureService']>(async(input,signal)=>{
  if(!api)throw Error('unauthenticated');const valid=actionGuard('customer');try{const result=await api.configureService(input,signal,valid);if(!valid())throw Error('stale_account');return result}catch(error){if(valid()&&(error as {status?:number}).status===401)clear();throw error}
 },[api,actionGuard,clear]);
 const assessBoiler=useCallback<Context['assessBoiler']>(async(body,signal)=>{
  if(!api)throw Error('unauthenticated');const valid=actionGuard('customer');
  try{const result=await api.assessBoiler(body,signal,valid);if(!valid())throw Error('stale_account');return result}
  catch(failure){if(valid()&&[401,403].includes((failure as {status?:number}).status??0))clear();throw failure;}
 },[api,gate,clear,actionGuard]);
 const readDocument=useCallback<Context['readDocument']>(async(id,signal)=>{
  if(!api)throw Error('unauthenticated');const valid=actionGuard('technician');
  try{const result=await api.readDocument(id,signal,valid);if(!valid())throw Error('stale_account');return result}
  catch(failure){if(valid()&&(failure as {status?:number}).status===401)clear();throw failure;}
 },[api,gate,clear,actionGuard]);
 const readRequest=useCallback<Context['readRequest']>(async(id,signal)=>{
  if(!api)throw Error('unauthenticated');const valid=actionGuard('customer');
  try{const result=await api.readRequest(id,signal,valid);if(!valid())throw Error('stale_account');return result}
  catch(failure){if(valid()&&(failure as {status?:number}).status===401)clear();throw failure;}
 },[api,gate,clear,actionGuard]);
 const readOffer=useCallback<Context['readOffer']>(async(id,signal)=>{
  if(!api)throw Error('unauthenticated');const valid=actionGuard('technician');
  try{const result=await api.readOffer(id,signal,valid);if(!valid())throw Error('stale_account');return result}
  catch(failure){if(valid()&&(failure as {status?:number}).status===401)clear();throw failure;}
 },[api,gate,clear,actionGuard]);
 const technicianCommand=useCallback<Context['technicianCommand']>(async(command,id,body,signal)=>{
  if(!api)throw Error('unauthenticated');const valid=actionGuard('technician');
  try{const result=await api.technicianCommand(command,id,body,signal,valid);if(!valid())throw Error('stale_account');return result}
  catch(failure){if(valid()&&[401,403].includes((failure as {status?:number}).status??0))clear();throw failure;}
 },[api,gate,clear,actionGuard]);
 const setNotificationRead=useCallback<Context['setNotificationRead']>(async(id,read,signal)=>{if(!api)throw Error('unauthenticated');const valid=actionGuard();try{const result=await api.setNotificationRead(id,read,signal,valid);if(!valid())throw Error('stale_account');return result}catch(error){if(valid()&&(error as {status?:number}).status===401)clear();throw error}},[api,actionGuard,clear]);
 const rating=useCallback<Context['rating']>(async(id,body,signal)=>{if(!api)throw Error('unauthenticated');const valid=actionGuard('customer');try{const result=await api.rating(id,body,signal,valid);if(!valid())throw Error('stale_account');return result}catch(error){if(valid()&&(error as {status?:number}).status===401)clear();throw error}},[api,actionGuard,clear]);
 const supportStatus=useCallback<Context['supportStatus']>(async(key,signal)=>{if(!api)throw Error('unauthenticated');const valid=actionGuard();try{const result=await api.supportStatus(key,signal,valid);if(!valid())throw Error('stale_account');return result}catch(error){if(valid()&&(error as {status?:number}).status===401)clear();throw error}},[api,actionGuard,clear]);
 const supportMessages=useCallback<Context['supportMessages']>(async(body,signal)=>{if(!api)throw Error('unauthenticated');const valid=actionGuard();try{const result=await api.supportMessages(body,signal,valid);if(!valid())throw Error('stale_account');return result}catch(error){if(valid()&&(error as {status?:number}).status===401)clear();throw error}},[api,actionGuard,clear]);
 const notificationPreferences=useCallback<Context['notificationPreferences']>(async(body,signal)=>{if(!api)throw Error('unauthenticated');const valid=actionGuard();try{const result=await api.notificationPreferences(body,signal,valid);if(!valid())throw Error('stale_account');return result}catch(error){if(valid()&&(error as {status?:number}).status===401)clear();throw error}},[api,actionGuard,clear]);
 const serviceAttachments=useCallback<Context['serviceAttachments']>(async(scope,id,signal)=>{if(!api)throw Error('unauthenticated');const valid=actionGuard(scope==='jobs'?'technician':'customer');try{const result=await api.serviceAttachments(scope,id,signal,valid);if(!valid())throw Error('stale_account');return result}catch(error){if(valid()&&(error as {status?:number}).status===401)clear();throw error}},[api,actionGuard,clear]);
 const serviceAttachmentStatus=useCallback<Context['serviceAttachmentStatus']>(async(scope,id,key,signal)=>{if(!api)throw Error('unauthenticated');const valid=actionGuard(scope==='jobs'?'technician':'customer');try{const result=await api.serviceAttachmentStatus(scope,id,key,signal,valid);if(!valid())throw Error('stale_account');return result}catch(error){if(valid()&&(error as {status?:number}).status===401)clear();throw error}},[api,actionGuard,clear]);
 const serviceAttachmentUrl=useCallback<Context['serviceAttachmentUrl']>(async(scope,id,attachmentId,signal)=>{if(!api)throw Error('unauthenticated');const valid=actionGuard(scope==='jobs'?'technician':'customer');try{const result=await api.serviceAttachmentUrl(scope,id,attachmentId,signal,valid);if(!valid())throw Error('stale_account');return result}catch(error){if(valid()&&(error as {status?:number}).status===401)clear();throw error}},[api,actionGuard,clear]);
 const uploadServiceAttachment=useCallback<Context['uploadServiceAttachment']>(async(scope,id,input,signal)=>{if(!api)throw Error('unauthenticated');const valid=actionGuard(scope==='jobs'?'technician':'customer');try{const result=await api.uploadServiceAttachment(scope,id,input,signal,valid);if(!valid())throw Error('stale_account');return result}catch(error){if(valid()&&(error as {status?:number}).status===401)clear();throw error}},[api,actionGuard,clear]);
 const jobUpdates=useCallback<Context['jobUpdates']>(async(id,body,signal)=>{if(!api)throw Error('unauthenticated');const valid=actionGuard('technician');try{const result=await api.jobUpdates(id,body,signal,valid);if(!valid())throw Error('stale_account');return result}catch(error){if(valid()&&(error as {status?:number}).status===401)clear();throw error}},[api,actionGuard,clear]);
 const requestDelays=useCallback<Context['requestDelays']>(async(id,signal)=>{if(!api)throw Error('unauthenticated');const valid=actionGuard('customer');try{const result=await api.requestDelays(id,signal,valid);if(!valid())throw Error('stale_account');return result}catch(error){if(valid()&&(error as {status?:number}).status===401)clear();throw error}},[api,actionGuard,clear]);
 const requestHistory=useCallback<Context['requestHistory']>(async(cursor,signal)=>{if(!api)throw Error('unauthenticated');const valid=actionGuard('customer');try{const result=await api.requestHistory(cursor,signal,valid);if(!valid())throw Error('stale_account');return result}catch(error){if(valid()&&(error as {status?:number}).status===401)clear();throw error}},[api,actionGuard,clear]);
 const declineOffer=useCallback<Context['declineOffer']>(async(id,signal)=>{if(!api)throw Error('unauthenticated');const valid=actionGuard('technician');try{const result=await api.declineOffer(id,signal,valid);if(!valid())throw Error('stale_account');return result}catch(error){if(valid()&&(error as {status?:number}).status===401)clear();throw error}},[api,actionGuard,clear]);
 const readNotification=useCallback<Context['readNotification']>(async(id,signal)=>{if(!api)throw Error('unauthenticated');const valid=actionGuard();try{const result=await api.readNotification(id,signal,valid);if(!valid())throw Error('stale_account');return result}catch(error){if(valid()&&(error as {status?:number}).status===401)clear();throw error}},[api,actionGuard,clear]);
 const appointmentHistory=useCallback<Context['appointmentHistory']>(async(cursor,signal)=>{if(!api)throw Error('unauthenticated');const valid=actionGuard();try{const result=await api.appointmentHistory(cursor,signal,valid);if(!valid())throw Error('stale_account');return result}catch(error){if(valid()&&(error as {status?:number}).status===401)clear();throw error}},[api,actionGuard,clear]);
 const caseInbox=useCallback<Context['caseInbox']>(async(cursor,signal)=>{if(!api)throw Error('unauthenticated');const valid=actionGuard();try{const result=await api.caseInbox(cursor,signal,valid);if(!valid())throw Error('stale_account');return result}catch(error){if(valid()&&(error as {status?:number}).status===401)clear();throw error}},[api,actionGuard,clear]);
 const casePage=useCallback<Context['casePage']>(async(kind,cursor,signal)=>{if(!api)throw Error('unauthenticated');const valid=actionGuard();try{const result=await api.casePage(kind,cursor,signal,valid);if(!valid())throw Error('stale_account');return result}catch(error){if(valid()&&(error as {status?:number}).status===401)clear();throw error}},[api,actionGuard,clear]);
 const caseDetail=useCallback<Context['caseDetail']>(async(kind,id,signal)=>{if(!api)throw Error('unauthenticated');const valid=actionGuard();try{const result=await api.caseDetail(kind,id,signal,valid);if(!valid())throw Error('stale_account');return result}catch(error){if(valid()&&(error as {status?:number}).status===401)clear();throw error}},[api,actionGuard,clear]);
 const caseQuestion=useCallback<Context['caseQuestion']>(async(id,signal)=>{if(!api)throw Error('unauthenticated');const valid=actionGuard();try{const result=await api.caseQuestion(id,signal,valid);if(!valid())throw Error('stale_account');return result}catch(error){if(valid()&&(error as {status?:number}).status===401)clear();throw error}},[api,actionGuard,clear]);
 const respondCaseQuestion=useCallback<Context['respondCaseQuestion']>(async(id,body,signal)=>{if(!api)throw Error('unauthenticated');const valid=actionGuard();try{const result=await api.respondCaseQuestion(id,body,signal,valid);if(!valid())throw Error('stale_account');return result}catch(error){if(valid()&&(error as {status?:number}).status===401)clear();throw error}},[api,actionGuard,clear]);
 const caseResponseStatus=useCallback<Context['caseResponseStatus']>(async(id,key,signal)=>{if(!api)throw Error('unauthenticated');const valid=actionGuard();try{const result=await api.caseResponseStatus(id,key,signal,valid);if(!valid())throw Error('stale_account');return result}catch(error){if(valid()&&(error as {status?:number}).status===401)clear();throw error}},[api,actionGuard,clear]);
 const paintingColors=useCallback<Context['paintingColors']>(async(query,signal)=>{if(!api)throw Error('unauthenticated');const valid=actionGuard('customer');try{const result=await api.paintingColors(query,signal,valid);if(!valid())throw Error('stale_account');return result}catch(error){if(valid()&&(error as {status?:number}).status===401)clear();throw error}},[api,actionGuard,clear]);
 const funding=useCallback<Context['funding']>(async(id,body,signal)=>{if(!api)throw Error('unauthenticated');const valid=actionGuard();try{const result=await api.funding(id,body,signal,valid);if(!valid())throw Error('stale_account');return result}catch(error){if(valid()&&(error as {status?:number}).status===401)clear();throw error}},[api,actionGuard,clear]);
 const providerSandboxPayment=useCallback<Context['providerSandboxPayment']>(async(id,body,signal)=>{if(!api)throw Error('unauthenticated');const valid=actionGuard('customer');try{const result=await api.providerSandboxPayment(id,body,signal,valid);if(!valid())throw Error('stale_account');return result}catch(error){if(valid()&&(error as {status?:number}).status===401)clear();throw error}},[api,actionGuard,clear]);
 const sandboxPayment=useCallback<Context['sandboxPayment']>(async(id,body,signal)=>{if(!api)throw Error('unauthenticated');const valid=actionGuard('customer');try{const result=await api.sandboxPayment(id,body,signal,valid);if(!valid())throw Error('stale_account');return result}catch(error){if(valid()&&(error as {status?:number}).status===401)clear();throw error}},[api,actionGuard,clear]);
 const paymentHistory=useCallback<Context['paymentHistory']>(async(cursor,signal)=>{if(!api)throw Error('unauthenticated');const valid=actionGuard();try{const result=await api.paymentHistory(cursor,signal,valid);if(!valid())throw Error('stale_account');return result}catch(error){if(valid()&&(error as {status?:number}).status===401)clear();throw error}},[api,actionGuard,clear]);
 const notificationHistory=useCallback<Context['notificationHistory']>(async(cursor,signal)=>{if(!api)throw Error('unauthenticated');const valid=actionGuard();try{const result=await api.notificationHistory(cursor,signal,valid);if(!valid())throw Error('stale_account');return result}catch(error){if(valid()&&(error as {status?:number}).status===401)clear();throw error}},[api,actionGuard,clear]);
 const jobHistory=useCallback<Context['jobHistory']>(async(cursor,signal)=>{if(!api)throw Error('unauthenticated');const valid=actionGuard('technician');try{const result=await api.jobHistory(cursor,signal,valid);if(!valid())throw Error('stale_account');return result}catch(error){if(valid()&&(error as {status?:number}).status===401)clear();throw error}},[api,actionGuard,clear]);
 const financialReadiness=useCallback<Context['financialReadiness']>(async signal=>{if(!api)throw Error('unauthenticated');const valid=actionGuard('technician');try{const result=await api.financialReadiness(signal,valid);if(!valid())throw Error('stale_account');return result}catch(error){if(valid()&&(error as {status?:number}).status===401)clear();throw error}},[api,actionGuard,clear]);
 const correctionHistory=useCallback<Context['correctionHistory']>(async(cursor,signal)=>{if(!api)throw Error('unauthenticated');const valid=actionGuard('technician');try{const result=await api.correctionHistory(cursor,signal,valid);if(!valid())throw Error('stale_account');return result}catch(error){if(valid()&&(error as {status?:number}).status===401)clear();throw error}},[api,actionGuard,clear]);
 const corrections=useCallback<Context['corrections']>(async(body,signal)=>{if(!api)throw Error('unauthenticated');const valid=actionGuard('technician');try{const result=await api.corrections(body,signal,valid);if(!valid())throw Error('stale_account');return result}catch(error){if(valid()&&(error as {status?:number}).status===401)clear();throw error}},[api,actionGuard,clear]);
 const additionalCosts=useCallback<Context['additionalCosts']>(async(id,body,signal)=>{if(!api)throw Error('unauthenticated');const valid=actionGuard();try{const result=await api.additionalCosts(id,body,signal,valid);if(!valid())throw Error('stale_account');return result}catch(error){if(valid()&&(error as {status?:number}).status===401)clear();throw error}},[api,actionGuard,clear]);
 const technicianCancellation=useCallback<Context['technicianCancellation']>(async(id,body,signal)=>{if(!api)throw Error('unauthenticated');const valid=actionGuard('technician');try{const result=await api.technicianCancellation(id,body,signal,valid);if(!valid())throw Error('stale_account');return result}catch(error){if(valid()&&(error as {status?:number}).status===401)clear();throw error}},[api,actionGuard,clear]);
 const categoryAssignments=useCallback<Context['categoryAssignments']>(async(body,signal)=>{if(!api)throw Error('unauthenticated');const valid=actionGuard('technician');try{const result=await api.categoryAssignments(body,signal,valid);if(!valid())throw Error('stale_account');return result}catch(error){if(valid()&&(error as {status?:number}).status===401)clear();throw error}},[api,actionGuard,clear]);
 const technicianProfile=useCallback<Context['technicianProfile']>(async(body,signal)=>{if(!api)throw Error('unauthenticated');const valid=actionGuard('technician');try{const result=await api.technicianProfile(body,signal,valid);if(!valid())throw Error('stale_account');return result}catch(error){if(valid()&&(error as {status?:number}).status===401)clear();throw error}},[api,actionGuard,clear]);
 const updateCustomerProfile=useCallback<Context['updateCustomerProfile']>(async(body,signal)=>{
  if(!api)throw Error('unauthenticated');const valid=actionGuard('customer');
  try{const result=await api.updateCustomerProfile(body,signal,valid);if(!valid())throw Error('stale_account');return result}
  catch(failure){if(valid()&&[401,403].includes((failure as {status?:number}).status??0))clear();throw failure;}
 },[api,gate,clear,actionGuard]);
 const setAvailability = useCallback<Context['setAvailability']>(async (available, signal) => {
  if(!api)throw Error('unauthenticated');const valid=actionGuard('technician');
  try { const result = await api.setAvailability(available, signal,valid); if (!valid()) throw Error('stale_account'); return result; }
  catch (failure) { if (valid() && [401, 403].includes((failure as {status?: number}).status ?? 0)) clear(); throw failure; }
 }, [api, gate, clear,actionGuard]);
 return <Session.Provider value={{ role, state, account, error, enabled: !!auth && !!api, registrationCatalog,registrationPending,registrationCompleted,recoveryRequestAccepted,beginRegistration,completeRegistrationProfile,verifyRegistration,resendRegistration,login, logout, googleLogin, appleLogin, requestPasswordRecovery,completePasswordRecovery,resetPassword,recoveryAllowed,passwordChanged,sessionsRevoked, read, requestActions, requestAction, submitCase, caseStatus, casePage, caseDetail, caseInbox, caseQuestion, respondCaseQuestion, caseResponseStatus, removeAvatar, uploadAvatar, uploadDocument, nativeInteraction, createServiceRequest, creationStatus, configureService, assessBoiler, readDocument, readJob, declineOffer, readPhoneContact, readSecurityStatus, registerPushInstallation, revokePushInstallation, renewPushInstallation, beginPhoneContact, verifyPhoneContact, reconcilePhoneContact, pendingPhoneContact, cancelPhoneContact, contactRevision, readOffer, readRequest, technicianCommand, setNotificationRead, rating, supportStatus, supportMessages, notificationPreferences, serviceAttachments, serviceAttachmentStatus, serviceAttachmentUrl, uploadServiceAttachment, jobUpdates, requestDelays, requestHistory, jobHistory, paintingColors, funding, providerSandboxPayment, sandboxPayment, paymentHistory, notificationHistory, appointmentHistory, readNotification, financialReadiness, correctionHistory, corrections, additionalCosts, technicianCancellation, categoryAssignments, technicianProfile, updateCustomerProfile, setAvailability }}><View style={{flex:1}}><View style={{flex:1}} pointerEvents={nativeLock?'none':'auto'} accessibilityElementsHidden={nativeLock} importantForAccessibility={nativeLock?'no-hide-descendants':'auto'}>{children}</View>{nativeLock?<View accessibilityViewIsModal accessibilityRole="alert" style={{position:'absolute',left:0,right:0,top:0,bottom:0,zIndex:9999,backgroundColor:'#F6F7FA',alignItems:'center',justifyContent:'center',gap:16}}><ActivityIndicator/><Text>Güvenli işlem ve oturum doğrulaması sürüyor…</Text></View>:null}</View></Session.Provider>;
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
    return <Redirect href="/(protected)/home"/>; return <Screen><Text style={styles.title}>Hesabınıza giriş yapın</Text><TextInput accessibilityLabel="E-posta" placeholder="E-posta" autoCapitalize="none" keyboardType="email-address" autoComplete="email" value={email} onChangeText={setEmail} style={styles.input}/><TextInput accessibilityLabel="Şifre" placeholder="Şifre" secureTextEntry autoComplete="current-password" value={password} onChangeText={setPassword} style={styles.input}/>{!s.enabled && <Notice text="Giriş bağlantısı şu anda kullanılamıyor."/>}{s.error && <Notice text={s.error}/>}<Button title="Giriş yap" disabled={!s.enabled || s.state === 'loading' || !email || !password} onPress={() => { const p = password; setPassword(''); void s.login(email, p); }}/>{s.state === 'loading' && <Loading />}</Screen>; }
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

// The in-progress browser session exchanges PKCE. A cold callback never accepts raw tokens.
export function MobileOAuthCallback(){const session=useSession();if(session.state==='ready')return <Redirect href={session.role==='customer'?'/anasayfa':'/home'}/>;return <Screen>{session.state==='loading'?<Loading/>:<><Notice text={session.error||'Giriş tamamlanmadı. Güvenli giriş ekranından yeniden başlayın.'}/><Button title="Girişe dön" onPress={()=>router.replace('/login')}/></>}</Screen>;}

export function MobileRecoveryCallback(){const session=useSession(),url=useAuthCallbackUrl(),started=useRef<string|null>(null),[failure,setFailure]=useState(false);useEffect(()=>{let active=true;if(!url){const timer=setTimeout(()=>{if(active)setFailure(true)},15000);return()=>{active=false;clearTimeout(timer)}}if(started.current)return;started.current=url;setFailure(false);const timer=setTimeout(()=>{if(active)setFailure(true)},15000);void session.completePasswordRecovery(url).catch(()=>{if(active)setFailure(true)}).finally(()=>clearTimeout(timer));return()=>{active=false;clearTimeout(timer)}},[url,session.completePasswordRecovery]);if(session.recoveryAllowed)return <Redirect href={session.role==='customer'?'/flow/new-password':'/auth/new-password'}/>;return <Screen>{failure?<><Notice text="Şifre yenileme bağlantısı doğrulanamadı. Yeni bağlantı isteyin."/><Button title="Girişe dön" onPress={()=>router.replace('/login')}/></>:<Loading/>}</Screen>;}
