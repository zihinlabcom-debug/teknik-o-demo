import {mobilePhoneContactWrite} from '../../../../../../../../../../src/lib/mobile-gateway';
import {mobileJson} from '../../../../../../../../../../src/lib/mobile-json';
import {beginOwnPhoneContact} from '../../../../../../../../../../src/lib/mobile-phone-contact';
export const dynamic='force-dynamic';
export async function POST(request:Request){return mobilePhoneContactWrite(request,'technician',async()=>beginOwnPhoneContact(await mobileJson(request,8192),request.signal))}
