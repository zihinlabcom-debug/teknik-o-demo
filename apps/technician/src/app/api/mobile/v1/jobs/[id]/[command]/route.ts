import {mobileServiceCommand} from '../../../../../../../../../../src/lib/mobile-gateway';
import {mobileJson} from '../../../../../../../../../../src/lib/mobile-json';
import {MobileError} from '../../../../../../../../../../src/lib/mobile-principal';
import {mobileOperation,runOwnJobCommand} from '@/lib/mobile-job';
export const dynamic='force-dynamic';
export async function POST(request:Request,context:{params:Promise<{id:string;command:string}>}){
    return mobileServiceCommand(request,'technician',()=>mobileOperation(async()=>{
        const {id,command}=await context.params;
        if(!['appointment','start','complete'].includes(command))throw new MobileError(400,'invalid_command');
        return runOwnJobCommand(id,command,await mobileJson(request,1024));
    }));
}
