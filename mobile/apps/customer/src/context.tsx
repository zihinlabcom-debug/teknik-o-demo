import {NotificationTapNavigation} from '../../../packages/ui/src/notification-tap-navigation';
import React, { createContext, useContext, useEffect, useState, useCallback } from 'react';
import { MobileSessionProvider, useSession } from '@hizmetpey/ui';
import { parseCreatedRequest, type CreatedRequest, parseAssessment, type AssessmentReply, parseOwnProfile, parseOwnAddresses, parseLocations, parseOwnRequest, type OwnRequest, type Locations, type CustomerProfileWrite, type OwnProfile, type OwnAddress } from '@hizmetpey/contracts';
import { catalog, parseCategories, parseRequests, previewAllowed, previewRequests, type Category, type RequestItem } from './model';

type Data = { accountId:string|null;preview: boolean; state: 'loading' | 'anonymous' | 'ready'; enabled: boolean; error: string; loading: boolean;
  profile: OwnProfile | null; addresses: OwnAddress[]; profileError: string; profileLoading: boolean; reloadProfile: () => void;
  createRequest:(body:{conversationToken:string;requestedServiceMode:'immediate'|'scheduled';requestedServiceDate:string|null;acceptedTotalMinor:number;addressId:string},signal?:AbortSignal)=>Promise<CreatedRequest>;
  creationStatus:(token:string,signal?:AbortSignal)=>Promise<CreatedRequest|null>;
  serviceAssessment:AssessmentReply|null;saveServiceAssessment:(value:AssessmentReply|null)=>void;
  configureService:(input:{category:'painting'|'cleaning'|'sofa_cleaning'|'carpet_cleaning';subtype:string;draft:Record<string,string>;counts:Record<string,number>},signal?:AbortSignal)=>Promise<AssessmentReply>;
  readRequest:(id:string,signal?:AbortSignal)=>Promise<OwnRequest>;reloadRequests:()=>void;
  saveProfile:(body:CustomerProfileWrite,signal?:AbortSignal)=>Promise<void>;loadLocations:(signal?:AbortSignal)=>Promise<Locations>;
  appleLogin:()=>Promise<void>;googleLogin: () => Promise<void>; requestPasswordRecovery:(email:string)=>Promise<void>;resetPassword:(password:string)=>Promise<void>;
  recoveryAllowed:boolean;passwordChanged:boolean;sessionsRevoked:boolean;
  categories: Category[]; requests: RequestItem[];requestsVerified:boolean; login: (email: string, password: string) => Promise<void>; logout: () => Promise<void> };
