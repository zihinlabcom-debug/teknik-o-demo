import {mobileRead} from '../../../../../../../../../src/lib/mobile-gateway';
import {mobileOperation,readOwnJob} from '@/lib/mobile-job';
export const dynamic='force-dynamic';
export async function GET(request:Request,context:{params:Promise<{id:string}>}){
 return mobileRead(request,'technician',()=>mobileOperation(async()=>readOwnJob((await context.params).id)));
}
