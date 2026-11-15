import {mobileAssessment} from '../../../../../../../../../src/lib/mobile-gateway';
import {mobileJson} from '../../../../../../../../../src/lib/mobile-json';
import {configureOwnService} from '@/lib/mobile-configuration';
export const dynamic='force-dynamic';
export const maxDuration=60;
export async function POST(request:Request){return mobileAssessment(request,async()=>configureOwnService(await mobileJson(request,262144),request.signal))}
