import type {SupabaseClient} from '@supabase/supabase-js';
import * as Apple from 'expo-apple-authentication';
import * as Crypto from 'expo-crypto';
import {Platform} from 'react-native';
export async function signInWithApple(client:SupabaseClient,valid:()=>boolean=()=>true){
 if(process.env.EXPO_PUBLIC_APPLE_AUTH_ENABLED!=='true')throw Error('apple_auth_not_configured');
 if(Platform.OS!=='ios'||!await Apple.isAvailableAsync())throw Error('apple_auth_unavailable');
 if(!valid())throw Error('stale_account');
 const rawNonce=Crypto.randomUUID()+Crypto.randomUUID(),state=Crypto.randomUUID();
 const nonce=await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256,rawNonce,{encoding:Crypto.CryptoEncoding.HEX});
 let credential:Apple.AppleAuthenticationCredential;
 try{credential=await Apple.signInAsync({requestedScopes:[Apple.AppleAuthenticationScope.FULL_NAME,Apple.AppleAuthenticationScope.EMAIL],nonce,state})}
 catch(error){if(error&&typeof error==='object'&&'code' in error&&error.code==='ERR_REQUEST_CANCELED')return 'cancelled' as const;throw Error('apple_auth_failed')}
 if(!valid())throw Error('stale_account');
 if(credential.state!==state||!credential.identityToken)throw Error('invalid_apple_credential');
 const {data,error}=await client.auth.signInWithIdToken({provider:'apple',token:credential.identityToken,nonce:rawNonce});
 if(error||!data.session||!data.user)throw Error('apple_exchange_failed');
 if(!valid())throw Error('stale_account');
 // Apple name is supplied only on first consent. It is display metadata,
 // never role/readiness or a reason to manually merge two e-mail identities.
 const name=[credential.fullName?.givenName,credential.fullName?.middleName,credential.fullName?.familyName].filter(Boolean).join(' ').trim();
 if(name&&name.length<=200&&!data.user.user_metadata?.full_name){const update=await client.auth.updateUser({data:{full_name:name}});if(update.error)throw Error('apple_profile_sync_unavailable')}
 return 'exchanged' as const;
}
