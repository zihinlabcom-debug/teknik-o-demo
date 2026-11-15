import {mobileRead,mobileAdditionalCostWrite} from '../../../../../../../../../../src/lib/mobile-gateway';
import {mobileJson} from '../../../../../../../../../../src/lib/mobile-json';
import {fundingOperation,readOwnFunding,prepareOwnFundingRetry} from '@/lib/mobile-funding';
export const dynamic='force-dynamic';
export async function GET(req:Request,{params}:{params:Promise<{id:string}>}){const {id}=await params;return mobileRead(req,'customer',()=>fundingOperation(()=>readOwnFunding(id)))}
export async function POST(req:Request,{params}:{params:Promise<{id:string}>}){const {id}=await params;return mobileAdditionalCostWrite(req,'customer',async()=>fundingOperation(async()=>prepareOwnFundingRetry(id,await mobileJson(req,2048),req.signal)))}
