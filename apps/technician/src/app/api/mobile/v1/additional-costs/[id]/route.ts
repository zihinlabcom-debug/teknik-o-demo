import {mobileRead,mobileAdditionalCostWrite} from '../../../../../../../../../src/lib/mobile-gateway';
import {mobileMultipart} from '../../../../../../../../../src/lib/mobile-upload';
import {additionalOperation,readTechnicianCosts,createTechnicianCost} from '@/lib/mobile-additional-costs';
export const dynamic='force-dynamic';
type Context={params:Promise<{id:string}>};
export async function GET(request:Request,context:Context){return mobileRead(request,'technician',()=>additionalOperation(async()=>readTechnicianCosts((await context.params).id)))}
export async function POST(request:Request,context:Context){return mobileAdditionalCostWrite(request,'technician',()=>additionalOperation(async()=>createTechnicianCost((await context.params).id,await mobileMultipart(request,['idempotencyKey','reason','amountMinor','evidence','currentPassword']),request.signal)))}
