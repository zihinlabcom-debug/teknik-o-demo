import {mobileStorageWrite} from '../../../../../../../../../../src/lib/mobile-gateway';
import {mobileJson} from '../../../../../../../../../../src/lib/mobile-json';
import {unlinkOwnAvatar} from '../../../../../../../../../../src/lib/mobile-profile-reader';
export const dynamic='force-dynamic';
export async function POST(request:Request){return mobileStorageWrite(request,'technician',async()=>unlinkOwnAvatar(await mobileJson(request,2048),request.signal))}
