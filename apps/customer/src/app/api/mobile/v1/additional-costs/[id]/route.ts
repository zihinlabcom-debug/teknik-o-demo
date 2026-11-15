import {mobileRead,mobileAdditionalCostWrite} from '../../../../../../../../../src/lib/mobile-gateway';
import {mobileJson} from '../../../../../../../../../src/lib/mobile-json';
import {additionalOperation,readCustomerCosts,decideCustomerCost} from '@/lib/mobile-additional-costs';
export const dynamic='force-dynamic';
type Context={params:Promise<{id:string}>};
export async function GET(request:Request,context:Context){return mobileRead(request,'customer',()=>additionalOperation(async()=>readCustomerCosts((await context.params).id)))}
export async function POST(request:Request,context:Context){return mobileAdditionalCostWrite(request,'customer',()=>additionalOperation(async()=>decideCustomerCost((await context.params).id,await mobileJson(request),request.signal)))}
