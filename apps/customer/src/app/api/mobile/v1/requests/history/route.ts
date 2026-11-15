import {mobileRead} from '../../../../../../../../../src/lib/mobile-gateway';
import {ownRequestHistory} from '@/lib/mobile-request-history';
export const dynamic='force-dynamic';
export async function GET(request:Request){return mobileRead(request,'customer',()=>ownRequestHistory(new URL(request.url).searchParams.get('cursor')))}
