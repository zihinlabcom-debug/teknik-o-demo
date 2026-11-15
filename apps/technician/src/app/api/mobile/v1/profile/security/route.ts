import {mobileRead} from '../../../../../../../../../src/lib/mobile-gateway';
import {readOwnSecurityStatus} from '../../../../../../../../../src/lib/mobile-security-status';
export const dynamic='force-dynamic';
export async function GET(request:Request){return mobileRead(request,'technician',readOwnSecurityStatus)}
