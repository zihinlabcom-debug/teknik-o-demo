import {mobileRead,mobileCommunicationWrite} from '../../../../../../../../src/lib/mobile-gateway';
import {mobileJson} from '../../../../../../../../src/lib/mobile-json';
import {readOwnNotificationPreferences,saveOwnNotificationPreferences} from '../../../../../../../../src/lib/mobile-support-preferences';
export const dynamic='force-dynamic';
export async function GET(request:Request){return mobileRead(request,'customer',readOwnNotificationPreferences)}
export async function POST(request:Request){return mobileCommunicationWrite(request,'customer',async()=>saveOwnNotificationPreferences(await mobileJson(request),request.signal))}
