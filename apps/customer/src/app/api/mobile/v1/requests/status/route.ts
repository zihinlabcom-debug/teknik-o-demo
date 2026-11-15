import {mobileRequestLookup} from '../../../../../../../../../src/lib/mobile-gateway';
import {mobileJson} from '../../../../../../../../../src/lib/mobile-json';
import {readOwnCreation} from '@/lib/mobile-request-create';
export const dynamic='force-dynamic';
export async function POST(request:Request){return mobileRequestLookup(request,async()=>readOwnCreation(await mobileJson(request,262144)))}
