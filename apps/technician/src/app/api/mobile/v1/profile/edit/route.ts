import {mobileRead,mobileProfileWrite} from '../../../../../../../../../src/lib/mobile-gateway';
import {mobileJson} from '../../../../../../../../../src/lib/mobile-json';
import {readEditableTechnicianProfile,writeEditableTechnicianProfile} from '@/lib/mobile-profile';
export const dynamic='force-dynamic';
export async function GET(request:Request){return mobileRead(request,'technician',readEditableTechnicianProfile)}
export async function PUT(request:Request){return mobileProfileWrite(request,'technician',async()=>writeEditableTechnicianProfile(await mobileJson(request,32768),request.signal))}
