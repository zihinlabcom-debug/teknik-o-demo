import {mobileOfferDeclineWrite} from '../../../../../../../../../../src/lib/mobile-gateway';
import {mobileJson} from '../../../../../../../../../../src/lib/mobile-json';
import {declineOwnMobileOffer} from '@/lib/mobile-offer-decline';
export const dynamic='force-dynamic';
export async function POST(request:Request,context:{params:Promise<{id:string}>}){return mobileOfferDeclineWrite(request,async()=>declineOwnMobileOffer((await context.params).id,await mobileJson(request,1024),request.signal))}