const Context = createContext<Data | null>(null);
export function useCustomer() { const data = useContext(Context); if (!data) throw Error('missing_customer_context'); return data; }
function Connected({ children }: { children: React.ReactNode }) {
  const session = useSession();
  const [data, setData] = useState<{ owner: string | null; categories: Category[]; requests: RequestItem[] }>({ owner: null, categories: [], requests: [] });
  const [error, setError] = useState(''), [loading, setLoading] = useState(false);
  const owner = session.account?.id ?? null;
  const [assessment,setAssessment]=useState<{owner:string;value:AssessmentReply}|null>(null);
  useEffect(()=>{setAssessment(null)},[owner,session.state]);
  const saveServiceAssessment=useCallback<Data['saveServiceAssessment']>(value=>{if(!owner||session.state!=='ready')return;setAssessment(value?{owner,value}:null)},[owner,session.state]);
  const configureService=useCallback<Data['configureService']>(async(input,signal)=>parseAssessment(await session.configureService(input,signal),input.category),[session.configureService]);
  const createRequest=useCallback<Data['createRequest']>(async(body,signal)=>parseCreatedRequest(await session.createServiceRequest(body,signal)),[session.createServiceRequest]);
  const creationStatus=useCallback<Data['creationStatus']>(async(token,signal)=>{const raw=await session.creationStatus(token,signal);if(raw&&typeof raw==='object'&&'found' in raw&&raw.found===false)return null;return parseCreatedRequest(raw)},[session.creationStatus]);
  const [requestRevision,setRequestRevision]=useState(0);
  const [revision, setRevision] = useState(0);
  const [own, setOwn] = useState<{owner:string|null;profile:OwnProfile|null;addresses:OwnAddress[];error:string;loading:boolean}>({owner:null,profile:null,addresses:[],error:'',loading:false});
  useEffect(() => {
    const abort = new AbortController(); setOwn({owner,profile:null,addresses:[],error:'',loading:session.state==='ready'});
    if (!owner || session.state !== 'ready') return () => abort.abort();
    Promise.all([session.read('profile',abort.signal),session.read('addresses',abort.signal)]).then(([p,a])=>{
      const profile=parseOwnProfile(p),addresses=parseOwnAddresses(a);
      if(profile.id!==owner)throw Error('principal_mismatch');
      if(!abort.signal.aborted)setOwn({owner,profile,addresses,error:'',loading:false});
    }).catch(()=>{if(!abort.signal.aborted)setOwn({owner,profile:null,addresses:[],error:'Hesap bilgileri yüklenemedi. Yeniden deneyin.',loading:false})});
    return () => abort.abort();
  },[owner,session.state,session.read,revision,session.contactRevision]);
  const saveProfile=useCallback<Data['saveProfile']>(async(body,signal)=>{
    if(!owner||session.state!=='ready')throw Error('unauthenticated');
    const result=await session.updateCustomerProfile(body,signal);
    if(!result||typeof result!=='object'||!('profile' in result)||!('addresses' in result))throw Error('invalid_profile');
    const profile=parseOwnProfile(result.profile),addresses=parseOwnAddresses(result.addresses);
    if(profile.id!==owner)throw Error('principal_mismatch');setOwn({owner,profile,addresses,error:'',loading:false});
  },[owner,session.state,session.updateCustomerProfile]);
  const loadLocations=useCallback<Data['loadLocations']>(async signal=>parseLocations(await session.read('locations',signal)),[session.read]);
  const readRequest=useCallback<Data['readRequest']>(async(id,signal)=>parseOwnRequest(await session.readRequest(id,signal),id),[session.readRequest]);
  const ownVisible = own.owner===owner && session.state==='ready';
  useEffect(() => {
    const controller = new AbortController(); setData({ owner: null, categories: [], requests: [] }); setError('');
    if (session.state !== 'ready' || !owner) { setLoading(false); return () => controller.abort(); }
    setLoading(true);
    Promise.all([session.read('categories', controller.signal), session.read('requests', controller.signal)])
      .then(([categories, requests]) => { if (!controller.signal.aborted) setData({ owner, categories: parseCategories(categories), requests: parseRequests(requests) }); })
      .catch(() => { if (!controller.signal.aborted) setError('Hizmet bilgileri okunamadı. Bağlantınızı kontrol edin.'); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [owner, session.state, session.read,requestRevision]);
  // Never render the previous principal's rows, even for the frame before effect cleanup.
  const visible = data.owner === owner && session.state === 'ready';
  return <Context.Provider value={{ accountId:owner,preview: false, state: session.state, enabled: session.enabled, error: session.error || error, loading,
    createRequest,creationStatus,serviceAssessment:assessment?.owner===owner&&session.state==='ready'?assessment?.value??null:null,saveServiceAssessment,configureService,readRequest,reloadRequests:()=>setRequestRevision(old=>old+1),saveProfile,loadLocations,profile: ownVisible?own.profile:null, addresses:ownVisible?own.addresses:[], profileError:ownVisible?own.error:'', profileLoading:ownVisible&&own.loading, reloadProfile:()=>setRevision(old=>old+1),
    categories: visible ? data.categories : [], requests: visible ? data.requests : [],requestsVerified:visible&&!loading&&!error, appleLogin:session.appleLogin,googleLogin:session.googleLogin,requestPasswordRecovery:session.requestPasswordRecovery,resetPassword:session.resetPassword,recoveryAllowed:session.recoveryAllowed,passwordChanged:session.passwordChanged,sessionsRevoked:session.sessionsRevoked, login: session.login, logout: session.logout }}><NotificationTapNavigation/>{children}</Context.Provider>;
}
export function CustomerProvider({ children }: { children: React.ReactNode }) {
  const preview = previewAllowed(__DEV__, process.env.EXPO_PUBLIC_CUSTOMER_UI_PREVIEW);
  if (preview) {
    // A visibly labelled offline gallery, NOT an authenticated session. No Auth provider is mounted.
    return <Context.Provider value={{ accountId:null,preview: true, state: 'anonymous', enabled: false, error: '', loading: false,createRequest:async()=>{throw Error('preview_no_auth')},creationStatus:async()=>{throw Error('preview_no_auth')},serviceAssessment:null,saveServiceAssessment:()=>{},configureService:async()=>{throw Error('preview_no_auth')}, readRequest:async()=>{throw Error('preview_no_auth')},reloadRequests:()=>{},saveProfile:async()=>{throw Error('preview_no_auth')},loadLocations:async()=>{throw Error('preview_no_auth')},profile:null,addresses:[],profileError:'',profileLoading:false,reloadProfile:()=>{},
      categories: catalog.map(c => ({ ...c, available: c.id !== 'moving' })), requests: previewRequests(),requestsVerified:false,
      appleLogin:async()=>{throw Error('preview_no_auth')},googleLogin:async()=>{throw Error('preview_no_auth')},requestPasswordRecovery:async()=>{throw Error('preview_no_auth')},resetPassword:async()=>{throw Error('preview_no_auth')},recoveryAllowed:false,passwordChanged:false,sessionsRevoked:false,login: async () => { throw Error('preview_no_auth'); }, logout: async () => {} }}>{children}</Context.Provider>;
  }
  return <MobileSessionProvider role="customer"><Connected>{children}</Connected></MobileSessionProvider>;
}
