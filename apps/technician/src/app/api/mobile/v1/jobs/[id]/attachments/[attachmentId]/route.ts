import {mobileRead} from '../../../../../../../../../../../src/lib/mobile-gateway';
import {ownServiceAttachmentUrl} from '../../../../../../../../../../../src/lib/mobile-service-attachments';
export const dynamic='force-dynamic';
export async function GET(request:Request,context:{params:Promise<{id:string;attachmentId:string}>}){return mobileRead(request,'technician',async()=>{const p=await context.params;return ownServiceAttachmentUrl('technician',p.id,p.attachmentId)})}
