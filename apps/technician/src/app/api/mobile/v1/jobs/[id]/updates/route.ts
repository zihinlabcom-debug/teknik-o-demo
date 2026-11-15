import {mobileRead,mobileJobUpdateWrite} from '../../../../../../../../../../src/lib/mobile-gateway';
import {mobileJson} from '../../../../../../../../../../src/lib/mobile-json';
import {readOwnJobUpdates,submitOwnJobUpdate} from '../../../../../../../../../../src/lib/mobile-job-updates';
export const dynamic='force-dynamic';
export async function GET(request:Request,context:{params:Promise<{id:string}>}){return mobileRead(request,'technician',async()=>readOwnJobUpdates((await context.params).id))}
export async function POST(request:Request,context:{params:Promise<{id:string}>}){return mobileJobUpdateWrite(request,async()=>submitOwnJobUpdate((await context.params).id,await mobileJson(request),request.signal))}
