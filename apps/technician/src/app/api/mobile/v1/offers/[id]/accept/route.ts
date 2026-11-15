import {mobileServiceCommand} from '../../../../../../../../../../src/lib/mobile-gateway';
import {mobileJson} from '../../../../../../../../../../src/lib/mobile-json';
import {mobileOperation,runOwnJobCommand} from '@/lib/mobile-job';
export const dynamic='force-dynamic';
export async function POST(request:Request,context:{params:Promise<{id:string}>}){
    return mobileServiceCommand(request,'technician',()=>mobileOperation(async()=>runOwnJobCommand((await context.params).id,'accept',await mobileJson(request,1024))));
}
