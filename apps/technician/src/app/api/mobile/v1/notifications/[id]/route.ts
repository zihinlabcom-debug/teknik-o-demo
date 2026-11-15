import {mobileRead} from '../../../../../../../../../src/lib/mobile-gateway';
import {readOwnNotification} from '../../../../../../../../../src/lib/mobile-notification-history';
export const dynamic='force-dynamic';
type Context={params:Promise<{id:string}>};
export async function GET(request:Request,context:Context){return mobileRead(request,'technician',async()=>readOwnNotification((await context.params).id))}
