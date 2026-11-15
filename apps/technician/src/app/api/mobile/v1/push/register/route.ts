import {mobilePushRegistrationWrite} from '../../../../../../../../../src/lib/mobile-gateway';
import {registerOwnPushInstallation} from '../../../../../../../../../src/lib/mobile-push-installations';
import {mobileJson} from '../../../../../../../../../src/lib/mobile-json';
export const dynamic='force-dynamic';
export async function POST(request:Request){return mobilePushRegistrationWrite(request,'technician',async()=>registerOwnPushInstallation(await mobileJson(request,4096),request.signal))}
