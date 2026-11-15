import {mobileRead,mobileRatingWrite} from '../../../../../../../../../../src/lib/mobile-gateway';
import {mobileJson} from '../../../../../../../../../../src/lib/mobile-json';
import {readOwnRating,submitOwnRating} from '@/lib/mobile-rating';
export const dynamic='force-dynamic';
type Context={params:Promise<{id:string}>};
export async function GET(request:Request,context:Context){return mobileRead(request,'customer',async()=>readOwnRating((await context.params).id))}
export async function POST(request:Request,context:Context){return mobileRatingWrite(request,async()=>submitOwnRating((await context.params).id,await mobileJson(request),request.signal))}
