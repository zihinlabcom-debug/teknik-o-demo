import {mobileRead} from '../../../../../../../../../src/lib/mobile-gateway';
import {readOwnJobHistory} from '@/lib/mobile-job-history';
export const dynamic='force-dynamic';
export async function GET(request:Request){return mobileRead(request,'technician',()=>readOwnJobHistory(new URL(request.url).searchParams.get('cursor')))}
