import {useEffect,useRef,useState} from 'react';
import {useSession} from './index';
import {parseOwnProfile,type OwnProfile} from '@hizmetpey/contracts';
import {pickMobileUpload} from './upload-picker';
export function useFileUpload(mode:'avatar'|'document'){
 const session=useSession(),owner=session.account?.id,current=useRef(owner);current.current=owner;
 const [selected,setSelected]=useState<{owner:string;file:Blob;name:string;uri:string;optimized:boolean}|null>(null),[password,setPassword]=useState(''),[category,setCategory]=useState(''),[stored,setStored]=useState<{owner:string;profile:OwnProfile}|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState(''),[outcome,setOutcome]=useState<{owner:string;message:string}|null>(null),[uncertain,setUncertain]=useState<string|null>(null);
 const generation=useRef(0),controller=useRef<AbortController|null>(null),pending=useRef(false),[revision,setRevision]=useState(0);
 useEffect(()=>{const abort=new AbortController();setStored(null);setSelected(null);setPassword('');setCategory('');setError('');setOutcome(null);setBusy(false);pending.current=false;
  if(!owner)return()=>abort.abort();session.read('profile',abort.signal).then(raw=>{const profile=parseOwnProfile(raw);if(profile.id!==owner)throw Error('principal_mismatch');if(!abort.signal.aborted)setStored({owner,profile})}).catch(()=>{if(!abort.signal.aborted)setError('Profil ve yetkiler okunamadı.');});
  return()=>{generation.current++;abort.abort();controller.current?.abort()};
 },[owner,session.read,revision]);
 const file=selected?.owner===owner?selected:null,profile=stored&&stored.owner===owner?stored.profile:null;
 async function choose(){if(!owner||busy||pending.current||current.current!==owner)return;const ticket=generation.current;pending.current=true;setBusy(true);setError('');try{const result=await session.nativeInteraction(()=>pickMobileUpload(mode));if(result&&current.current===owner&&generation.current===ticket){setSelected({owner,...result});setOutcome(null)}}catch{if(current.current===owner&&generation.current===ticket)setError(mode==='avatar'?'Fotoğraf hazırlanamadı. JPEG, PNG veya WebP biçiminde en fazla 25 MB bir görsel seçin.':'Dosya seçilemedi. İzin verilen biçimde en fazla 4 MB dosya seçin.')}finally{if(current.current===owner&&generation.current===ticket){pending.current=false;setBusy(false)}}}
 async function submit(){
  if(!owner||!file||!profile||pending.current||current.current!==owner||uncertain===owner)return;
  if(mode==='document'&&(session.role!=='technician'||!profile.professional?.categories.some(row=>row.id===category))){setError('Hesabınıza atanmış bir kategori seçin.');return}
  if(session.role==='technician'&&(!password||password.length>128)){setError('Mevcut şifreniz gerekli.');return}
  const ticket=generation.current,proof=password;setPassword('');pending.current=true;setBusy(true);setError('');setOutcome(null);const abort=new AbortController();controller.current=abort;
  try{const raw=mode==='avatar'?await session.uploadAvatar(file.file,file.name,proof,abort.signal):await session.uploadDocument(file.file,file.name,category,proof,abort.signal);
   let savedProfile:OwnProfile|null=null;
   if(mode==='avatar'){if(!raw||typeof raw!=='object'||!('profile' in raw)||(parseOwnProfile(raw.profile).id!==owner||!parseOwnProfile(raw.profile).avatarUrl))throw Error('invalid_upload_result');savedProfile=parseOwnProfile(raw.profile)}
   else if(!raw||typeof raw!=='object'||!('id' in raw)||typeof raw.id!=='string'||!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(raw.id)||!('status' in raw)||raw.status!=='pending')throw Error('invalid_upload_result');
   if(!abort.signal.aborted&&current.current===owner&&generation.current===ticket){if(savedProfile)setStored({owner,profile:savedProfile});setSelected(null);setOutcome({owner,message:mode==='avatar'?'Profil fotoğrafı sunucuda doğrulandı.':'Belge kaydı sunucuda doğrulandı; inceleme bekliyor.'})}
  }catch(failure){if(!abort.signal.aborted&&current.current===owner&&generation.current===ticket){const status=(failure as {status?:number}).status;if(status!==400&&status!==403&&status!==413&&status!==415)setUncertain(owner);setError(status===403?'Şifre veya erişim doğrulaması reddedildi.':'Yükleme sonucu doğrulanamadı. Tekrar göndermeden mevcut kayıtlarınızı kontrol edin.')}}
  finally{if(!abort.signal.aborted&&current.current===owner&&generation.current===ticket){pending.current=false;setBusy(false)}}
 }
 async function remove(){
  if(mode!=='avatar'||!owner||!profile||pending.current||current.current!==owner||uncertain===owner)return;
  if(session.role==='technician'&&(!password||password.length>128)){setError('Mevcut şifreniz gerekli.');return}
  const ticket=generation.current,proof=password;setPassword('');pending.current=true;setBusy(true);setError('');setOutcome(null);const abort=new AbortController();controller.current=abort;
  try{const raw=await session.removeAvatar(proof,abort.signal);if(!raw||typeof raw!=='object'||!('profile'in raw)||!('unlinked'in raw)||raw.unlinked!==true||!('physicalFileDeleted'in raw)||raw.physicalFileDeleted!==false)throw Error('invalid_unlink_result');const saved=parseOwnProfile(raw.profile);if(saved.id!==owner||saved.avatarUrl!==null)throw Error('invalid_unlink_result');if(!abort.signal.aborted&&current.current===owner&&generation.current===ticket){setStored({owner,profile:saved});setSelected(null);setOutcome({owner,message:'Profil fotoğrafının profilde gösterimi kaldırıldı. Özel dosyanın fiziksel silinmesi bu işlemle yapılmadı.'})}}
  catch{if(!abort.signal.aborted&&current.current===owner&&generation.current===ticket){setUncertain(owner);setError('Kaldırma sonucu doğrulanamadı. Güncel profilinizi kontrol edin.')}}
  finally{if(!abort.signal.aborted&&current.current===owner&&generation.current===ticket){pending.current=false;setBusy(false)}}
 }
 return {role:session.role,ready:session.state==='ready'&&!!profile,file,profile,busy,error,password:profile?password:'',setPassword,category,setCategory,choose,submit,remove,message:outcome&&outcome.owner===owner?outcome.message:'',uncertain:uncertain===owner,reload:()=>setRevision(old=>old+1)};
}
