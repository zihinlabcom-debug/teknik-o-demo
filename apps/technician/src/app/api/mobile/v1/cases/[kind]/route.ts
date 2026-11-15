import {mobileRead,mobileSupportWrite} from '../../../../../../../../../src/lib/mobile-gateway';
import {mobileMultipart} from '../../../../../../../../../src/lib/mobile-upload';
import {MobileError} from '../../../../../../../../../src/lib/mobile-principal';
import {submitOwnCase,lookupOwnCase} from '@/lib/mobile-case';
export const dynamic='force-dynamic';
export async function POST(request:Request,context:{params:Promise<{kind:string}>}){return mobileSupportWrite(request,'technician',async()=>{
 const {kind}=await context.params,form=await mobileMultipart(request,['requestId','description','idempotencyKey','evidence']);return submitOwnCase(kind,form);
})}
export async function GET(request:Request,context:{params:Promise<{kind:string}>}){return mobileRead(request,'technician',async()=>{
 const key=new URL(request.url).searchParams.get('key');if(!key)throw new MobileError(400,'invalid_case');
 const row=await lookupOwnCase((await context.params).kind,key);return row?{found:true,id:row.id,requestId:row.requestId,status:row.status}:{found:false};
})}
