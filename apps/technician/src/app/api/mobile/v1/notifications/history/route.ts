import {mobileRead} from '../../../../../../../../../src/lib/mobile-gateway';
import {readOwnNotificationHistory} from '../../../../../../../../../src/lib/mobile-notification-history';
export const dynamic='force-dynamic';
export async function GET(request:Request){return mobileRead(request,'technician',()=>readOwnNotificationHistory(new URL(request.url).searchParams.get('cursor')))}
