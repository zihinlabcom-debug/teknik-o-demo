import { mobileRead, mobileProfileWrite } from '../../../../../../../../src/lib/mobile-gateway';
import { readOwnMobileProfile,writeOwnCustomerProfile } from '../../../../../../../../src/lib/mobile-profile-reader';
import { mobileJson } from '../../../../../../../../src/lib/mobile-json';
export const dynamic = 'force-dynamic';
export async function GET(request: Request) { return mobileRead(request, 'customer', readOwnMobileProfile); }
export async function PUT(request: Request) { return mobileProfileWrite(request,'customer',async()=>writeOwnCustomerProfile(await mobileJson(request))); }
