import React,{useEffect,useState} from 'react';
import {View,Text,Pressable,ActivityIndicator} from 'react-native';
import {useSession} from './index';
type Status={email:string;emailVerifiedAt:string;phoneAuthVerified:boolean};
export function parseSecurityStatus(raw:unknown,owner:string,role:string):Status{
 if(!raw||typeof raw!=='object'||!('ownerId'in raw)||raw.ownerId!==owner||!('role'in raw)||raw.role!==role||!('email'in raw)||typeof raw.email!=='string'||!raw.email||!('emailVerifiedAt'in raw)||typeof raw.emailVerifiedAt!=='string'||!Number.isFinite(Date.parse(raw.emailVerifiedAt))||!('accountActive'in raw)||raw.accountActive!==true||!('emailAccountReady'in raw)||raw.emailAccountReady!==true||!('phoneAuthVerified'in raw)||typeof raw.phoneAuthVerified!=='boolean'||!('smsLoginEnabled'in raw)||raw.smsLoginEnabled!==false)throw Error('invalid_security_status');
 return {email:raw.email,emailVerifiedAt:raw.emailVerifiedAt,phoneAuthVerified:raw.phoneAuthVerified};
}
export function AccountSecurityStatus(){
 const session=useSession(),owner=session.account?.id??'',[revision,setRevision]=useState(0),scope=owner+':'+session.role+':'+revision;
 const [stored,setStored]=useState<{scope:string;value:Status}|null>(null),[error,setError]=useState('');
 useEffect(()=>{const abort=new AbortController();setStored(null);setError('');if(!owner||session.state!=='ready')return()=>abort.abort();void session.readSecurityStatus(abort.signal).then(raw=>{const value=parseSecurityStatus(raw,owner,session.role);if(!abort.signal.aborted)setStored({scope,value})}).catch(()=>{if(!abort.signal.aborted)setError('Hesap doğrulama durumu alınamadı.')});return()=>abort.abort()},[scope,owner,session.role,session.state,session.readSecurityStatus]);
 const value=stored?.scope===scope&&session.state==='ready'?stored.value:null;
 return <View style={{gap:14}}><Text style={{fontSize:22,fontWeight:'700'}}>Hesap Doğrulama Durumu</Text>{error?<Text accessibilityRole="alert">{error}</Text>:!value?<ActivityIndicator accessibilityLabel="Hesap doğrulaması yükleniyor"/>:null}{value?<><Text>E-posta: {value.email}</Text><Text>E-posta: Doğrulandı</Text><Text>{value.phoneAuthVerified?'Telefon: Doğrulandı':'Telefon: Doğrulanmadı'}</Text></>:null}<Pressable accessibilityRole="button" onPress={()=>setRevision(old=>old+1)} style={{padding:14,borderWidth:1,borderColor:'#CBD5DF',borderRadius:12}}><Text>Durumu Yenile</Text></Pressable></View>;
}
