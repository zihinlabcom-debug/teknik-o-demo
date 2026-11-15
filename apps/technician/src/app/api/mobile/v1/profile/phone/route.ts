import {mobileRead} from '../../../../../../../../../src/lib/mobile-gateway';
import {readOwnPhoneContact} from '../../../../../../../../../src/lib/mobile-phone-contact';
export const dynamic='force-dynamic';
export async function GET(request:Request){return mobileRead(request,'technician',readOwnPhoneContact)}
