import {mobileRead} from '../../../../../../../../../src/lib/mobile-gateway';
import {ownPushConfiguration} from '../../../../../../../../../src/lib/mobile-push-installations';
export const dynamic='force-dynamic';
export async function GET(request:Request){return mobileRead(request,'technician',ownPushConfiguration)}
