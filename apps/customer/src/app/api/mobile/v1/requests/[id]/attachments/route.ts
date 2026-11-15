import {mobileRead,mobileServiceAttachmentWrite} from '../../../../../../../../../../src/lib/mobile-gateway';
import {mobileUpload} from '../../../../../../../../../../src/lib/mobile-upload';
import {listOwnServiceAttachments,uploadOwnServiceAttachment} from '../../../../../../../../../../src/lib/mobile-service-attachments';
export const dynamic='force-dynamic';
export async function GET(request:Request,context:{params:Promise<{id:string}>}){return mobileRead(request,'customer',async()=>listOwnServiceAttachments('customer',(await context.params).id))}
export async function POST(request:Request,context:{params:Promise<{id:string}>}){return mobileServiceAttachmentWrite(request,'customer',async()=>{const {form,file}=await mobileUpload(request,['key','purpose','file']);return uploadOwnServiceAttachment('customer',(await context.params).id,form,file,request.signal)})}
