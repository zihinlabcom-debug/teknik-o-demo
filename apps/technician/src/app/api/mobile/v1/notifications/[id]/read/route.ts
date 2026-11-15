import {mobileNotificationReadWrite} from '../../../../../../../../../../src/lib/mobile-gateway';
import {mobileJson} from '../../../../../../../../../../src/lib/mobile-json';
import {setOwnNotificationRead} from '../../../../../../../../../../src/lib/mobile-notification-reads';
export const dynamic='force-dynamic';
type Context={params:Promise<{id:string}>};
export async function POST(request:Request,context:Context){return mobileNotificationReadWrite(request,'technician',async()=>setOwnNotificationRead((await context.params).id,await mobileJson(request,1024),request.signal))}
