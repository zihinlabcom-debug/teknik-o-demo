import {MobileError} from './mobile-principal';
export const mobileFileLimit=4*1024*1024;
export async function mobileMultipart(request:Request,fields:readonly string[]){
 if(request.signal.aborted)throw new MobileError(503,'request_cancelled');
 const type=request.headers.get('content-type')??'';
 if(!type.toLowerCase().startsWith('multipart/form-data;')||!type.includes('boundary='))throw new MobileError(415,'invalid_content_type');
 const max=mobileFileLimit+16384,declared=request.headers.get('content-length');
 if(declared!==null&&(!/^[0-9]+$/.test(declared)||Number(declared)>max))throw new MobileError(413,'body_too_large');
 const reader=request.body?.getReader();if(!reader)throw new MobileError(400,'invalid_body');
 const chunks:Uint8Array[]=[];let size=0;
 try{while(true){const item=await reader.read();if(request.signal.aborted)throw new MobileError(503,'request_cancelled');if(item.done)break;size+=item.value.byteLength;if(size>max)throw new MobileError(413,'body_too_large');chunks.push(item.value)}}catch(error){if(error instanceof MobileError)throw error;throw new MobileError(400,'invalid_body')}finally{await reader.cancel().catch(()=>{});reader.releaseLock()}
 const bytes=new Uint8Array(size);let offset=0;for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.byteLength}
 let form:FormData;try{form=await new Request('http://local.invalid',{method:'POST',headers:{'content-type':type},body:bytes}).formData()}catch{throw new MobileError(400,'invalid_body')}
 const seen=new Set<string>();for(const [key]of form){if(!fields.includes(key)||seen.has(key))throw new MobileError(400,'invalid_upload');seen.add(key)}
 if(request.signal.aborted)throw new MobileError(503,'request_cancelled');return form;
}
export async function mobileUpload(request:Request,fields:readonly string[]){
 const form=await mobileMultipart(request,fields);
 const file=form.get('file');if(!(file instanceof File)||file.size<1||file.size>mobileFileLimit||file.name.length<1||file.name.length>200)throw new MobileError(400,'invalid_file');
 if(request.signal.aborted)throw new MobileError(503,'request_cancelled');return {form,file};
}
