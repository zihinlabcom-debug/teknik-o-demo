import {mobileRead,mobileRequestWrite} from '../../../../../../../../../../src/lib/mobile-gateway';
import {mobileJson} from '../../../../../../../../../../src/lib/mobile-json';
import {readOwnRequestActions,writeOwnRequestAction,mobileRequestOperation} from '@/lib/mobile-request-actions';
export const dynamic='force-dynamic';
export async function GET(request:Request,context:{params:Promise<{id:string}>}){return mobileRead(request,'customer',()=>mobileRequestOperation(async()=>readOwnRequestActions((await context.params).id)))}
export async function POST(request:Request,context:{params:Promise<{id:string}>}){return mobileRequestWrite(request,()=>mobileRequestOperation(async()=>writeOwnRequestAction((await context.params).id,await mobileJson(request,4096),request.signal)))}
