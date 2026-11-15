import {mobileRead,mobileServiceCommand} from '../../../../../../../../../../src/lib/mobile-gateway';
import {mobileJson} from '../../../../../../../../../../src/lib/mobile-json';
import {mobileOperation} from '@/lib/mobile-job';
import {readOwnCancellation,cancelOwnAssignment,mobileCancellationOperation} from '@/lib/mobile-cancellation';
export const dynamic='force-dynamic';
type Context={params:Promise<{id:string}>};
export async function GET(request:Request,context:Context){return mobileRead(request,'technician',async()=>mobileOperation(()=>mobileCancellationOperation(async()=>readOwnCancellation((await context.params).id))))}
export async function POST(request:Request,context:Context){return mobileServiceCommand(request,'technician',async()=>mobileOperation(()=>mobileCancellationOperation(async()=>cancelOwnAssignment((await context.params).id,await mobileJson(request),request.signal))))}
