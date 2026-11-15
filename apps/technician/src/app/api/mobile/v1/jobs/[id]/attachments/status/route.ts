import {mobileRead} from '../../../../../../../../../../../src/lib/mobile-gateway';
import {ownServiceAttachmentStatus} from '../../../../../../../../../../../src/lib/mobile-service-attachments';
export const dynamic='force-dynamic';
export async function GET(request:Request,context:{params:Promise<{id:string}>}){return mobileRead(request,'technician',async()=>ownServiceAttachmentStatus('technician',(await context.params).id,new URL(request.url).searchParams.get('key')))}
