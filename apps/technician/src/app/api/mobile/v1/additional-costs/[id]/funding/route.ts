import {mobileRead,mobileAdditionalCostWrite} from '../../../../../../../../../../src/lib/mobile-gateway';
import {mobileJson} from '../../../../../../../../../../src/lib/mobile-json';
import {fundingOperation,readOwnFunding,requestOwnFundingReview} from '@/lib/mobile-funding';
export const dynamic='force-dynamic';
export async function GET(req:Request,{params}:{params:Promise<{id:string}>}){const {id}=await params;return mobileRead(req,'technician',()=>fundingOperation(()=>readOwnFunding(id)))}
export async function POST(req:Request,{params}:{params:Promise<{id:string}>}){const {id}=await params;return mobileAdditionalCostWrite(req,'technician',async()=>fundingOperation(async()=>requestOwnFundingReview(id,await mobileJson(req,2048),req.signal)))}
