import {mobileRead} from '../../../../../../../../../src/lib/mobile-gateway';
import {readOwnCaseInbox} from '../../../../../../../../../src/lib/mobile-case-inbox';
export const dynamic='force-dynamic';
export async function GET(request:Request){return mobileRead(request,'technician',async()=>readOwnCaseInbox(new URL(request.url).searchParams.get('cursor')))}
