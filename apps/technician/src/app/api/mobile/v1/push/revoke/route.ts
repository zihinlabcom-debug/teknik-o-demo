import {mobilePushRevocationWrite} from '../../../../../../../../../src/lib/mobile-gateway';
import {revokeOwnPushInstallation} from '../../../../../../../../../src/lib/mobile-push-installations';
import {mobileJson} from '../../../../../../../../../src/lib/mobile-json';
export const dynamic='force-dynamic';
export async function POST(request:Request){return mobilePushRevocationWrite(request,'technician',async()=>revokeOwnPushInstallation(await mobileJson(request,4096),request.signal))}
