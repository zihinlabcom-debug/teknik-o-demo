import {mobileRead} from '../../../../../../../../../../src/lib/mobile-gateway';
import {readOwnRequestDelays} from '../../../../../../../../../../src/lib/mobile-job-updates';
export const dynamic='force-dynamic';
export async function GET(request:Request,context:{params:Promise<{id:string}>}){return mobileRead(request,'customer',async()=>readOwnRequestDelays((await context.params).id))}
