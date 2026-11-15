import {mobileRead} from '../../../../../../../../src/lib/mobile-gateway';
import {readMobileLocations} from '../../../../../../../../src/lib/mobile-profile-reader';
export const dynamic='force-dynamic';
export async function GET(request:Request){return mobileRead(request,'customer',readMobileLocations)}
