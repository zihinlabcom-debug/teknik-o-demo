import * as DocumentPicker from 'expo-document-picker';
import * as ImagePicker from 'expo-image-picker';
import {File} from 'expo-file-system';
import {ImageManipulator,SaveFormat} from 'expo-image-manipulator';
const maxUploadBytes=4*1024*1024,maxAvatarSourceBytes=25*1024*1024;
async function optimizedAvatar(uri:string,name:string){
 const stem=(name.replace(/\.[^.]+$/,'').trim()||'profil-fotografi').slice(0,180);
 for(const option of [{max:2048,compress:.82},{max:1536,compress:.72},{max:1024,compress:.64}]){
  const context=ImageManipulator.manipulate(uri,{maxWidth:option.max,maxHeight:option.max}),rendered=await context.renderAsync(),saved=await rendered.saveAsync({format:SaveFormat.WEBP,compress:option.compress}),file=new File(saved.uri);
  if(file.size>0&&file.size<=maxUploadBytes)return {file:file.slice(0,file.size,'image/webp'),name:stem+'.webp',uri:saved.uri,optimized:true};
 }
 throw Error('invalid_file');
}
export async function pickMobileUpload(kind:'avatar'|'document'|'evidence'|'warranty'|'service-file'|'service-photo'){
 if(!['avatar','document','evidence','warranty','service-file','service-photo'].includes(kind))throw Error('invalid_upload_kind');
 const images=['image/jpeg','image/png','image/webp'],video=['video/mp4','video/quicktime','video/webm'];
 const allowed=kind==='avatar'||kind==='service-photo'?images:kind==='service-file'?[...images,'application/pdf']:kind==='document'?['application/pdf','image/jpeg','image/png']:kind==='warranty'?[...images,...video]:[...images,...video,'application/pdf'];
 if(kind==='avatar'){
  const result=await ImagePicker.launchImageLibraryAsync({mediaTypes:['images'],allowsEditing:true,aspect:[1,1],quality:1,selectionLimit:1});
  if(result.canceled)return null;
  if(result.assets.length!==1)throw Error('invalid_file');
  const asset=result.assets[0],local=new File(asset.uri),mime=asset.mimeType??local.type,name=(asset.fileName??'profil-fotografi').slice(0,200);
  if(!images.includes(mime)||!!local.type&&!!asset.mimeType&&local.type!==asset.mimeType||local.size<1||local.size>maxAvatarSourceBytes||name.length<1||[...name].some(ch=>ch.charCodeAt(0)<32||ch.charCodeAt(0)===127))throw Error('invalid_file');
  if(local.size>maxUploadBytes)return optimizedAvatar(asset.uri,name);
  return {file:local.slice(0,local.size,mime),name,uri:asset.uri,optimized:false};
 }
 const result=await DocumentPicker.getDocumentAsync({type:allowed,multiple:false,copyToCacheDirectory:true});
 if(result.canceled)return null;
 if(result.assets.length!==1)throw Error('invalid_file');
 const asset=result.assets[0],local=new File(asset.uri),mime=asset.mimeType??local.type;
 if(!allowed.includes(mime)||!!local.type&&!!asset.mimeType&&local.type!==asset.mimeType||local.size<1||local.size>maxUploadBytes||asset.name.length<1||asset.name.length>200||[...asset.name].some(ch=>ch.charCodeAt(0)<32||ch.charCodeAt(0)===127))throw Error('invalid_file');
 return {file:local.slice(0,local.size,mime),name:asset.name,uri:asset.uri,optimized:false};
}
