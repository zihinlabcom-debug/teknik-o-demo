import React,{useEffect,useRef,useState} from 'react';
import {Text,TextInput,Pressable,View} from 'react-native';
import {randomUUID} from 'expo-crypto';
import {useSession} from './index';
import {parseSupportMessage,parseSupportReceipt} from './general-support';
export function closureRequestMessage(reason:string){
 const text=reason.trim();if(text.length<20||text.length>1500)throw Error('invalid_closure_request');
 return 'HESAP KAPATMA / SİLME TALEBİ\n'+text+'\nBu kayıt bir inceleme talebidir; otomatik hesap veya veri silme işlemi değildir.';
}
const field={padding:14,borderWidth:1,borderColor:'#CBD5DF',borderRadius:12};
export function AccountClosureRequest(){
 const session=useSession(),owner=session.account?.id??'',current=useRef(owner);current.current=owner;
 const [reason,setReason]=useState(''),[consent,setConsent]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState(''),[receipt,setReceipt]=useState<string|null>(null),[uncertain,setUncertain]=useState(false),[attempted,setAttempted]=useState(false);
 const intent=useRef<{owner:string;key:string;message:string}|null>(null),pending=useRef(false),abort=useRef(new AbortController());
 useEffect(()=>{const controller=new AbortController();abort.current=controller;return()=>controller.abort()},[]);
 async function submit(check=false){
  const controller=abort.current;
  if(pending.current||controller.signal.aborted||!owner||current.current!==owner||session.state!=='ready'||receipt)return;
  if(!check&&!intent.current){if(!consent)return;let message:string;try{message=closureRequestMessage(reason)}catch{setError('Talep açıklaması 20–1500 karakter olmalı.');return}intent.current={owner,key:randomUUID(),message};}
  const request=intent.current;if(!request||request.owner!==owner||!check&&uncertain)return;
  pending.current=true;setBusy(true);setAttempted(true);setError('');
  try{
   let value:unknown;
   if(check){const found=parseSupportReceipt(await session.supportStatus(request.key,controller.signal),owner,request.key);if(!found){if(!controller.signal.aborted&&current.current===owner){setUncertain(false);setError('Talep kaydı henüz bulunamadı. Aynı talebi yeniden gönderebilirsiniz.')}return}value=found;}
   else value=await session.supportMessages({key:request.key,topic:'general',message:request.message},controller.signal);
   const saved=parseSupportMessage(value,owner);if(saved.key!==request.key||saved.topic!=='general'||saved.message!==request.message)throw Error('closure_request_unconfirmed');
   if(!controller.signal.aborted&&current.current===owner){setReceipt(saved.id);setUncertain(false);setReason('');setConsent(false);}
  }catch{if(!controller.signal.aborted&&current.current===owner){setUncertain(true);setError('Talep kaydı doğrulanamadı. Yeni bir talep göndermeden önce mevcut kaydı kontrol edin.')}}
  finally{if(!controller.signal.aborted&&current.current===owner){pending.current=false;setBusy(false)}}
 }
 const button=(title:string,disabled:boolean,press:()=>void)=><Pressable accessibilityRole="button" accessibilityState={{disabled}} disabled={disabled} onPress={press} style={[field,{opacity:disabled?.5:1}]}><Text>{title}</Text></Pressable>;
 return <View style={{gap:14}}><Text style={{fontSize:22,fontWeight:'700'}}>Hesap Kapatma / Silme Talebi</Text><Text>Bu form hesabınıza bağlı bir destek inceleme talebi kaydeder. Hesabınızı kapatmaz, oturumlarınızı iptal etmez ve verilerinizi silmez. Kimlik doğrulama, açık hizmetler, finansal yükümlülükler ve yasal saklama koşulları ayrıca incelenmelidir. İnceleme süresi veya silme sonucu taahhüt edilmez.</Text>{receipt?<View style={field}><Text>Destek talebiniz kaydedildi.</Text><Text>Hesabınız silinmedi veya kapatılmadı. Destek ekibinin inceleme sonucu henüz belli değildir.</Text></View>:<><TextInput accessibilityLabel="Hesap kapatma veya silme talebinizin açıklaması" multiline maxLength={1500} value={reason} onChangeText={setReason} editable={!busy&&!attempted} style={field}/><Pressable accessibilityRole="checkbox" accessibilityState={{checked:consent,disabled:busy||attempted}} disabled={busy||attempted} onPress={()=>setConsent(old=>!old)} style={field}><Text>{consent?'✓ ':''}Bunun yalnız bir inceleme talebi olduğunu ve otomatik silme yapmadığını anlıyorum.</Text></Pressable>{button(busy?'Doğrulanıyor…':'İnceleme Talebini Kaydet',busy||uncertain||!consent||reason.trim().length<20,()=>void submit())}{attempted?button('Mevcut Talep Kaydını Kontrol Et',busy,()=>void submit(true)):null}</>}{error?<Text accessibilityRole="alert">{error}</Text>:null}</View>;
}
