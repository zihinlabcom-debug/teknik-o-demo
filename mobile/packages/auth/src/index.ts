export {createPushInstallation} from './push-installation';
export {createPhoneContact} from './phone-contact';
export {createRegistration} from './registration';
export {signInWithApple} from './apple';
import {logoutSecurely}from './logout';
import { createClient, processLock } from '@supabase/supabase-js';
import * as SecureStore from 'expo-secure-store';
import { secureStorage } from './secure-storage';
export { isolation } from './isolation';
export { signInWithGoogle } from './oauth';
export { createPasswordRecovery } from './recovery';
export { useLinkingURL as useAuthCallbackUrl } from 'expo-linking';
export function createMobileAuth(role: 'customer' | 'technician') {
    const url = process.env.EXPO_PUBLIC_SUPABASE_URL, key = process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
    if (url !== 'https://ysbaycbflopdmzwfhhnc.supabase.co' || !key || !/^sb_publishable_[A-Za-z0-9_-]{20,}$/.test(key))
        return null;
    const storageKey = 'hp-' + role + '-test-auth', storage = secureStorage(SecureStore, 'hp-' + role + '-test');
    const client = createClient(url, key, { global:{fetch:async(input,init)=>{const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),10000);const cancel=()=>controller.abort();if(init?.signal?.aborted)controller.abort();else init?.signal?.addEventListener('abort',cancel,{once:true});try{return await fetch(input,{...init,signal:controller.signal})}finally{clearTimeout(timer);init?.signal?.removeEventListener('abort',cancel)}}},auth: { storage, storageKey, lock: processLock, persistSession: true, autoRefreshToken: false, detectSessionInUrl: false, flowType: 'pkce' } });
    return {client,clear:()=>logoutSecurely(client,storage,storageKey)};
}
