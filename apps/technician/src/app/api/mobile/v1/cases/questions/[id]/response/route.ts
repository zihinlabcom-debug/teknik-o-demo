import {mobileRead,mobileSupportWrite} from '../../../../../../../../../../../src/lib/mobile-gateway';
import {respondOwnCaseQuestion,ownCaseResponseStatus} from '../../../../../../../../../../../src/lib/mobile-case-inbox';
import {mobileJson} from '../../../../../../../../../../../src/lib/mobile-json';
import {MobileError} from '../../../../../../../../../../../src/lib/mobile-principal';
export const dynamic='force-dynamic';
type Context={params:Promise<{id:string}>};
export async function POST(request:Request,context:Context){return mobileSupportWrite(request,'technician',async()=>respondOwnCaseQuestion((await context.params).id,await mobileJson(request,4096),request.signal))}
export async function GET(request:Request,context:Context){return mobileRead(request,'technician',async()=>{const key=new URL(request.url).searchParams.get('key');if(!key)throw new MobileError(400,'invalid_case_response');return ownCaseResponseStatus((await context.params).id,key)})}
