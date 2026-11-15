import { mobileRead } from '../../../../../../../../src/lib/mobile-gateway';
import { readOwnMobileProfile } from '../../../../../../../../src/lib/mobile-profile-reader';
import { ownTechnicianProfile } from '../../../../../lib/technician-management';
import { mobileOperation } from '../../../../../lib/mobile-job';
export const dynamic = 'force-dynamic';
export async function GET(request: Request) { return mobileRead(request, 'technician', () => mobileOperation(async()=>{const [profile,professional]=await Promise.all([readOwnMobileProfile(),ownTechnicianProfile()]);return {...profile,professional}})); }
